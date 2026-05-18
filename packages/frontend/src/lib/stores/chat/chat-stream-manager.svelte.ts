import { DatabaseService } from '$lib/services/database.service';
import { ChatService } from '$lib/services/chat/chat.service';
import { ChatProcessingService } from '$lib/services/chat/chat-processing.service';
import { ChatApiOptionsService, MessageUtilsService } from '$lib/services';
import type { TimingData } from '$lib/services/chat/chat-processing.service';
import { conversationsStore } from '$lib/stores/conversations.svelte';
import { config } from '$lib/stores/settings.svelte';
import { agenticStore } from '$lib/stores/agentic.svelte';
import { contextSize, isRouterMode } from '$lib/stores/connection';
import {
	selectedModelName,
	modelsStore,
	selectedModelContextSize
} from '$lib/stores/models.svelte';
import { normalizeModelName, isAbortError } from '$lib/utils';
import { expandPathTokensInMessages } from '$lib/utils/path-tokens-expansion.js';
import type { FileReadResult } from '$lib/services/filesystem.service.js';
import { createModuleLogger } from '$lib/utils/logger';
import { MessageRole, MessageType } from '$lib/enums';
import type { ApiProcessingState, DatabaseMessage, DatabaseMessageExtra } from '$lib/types';
import type {
	ChatMessageTimings,
	ChatMessagePromptProgress,
	ChatStreamCallbacks
} from '$lib/types/chat';
import type { ChatStateManager } from './chat-state.svelte';
import type { ChatErrorHandler } from './chat-error.svelte';

const logger = createModuleLogger('chatStreamManager');

export class ChatStreamManager {
	constructor(
		private state: ChatStateManager,
		private errorHandler: ChatErrorHandler,
		private processPostStream: (convId: string) => Promise<void>,
		private onStopCleanup: (
			convId: string,
			streamingState?: { response: string; messageId: string }
		) => Promise<void>
	) {}

	async streamChatCompletion(
		allMessages: DatabaseMessage[],
		assistantMessage: DatabaseMessage,
		onComplete?: (content: string) => Promise<void>,
		onError?: (error: Error) => void,
		modelOverride?: string | null,
		tokenCache?: Map<string, FileReadResult>
	): Promise<void> {
		let effectiveModel = modelOverride;

		if (!effectiveModel) {
			const conversationModel = this.getConversationModel(allMessages);
			effectiveModel = selectedModelName() || conversationModel;
		}

		if (isRouterMode() && effectiveModel) {
			if (!modelsStore.getModelProps(effectiveModel))
				await modelsStore.fetchModelProps(effectiveModel);
		}

		let currentMessageId = assistantMessage.id;
		let streamedContent = '';
		let streamedReasoningContent = '';
		let resolvedModel: string | null = null;
		let modelPersisted = false;
		const convId = assistantMessage.convId;

		const recordModel = (modelName: string | null | undefined, persistImmediately = true): void => {
			if (!modelName) return;
			const n = normalizeModelName(modelName);
			if (!n || n === resolvedModel) return;
			resolvedModel = n;
			const idx = conversationsStore.findMessageIndex(currentMessageId);
			conversationsStore.updateMessageAtIndex(idx, { model: n });
			if (persistImmediately && !modelPersisted) {
				modelPersisted = true;
				DatabaseService.updateMessage(currentMessageId, { model: n }).catch(() => {
					modelPersisted = false;
					resolvedModel = null;
				});
			}
		};

		const updateStreamingUI = () => {
			this.state.setChatStreaming(convId, streamedContent, currentMessageId);
			const idx = conversationsStore.findMessageIndex(currentMessageId);
			conversationsStore.updateMessageAtIndex(idx, {
				content: streamedContent
			});
		};

		const cleanupStreamingState = () => {
			this.state.setStreamingActive(false);
			this.state.setChatLoading(convId, false);
			this.state.clearChatStreaming(convId);
			this.state.setProcessingState(convId, null);
			this.state.abortControllers.delete(convId);
		};

		this.state.setStreamingActive(true);
		this.state.setActiveProcessingConversation(convId);
		const abortController = this.state.getOrCreateAbortController(convId);

		const streamCallbacks: ChatStreamCallbacks = {
			onChunk: (chunk: string) => {
				streamedContent += chunk;
				updateStreamingUI();
			},
			onReasoningChunk: (chunk: string) => {
				streamedReasoningContent += chunk;
				this.state.setChatStreaming(convId, streamedContent, currentMessageId);
				const idx = conversationsStore.findMessageIndex(currentMessageId);
				conversationsStore.updateMessageAtIndex(idx, {
					reasoningContent: streamedReasoningContent
				});
			},
			onToolCallsStreaming: (toolCalls) => {
				const idx = conversationsStore.findMessageIndex(currentMessageId);
				conversationsStore.updateMessageAtIndex(idx, {
					toolCalls: JSON.stringify(toolCalls)
				});
			},
			onAttachments: (messageId: string, extras: DatabaseMessageExtra[]) => {
				if (!extras.length) return;
				const idx = conversationsStore.findMessageIndex(messageId);
				if (idx === -1) return;
				const msg = conversationsStore.activeMessages[idx];
				const updatedExtras = [...(msg.extra || []), ...extras];
				conversationsStore.updateMessageAtIndex(idx, { extra: updatedExtras });
				DatabaseService.updateMessage(messageId, {
					extra: updatedExtras
				}).catch((err) => logger.error('Failed to update message extras:', err));
			},
			onModel: (modelName: string) => recordModel(modelName),
			onTurnComplete: (intermediateTimings: ChatMessageTimings) => {
				const idx = conversationsStore.findMessageIndex(assistantMessage.id);
				conversationsStore.updateMessageAtIndex(idx, {
					timings: intermediateTimings
				});
			},
			onTimings: (timings?: ChatMessageTimings, promptProgress?: ChatMessagePromptProgress) => {
				this.pushProcessingStateFromTimings(timings, promptProgress, convId);
			},
			onAssistantTurnComplete: async (
				content: string,
				reasoningContent: string | undefined,
				timings: ChatMessageTimings | undefined,
				toolCalls: import('$lib/types/api').ApiChatCompletionToolCall[] | undefined
			): Promise<string> => {
				await this.persistAssistantUpdate(
					currentMessageId,
					content,
					reasoningContent,
					toolCalls ? JSON.stringify(toolCalls) : '',
					timings,
					resolvedModel,
					modelPersisted
				);
				await conversationsStore.updateCurrentNode(currentMessageId);
				return currentMessageId;
			},
			createToolResultMessage: async (
				toolCallId: string,
				content: string,
				extras?: DatabaseMessageExtra[]
			) => {
				const msg = await DatabaseService.createMessageBranch(
					{
						convId,
						type: MessageType.TEXT,
						role: MessageRole.TOOL,
						content,
						toolCallId,
						timestamp: Date.now(),
						toolCalls: '',
						children: [],
						extra: extras
					},
					currentMessageId
				);
				conversationsStore.addMessageToActive(msg);
				await conversationsStore.updateCurrentNode(msg.id);
				return msg;
			},
			createAssistantMessage: async () => {
				streamedContent = '';
				streamedReasoningContent = '';

				const lastMsg =
					conversationsStore.activeMessages[conversationsStore.activeMessages.length - 1];
				const msg = await DatabaseService.createMessageBranch(
					{
						convId,
						type: MessageType.TEXT,
						role: MessageRole.ASSISTANT,
						content: '',
						timestamp: Date.now(),
						toolCalls: '',
						children: [],
						model: resolvedModel
					},
					lastMsg.id
				);
				conversationsStore.addMessageToActive(msg);
				currentMessageId = msg.id;
				return msg;
			},
			onFlowComplete: (finalTimings?: ChatMessageTimings) => {
				if (finalTimings) {
					const idx = conversationsStore.findMessageIndex(assistantMessage.id);

					conversationsStore.updateMessageAtIndex(idx, {
						timings: finalTimings
					});
					DatabaseService.updateMessage(assistantMessage.id, {
						timings: finalTimings
					}).catch((err) => logger.error('Failed to update assistant message timings:', err));
				}

				cleanupStreamingState();
				this.processPostStream(convId).catch((err) =>
					logger.error('Post-stream process failed:', err)
				);

				if (onComplete) onComplete(streamedContent);
				if (isRouterMode())
					modelsStore
						.fetchRouterModels()
						.catch((err) => logger.error('Failed to fetch router models:', err));
			},
			onError: (error: Error) => {
				this.state.setStreamingActive(false);
				if (isAbortError(error)) {
					cleanupStreamingState();
					const idx = conversationsStore.findMessageIndex(assistantMessage.id);
					if (idx !== -1) {
						const msg = conversationsStore.activeMessages[idx];
						if (!msg.content.trim()) {
							this.state.markMessageCancelled(assistantMessage.id);
						}
					}
					this.processPostStream(convId).catch((err) =>
						logger.error('Post-stream process failed:', err)
					);
					return;
				}
				logger.error('Streaming error:', error);
				cleanupStreamingState();
				this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
				if (onError) onError(error);
			}
		};

		const perChatOverrides = conversationsStore.activeConversation?.mcpServerOverrides;

		const currentConfig = config();
		let dispatchMessages: (DatabaseMessage | { role: MessageRole; content: string })[] =
			allMessages;

		if (tokenCache && tokenCache.size > 0) {
			const expanded = await expandPathTokensInMessages(
				allMessages.map((m) => ({ role: m.role as MessageRole, content: m.content })),
				tokenCache
			);
			dispatchMessages = expanded as (DatabaseMessage | { role: MessageRole; content: string })[];
		}

		const folderMemory = conversationsStore.getFolderMemoryForConversation(convId);
		if (folderMemory) {
			dispatchMessages = injectFolderMemory(dispatchMessages, folderMemory);
		}

		const agenticConfig = agenticStore.getConfig(currentConfig, perChatOverrides);

		if (agenticConfig.enabled) {
			const agenticResult = await agenticStore.runAgenticFlow({
				conversationId: convId,
				messages: dispatchMessages as DatabaseMessage[],
				options: {
					...this.getApiOptions(),
					...(effectiveModel ? { model: effectiveModel } : {})
				},
				callbacks: streamCallbacks,
				signal: abortController.signal,
				perChatOverrides
			});
			if (agenticResult.handled) return;
		}

		await ChatService.sendMessage(
			dispatchMessages as DatabaseMessage[],
			{
				...this.getApiOptions(),
				...(effectiveModel ? { model: effectiveModel } : {}),
				stream: true,
				onChunk: streamCallbacks.onChunk,
				onReasoningChunk: streamCallbacks.onReasoningChunk,
				onModel: streamCallbacks.onModel,
				onTimings: streamCallbacks.onTimings,
				onComplete: async (
					finalContent?: string,
					reasoningContent?: string,
					timings?: ChatMessageTimings,
					toolCalls?: string
				) => {
					const content = streamedContent || finalContent || '';
					const reasoning = streamedReasoningContent || reasoningContent;
					await this.persistAssistantUpdate(
						currentMessageId,
						content,
						reasoning,
						toolCalls || '',
						timings,
						resolvedModel,
						modelPersisted
					);
					await conversationsStore.updateCurrentNode(currentMessageId);
					cleanupStreamingState();
					await this.processPostStream(convId);
					if (onComplete) await onComplete(content);
					if (isRouterMode())
						modelsStore
							.fetchRouterModels()
							.catch((err) => logger.error('Failed to fetch router models:', err));
				},
				onError: streamCallbacks.onError
			},
			convId,
			abortController.signal
		);
	}

	async stopGeneration(): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;
		await this.stopGenerationForChat(activeConv.id);
	}

	async stopGenerationForChat(convId: string): Promise<void> {
		const streamingState = this.state.getChatStreaming(convId);

		this.state.setStreamingActive(false);
		this.state.abortRequest(convId);

		await this.savePartialResponseIfNeeded(convId, streamingState);

		this.state.setChatLoading(convId, false);
		this.state.clearChatStreaming(convId);
		this.state.setProcessingState(convId, null);

		await this.onStopCleanup(convId, streamingState);
	}

	private async savePartialResponseIfNeeded(
		convId?: string,
		capturedStreamingState?: { response: string; messageId: string }
	): Promise<void> {
		const conversationId = convId || conversationsStore.activeConversation?.id;
		if (!conversationId) return;
		const streamingState = capturedStreamingState || this.state.getChatStreaming(conversationId);
		if (!streamingState) return;
		const messages =
			conversationId === conversationsStore.activeConversation?.id
				? conversationsStore.activeMessages
				: await conversationsStore.getConversationMessages(conversationId);
		if (!messages.length) return;
		const lastMessage = messages[messages.length - 1];
		if (lastMessage?.role !== MessageRole.ASSISTANT) return;

		const partialContent = streamingState.response;
		const partialReasoning = lastMessage.reasoningContent || '';

		if (!partialContent.trim() && !partialReasoning.trim()) return;

		try {
			const updateData: {
				content: string;
				reasoningContent?: string;
				timings?: ChatMessageTimings;
			} = {
				content: partialContent
			};
			if (partialReasoning) {
				updateData.reasoningContent = partialReasoning;
			}
			const lastKnownState = this.state.getProcessingState(conversationId);
			if (lastKnownState) {
				updateData.timings = {
					prompt_n: lastKnownState.promptTokens || 0,
					prompt_ms: lastKnownState.promptMs,
					predicted_n: lastKnownState.tokensDecoded || 0,
					cache_n: lastKnownState.cacheTokens || 0,
					predicted_ms:
						lastKnownState.tokensPerSecond && lastKnownState.tokensDecoded
							? (lastKnownState.tokensDecoded / lastKnownState.tokensPerSecond) * 1000
							: undefined
				};
			}
			await DatabaseService.updateMessage(lastMessage.id, updateData);
			lastMessage.content = partialContent;
			if (updateData.timings) lastMessage.timings = updateData.timings;
		} catch (error) {
			lastMessage.content = partialContent;
			logger.error('Failed to save partial response:', error);
		}
	}

	async continueAssistantMessage(messageId: string): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv || this.state.isChatLoadingForConversation(activeConv.id)) return;
		const result = this.state.findMessageByIdWithRole(messageId, MessageRole.ASSISTANT);

		if (!result) return;

		const { message: msg, index: idx } = result;

		try {
			this.errorHandler.showErrorDialog(null);
			this.state.setChatLoading(activeConv.id, true);
			this.state.clearChatStreaming(activeConv.id);
			this.state.clearMessageStatus(messageId);

			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const dbMessage = allMessages.find((m) => m.id === messageId);

			if (!dbMessage) {
				this.state.setChatLoading(activeConv.id, false);
				return;
			}

			const originalContent = dbMessage.content;
			const originalReasoning = dbMessage.reasoningContent || '';
			const conversationContext = conversationsStore.activeMessages.slice(0, idx);
			let contextWithContinue: (
				| DatabaseMessage
				| { role: MessageRole; content: string; reasoning_content?: string }
			)[] = [
				...conversationContext,
				{
					role: MessageRole.ASSISTANT as const,
					content: originalContent,
					reasoning_content: originalReasoning || undefined
				}
			];

			const folderMemory = conversationsStore.getFolderMemoryForConversation(activeConv.id);
			if (folderMemory) {
				contextWithContinue = injectFolderMemory(contextWithContinue, folderMemory);
			}

			let appendedContent = '';
			let appendedReasoning = '';
			let hasReceivedContent = false;

			const updateStreamingContent = (fullContent: string) => {
				this.state.setChatStreaming(msg.convId, fullContent, msg.id);
				conversationsStore.updateMessageAtIndex(idx, { content: fullContent });
			};

			const abortController = this.state.getOrCreateAbortController(msg.convId);

			await ChatService.sendMessage(
				contextWithContinue,
				{
					...this.getApiOptions(),
					continueFinalMessage: true,
					onChunk: (chunk: string) => {
						appendedContent += chunk;
						hasReceivedContent = true;
						updateStreamingContent(originalContent + appendedContent);
					},
					onReasoningChunk: (chunk: string) => {
						appendedReasoning += chunk;
						hasReceivedContent = true;
						this.state.setChatStreaming(msg.convId, originalContent + appendedContent, msg.id);
						conversationsStore.updateMessageAtIndex(idx, {
							reasoningContent: originalReasoning + appendedReasoning
						});
					},
					onTimings: (timings?: ChatMessageTimings, promptProgress?: ChatMessagePromptProgress) => {
						this.pushProcessingStateFromTimings(timings, promptProgress, msg.convId);
					},
					onComplete: async (
						finalContent?: string,
						reasoningContent?: string,
						timings?: ChatMessageTimings
					) => {
						const finalAppendedContent = hasReceivedContent ? appendedContent : finalContent || '';
						const finalAppendedReasoning = hasReceivedContent
							? appendedReasoning
							: reasoningContent || '';
						const fullContent = originalContent + finalAppendedContent;
						const fullReasoning = originalReasoning + finalAppendedReasoning || undefined;

						await DatabaseService.updateMessage(msg.id, {
							content: fullContent,
							reasoningContent: fullReasoning,
							timestamp: Date.now(),
							timings
						});

						conversationsStore.updateMessageAtIndex(idx, {
							content: fullContent,
							reasoningContent: fullReasoning,
							timestamp: Date.now(),
							timings
						});

						conversationsStore.updateConversationTimestamp();

						this.state.setChatLoading(msg.convId, false);
						this.state.clearChatStreaming(msg.convId);
						this.state.setProcessingState(msg.convId, null);
					},
					onError: async (error: Error) => {
						if (isAbortError(error)) {
							if (hasReceivedContent && appendedContent) {
								await DatabaseService.updateMessage(msg.id, {
									content: originalContent + appendedContent,
									reasoningContent: originalReasoning + appendedReasoning || undefined,
									timestamp: Date.now()
								});

								conversationsStore.updateMessageAtIndex(idx, {
									content: originalContent + appendedContent,
									reasoningContent: originalReasoning + appendedReasoning || undefined,
									timestamp: Date.now()
								});
							}

							this.state.setChatLoading(msg.convId, false);
							this.state.clearChatStreaming(msg.convId);
							this.state.setProcessingState(msg.convId, null);

							return;
						}

						logger.error('Continue generation error:', error);
						conversationsStore.updateMessageAtIndex(idx, {
							content: originalContent
						});

						await DatabaseService.updateMessage(msg.id, {
							content: originalContent
						});

						this.state.setChatLoading(msg.convId, false);
						this.state.clearChatStreaming(msg.convId);
						this.state.setProcessingState(msg.convId, null);
						this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
					}
				},
				msg.convId,
				abortController.signal
			);
		} catch (error) {
			if (!isAbortError(error)) logger.error('Failed to continue message:', error);
			if (activeConv) this.state.setChatLoading(activeConv.id, false);
		}
	}

	updateProcessingStateFromTimings(
		timingData: {
			prompt_n: number;
			prompt_ms?: number;
			predicted_n: number;
			predicted_per_second: number;
			cache_n: number;
			prompt_progress?: ChatMessagePromptProgress;
		},
		conversationId?: string
	): void {
		const processingState = this.parseTimingData(timingData);

		if (processingState === null) {
			logger.warn('Failed to parse timing data - skipping update');
			return;
		}

		const targetId = conversationId || this.state.activeConversationId;
		if (targetId) {
			this.state.setProcessingState(targetId, processingState);
		}
	}

	restoreProcessingStateFromMessages(messages: DatabaseMessage[], conversationId: string): void {
		for (let i = 0; i < messages.length; i++) {
			const message = messages[i];
			if (message.role === MessageRole.ASSISTANT && message.timings) {
				const restoredState = this.parseTimingData(
					ChatProcessingService.buildTimingDataFromMessage(message)
				);
				this.state.setProcessingState(conversationId, restoredState);
				return;
			}
		}
	}

	getConversationModel(messages: DatabaseMessage[]): string | null {
		return MessageUtilsService.getConversationModel(messages);
	}

	private getContextTotal(): number | null {
		const activeConvId = this.state.activeConversationId;
		const activeState = activeConvId ? this.state.getProcessingState(activeConvId) : null;

		if (activeState && typeof activeState.contextTotal === 'number' && activeState.contextTotal > 0)
			return activeState.contextTotal;

		if (isRouterMode()) {
			const modelContextSize = selectedModelContextSize();

			if (typeof modelContextSize === 'number' && modelContextSize > 0) {
				return modelContextSize;
			}
		} else {
			const propsContextSize = contextSize();

			if (typeof propsContextSize === 'number' && propsContextSize > 0) {
				return propsContextSize;
			}
		}

		return null;
	}

	private parseTimingData(timingData: TimingData): ApiProcessingState {
		const currentConfig = config();
		const contextTotal = this.getContextTotal();
		const outputTokensMax = currentConfig.max_tokens || -1;
		const temperature = currentConfig.temperature ?? 0.8;
		const topP = currentConfig.top_p ?? 0.95;

		return ChatProcessingService.parseTimingData(timingData, {
			contextTotal,
			outputTokensMax,
			temperature,
			topP
		});
	}

	private pushProcessingStateFromTimings(
		timings: ChatMessageTimings | undefined,
		promptProgress: ChatMessagePromptProgress | undefined,
		conversationId: string
	): void {
		this.updateProcessingStateFromTimings(
			ChatProcessingService.buildTimingDataFromMessageTimings(timings, promptProgress),
			conversationId
		);
	}

	private async persistAssistantUpdate(
		messageId: string,
		content: string,
		reasoning: string | undefined,
		toolCalls: string,
		timings: ChatMessageTimings | undefined,
		model: string | null,
		modelPersisted: boolean
	): Promise<void> {
		const updateData: Record<string, unknown> = {
			content,
			reasoningContent: reasoning || undefined,
			toolCalls,
			timings
		};
		if (model && !modelPersisted) updateData.model = model;

		await DatabaseService.updateMessage(messageId, updateData);

		const idx = conversationsStore.findMessageIndex(messageId);
		const uiUpdate: Partial<DatabaseMessage> = {
			content,
			reasoningContent: reasoning || undefined,
			toolCalls
		};
		if (timings) uiUpdate.timings = timings;
		if (model) uiUpdate.model = model;
		conversationsStore.updateMessageAtIndex(idx, uiUpdate);
	}

	private getApiOptions(): Record<string, unknown> {
		return ChatApiOptionsService.buildApiOptions({
			config: config(),
			modelName: selectedModelName()
		});
	}
}

function injectFolderMemory(
	messages: (DatabaseMessage | { role: MessageRole; content: string })[],
	folderMemory: string | null
): (DatabaseMessage | { role: MessageRole; content: string })[] {
	if (!folderMemory) return messages;
	const hasSystem = messages.some((m) => m.role === MessageRole.SYSTEM);
	if (hasSystem) {
		return messages.map((msg) => {
			if (msg.role === MessageRole.SYSTEM) {
				const currentContent = 'content' in msg ? msg.content : '';
				const injectedContent = currentContent
					? `${currentContent}\n\n--- Folder Memory ---\n${folderMemory}`
					: folderMemory;
				return { ...msg, content: injectedContent };
			}
			return msg;
		});
	}
	return [
		{ role: MessageRole.SYSTEM as const, content: `--- Folder Memory ---\n${folderMemory}` },
		...messages
	];
}
