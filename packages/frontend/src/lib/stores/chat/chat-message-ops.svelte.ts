import { DatabaseService } from '$lib/services/database.service';
import { MessageUtilsService } from '$lib/services';
import { conversationsStore } from '$lib/stores/conversations.svelte';
import { config } from '$lib/stores/settings.svelte';
import { agenticStore } from '$lib/stores/agentic.svelte';
import { mcpStore } from '$lib/stores/mcp.svelte';
import {
	filterByLeafNodeId,
	findDescendantMessages,
	findLeafNode,
	findMessageById,
	isAbortError,
	generateConversationTitle
} from '$lib/utils';
import { SYSTEM_MESSAGE_PLACEHOLDER } from '$lib/constants';
import type { DatabaseMessage, DatabaseMessageExtra } from '$lib/types';
import { MessageRole, MessageType } from '$lib/enums';
import { createModuleLogger } from '$lib/utils/logger';
import { toast } from 'svelte-sonner';
import { expandPathTokensInMessage } from '$lib/utils/path-tokens-expansion.js';
import type { FileReadResult } from '$lib/services/filesystem.service.js';
import type { ChatStateManager } from './chat-state.svelte';
import type { ChatQueueManager } from './chat-queue.svelte';
import type { ChatErrorHandler } from './chat-error.svelte';
import { ChatStreamManager } from './chat-stream-manager.svelte';
import { SvelteMap } from 'svelte/reactivity';

const logger = createModuleLogger('chatMessageOps');

export class ChatMessageOps {
	readonly streamManager: ChatStreamManager;

	constructor(
		private state: ChatStateManager,
		private queue: ChatQueueManager,
		private errorHandler: ChatErrorHandler
	) {
		this.streamManager = new ChatStreamManager(
			state,
			errorHandler,
			(convId) => this.processPostStream(convId),
			(convId, streamingState) => this.onStopCleanup(convId, streamingState)
		);
	}

	syncLoadingStateForChat(convId: string): void {
		this.state.isLoading = this.state.chatLoadingStates.get(convId) || false;
		const s = this.state.chatStreamingStates.get(convId);
		this.state.currentResponse = s?.response || '';
		this.state.isStreamingActive = s !== undefined;
		this.state.setActiveProcessingConversation(convId);
		if (!this.state.isLoading) {
			const steering = this.queue.getSteeringRequest(convId);
			if (steering) {
				this.queue.clearSteeringRequest(convId);
				this.sendMessage(steering.content, steering.extras, 'followup').catch((err) =>
					logger.error('Failed to send steering message:', err)
				);
			} else if (this.queue.hasItems(convId)) {
				this.drainQueue(convId).catch((err) => logger.error('Failed to drain queue:', err));
			}
		}
		if (s?.response && s?.messageId) {
			const idx = conversationsStore.findMessageIndex(s.messageId);
			if (idx !== -1) {
				conversationsStore.updateMessageAtIndex(idx, { content: s.response });
			}
		}
	}

	async addMessage(
		role: MessageRole,
		content: string,
		type: MessageType = MessageType.TEXT,
		parent: string = '-1',
		extras?: DatabaseMessageExtra[]
	): Promise<DatabaseMessage> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) throw new Error('No active conversation');
		let parentId: string | null = null;
		if (parent === '-1') {
			const am = conversationsStore.activeMessages;
			if (am.length > 0) parentId = am[am.length - 1].id;
			else {
				const all = await conversationsStore.getConversationMessages(activeConv.id);
				const r = all.find((m) => m.parent === null && m.type === 'root');
				parentId = r ? r.id : await DatabaseService.createRootMessage(activeConv.id);
			}
		} else parentId = parent;
		const message = await DatabaseService.createMessageBranch(
			{
				convId: activeConv.id,
				role,
				content,
				type,
				timestamp: Date.now(),
				toolCalls: '',
				children: [],
				extra: extras
			},
			parentId
		);
		conversationsStore.addMessageToActive(message);
		await conversationsStore.updateCurrentNode(message.id);
		conversationsStore.updateConversationTimestamp();
		return message;
	}

	async addSystemPrompt(): Promise<void> {
		let activeConv = conversationsStore.activeConversation;
		if (!activeConv) {
			await conversationsStore.createConversation();
			activeConv = conversationsStore.activeConversation;
		}
		if (!activeConv) return;
		try {
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const rootMessage = allMessages.find((m) => m.type === 'root' && m.parent === null);
			const rootId = rootMessage
				? rootMessage.id
				: await DatabaseService.createRootMessage(activeConv.id);
			const existingSystemMessage = allMessages.find(
				(m) => m.role === MessageRole.SYSTEM && m.parent === rootId
			);
			if (existingSystemMessage) {
				this.state.pendingEditMessageId = existingSystemMessage.id;
				if (!conversationsStore.activeMessages.some((m) => m.id === existingSystemMessage.id))
					conversationsStore.activeMessages.unshift(existingSystemMessage);
				return;
			}
			const am = conversationsStore.activeMessages;
			const firstActiveMessage = am.find((m) => m.parent === rootId);
			const systemMessage = await DatabaseService.createSystemMessage(
				activeConv.id,
				SYSTEM_MESSAGE_PLACEHOLDER,
				rootId
			);
			if (firstActiveMessage) {
				await DatabaseService.updateMessage(firstActiveMessage.id, {
					parent: systemMessage.id
				});
				await DatabaseService.updateMessage(systemMessage.id, {
					children: [firstActiveMessage.id]
				});
				const updatedRootChildren = rootMessage
					? rootMessage.children.filter((id: string) => id !== firstActiveMessage.id)
					: [];
				await DatabaseService.updateMessage(rootId, {
					children: [
						...updatedRootChildren.filter((id: string) => id !== systemMessage.id),
						systemMessage.id
					]
				});
				const firstMsgIndex = conversationsStore.findMessageIndex(firstActiveMessage.id);
				if (firstMsgIndex !== -1)
					conversationsStore.updateMessageAtIndex(firstMsgIndex, {
						parent: systemMessage.id
					});
			}
			conversationsStore.activeMessages.unshift(systemMessage);
			this.state.pendingEditMessageId = systemMessage.id;
			conversationsStore.updateConversationTimestamp();
		} catch (error) {
			logger.error('Failed to add system prompt:', error);
		}
	}

	async removeSystemPromptPlaceholder(messageId: string): Promise<boolean> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return false;
		try {
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const systemMessage = findMessageById(allMessages, messageId);
			if (!systemMessage || systemMessage.role !== MessageRole.SYSTEM) return false;
			const rootMessage = allMessages.find((m) => m.type === 'root' && m.parent === null);
			if (!rootMessage) return false;
			if (allMessages.length === 2 && systemMessage.children.length === 0) {
				await conversationsStore.deleteConversation(activeConv.id);
				return true;
			}
			for (const childId of systemMessage.children) {
				await DatabaseService.updateMessage(childId, {
					parent: rootMessage.id
				});
				const childIndex = conversationsStore.findMessageIndex(childId);
				if (childIndex !== -1)
					conversationsStore.updateMessageAtIndex(childIndex, {
						parent: rootMessage.id
					});
			}
			await DatabaseService.updateMessage(rootMessage.id, {
				children: [
					...rootMessage.children.filter((id: string) => id !== messageId),
					...systemMessage.children
				]
			});
			await DatabaseService.deleteMessage(messageId);
			const systemIndex = conversationsStore.findMessageIndex(messageId);
			if (systemIndex !== -1) conversationsStore.activeMessages.splice(systemIndex, 1);
			conversationsStore.updateConversationTimestamp();
			return false;
		} catch (error) {
			logger.error('Failed to remove system prompt placeholder:', error);
			return false;
		}
	}

	async sendMessage(
		content: string,
		extras?: DatabaseMessageExtra[],
		mode: 'followup' | 'steering' = 'followup'
	): Promise<void> {
		if (!content.trim() && (!extras || extras.length === 0)) return;

		const tokenCache = new SvelteMap<string, FileReadResult>();
		await expandPathTokensInMessage(content, tokenCache);

		const resourceExtras = mcpStore.consumeResourceAttachmentsAsExtras();
		const allExtras = resourceExtras.length > 0 ? [...(extras || []), ...resourceExtras] : extras;

		const activeConv = conversationsStore.activeConversation;
		if (activeConv && this.state.isChatLoadingForConversation(activeConv.id)) {
			if (mode === 'steering') {
				const convId = activeConv.id;
				if (this.queue.hasSteeringRequest(convId)) {
					toast.warning('A steering message is already queued');
					return;
				}
				const currentConfig = config();
				const perChatOverrides = activeConv.mcpServerOverrides;
				const agenticConfig = agenticStore.getConfig(currentConfig, perChatOverrides);
				if (!agenticConfig.enabled) {
					this.queue.enqueue(convId, content, allExtras, 'followup');
					return;
				}
				this.queue.setSteeringRequest(convId, content, allExtras);
				this.stopGenerationForChat(convId);
				return;
			}
			this.queue.enqueue(activeConv.id, content, allExtras, 'followup');
			return;
		}

		let isNewConversation = false;
		if (!activeConv) {
			await conversationsStore.createConversation();
			isNewConversation = true;
		}
		const currentConv = conversationsStore.activeConversation;
		if (!currentConv) return;
		this.errorHandler.showErrorDialog(null);
		this.state.setChatLoading(currentConv.id, true);
		this.state.clearChatStreaming(currentConv.id);
		let assistantMessage: DatabaseMessage | undefined;
		try {
			let parentIdForUserMessage: string | undefined;
			if (isNewConversation) {
				const rootId = await DatabaseService.createRootMessage(currentConv.id);
				const currentConfig = config();
				let systemPrompt = currentConfig.systemMessage?.toString().trim();
				const folderMemory = conversationsStore.getFolderMemoryForConversation(currentConv.id);
				if (folderMemory) {
					systemPrompt = systemPrompt
						? `${systemPrompt}\n\n--- Folder Memory ---\n${folderMemory}`
						: folderMemory;
				}
				if (systemPrompt) {
					const systemMessage = await DatabaseService.createSystemMessage(
						currentConv.id,
						systemPrompt,
						rootId
					);
					conversationsStore.addMessageToActive(systemMessage);
					parentIdForUserMessage = systemMessage.id;
				} else parentIdForUserMessage = rootId;
			}
			const userMessage = await this.addMessage(
				MessageRole.USER,
				content,
				MessageType.TEXT,
				parentIdForUserMessage ?? '-1',
				allExtras
			);
			if (isNewConversation && content)
				await conversationsStore.updateConversationName(
					currentConv.id,
					generateConversationTitle(content, Boolean(config().titleGenerationUseFirstLine))
				);
			assistantMessage = await this.createAssistantMessage(userMessage.id);
			conversationsStore.addMessageToActive(assistantMessage);
			await this.streamManager.streamChatCompletion(
				conversationsStore.activeMessages.slice(0, -1),
				assistantMessage,
				undefined,
				undefined,
				undefined,
				tokenCache
			);
		} catch (error) {
			if (isAbortError(error)) {
				this.state.setChatLoading(currentConv.id, false);
				if (assistantMessage) {
					const idx = conversationsStore.findMessageIndex(assistantMessage.id);
					if (idx !== -1) {
						const msg = conversationsStore.activeMessages[idx];
						if (!msg.content.trim()) {
							this.state.markMessageCancelled(assistantMessage.id);
						}
					}
				}
				return;
			}
			logger.error('Failed to send message:', error);
			this.state.setChatLoading(currentConv.id, false);
			this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
		}
	}

	async updateMessage(messageId: string, newContent: string): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;
		if (this.state.isChatLoadingForConversation(activeConv.id)) await this.stopGeneration();
		const result = this.state.findMessageByIdWithRole(messageId, MessageRole.USER);
		if (!result) return;
		const { message: messageToUpdate, index: messageIndex } = result;
		const originalContent = messageToUpdate.content;
		let assistantMessage: DatabaseMessage | undefined;
		try {
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const rootMessage = allMessages.find((m) => m.type === 'root' && m.parent === null);
			const isFirstUserMessage = rootMessage && messageToUpdate.parent === rootMessage.id;
			conversationsStore.updateMessageAtIndex(messageIndex, {
				content: newContent
			});
			await DatabaseService.updateMessage(messageId, { content: newContent });
			if (isFirstUserMessage && newContent.trim())
				await conversationsStore.updateConversationTitleWithConfirmation(
					activeConv.id,
					generateConversationTitle(newContent, Boolean(config().titleGenerationUseFirstLine))
				);
			const messagesToRemove = conversationsStore.activeMessages.slice(messageIndex + 1);
			for (const message of messagesToRemove) await DatabaseService.deleteMessage(message.id);
			conversationsStore.sliceActiveMessages(messageIndex + 1);
			conversationsStore.updateConversationTimestamp();
			this.state.setChatLoading(activeConv.id, true);
			this.state.clearChatStreaming(activeConv.id);
			assistantMessage = await this.createAssistantMessage();
			conversationsStore.addMessageToActive(assistantMessage);
			await conversationsStore.updateCurrentNode(assistantMessage.id);
			await this.streamManager.streamChatCompletion(
				conversationsStore.activeMessages.slice(0, -1),
				assistantMessage,
				undefined,
				() => {
					conversationsStore.updateMessageAtIndex(conversationsStore.findMessageIndex(messageId), {
						content: originalContent
					});
				}
			);
		} catch (error) {
			if (isAbortError(error)) {
				if (assistantMessage) {
					const idx = conversationsStore.findMessageIndex(assistantMessage.id);
					if (idx !== -1) {
						const msg = conversationsStore.activeMessages[idx];
						if (!msg.content.trim()) {
							this.state.markMessageCancelled(assistantMessage.id);
						}
					}
				}
				return;
			}
			logger.error('Failed to update message:', error);
			this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
		}
	}

	async regenerateMessage(messageId: string): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv || this.state.isChatLoadingForConversation(activeConv.id)) return;
		const result = this.state.findMessageByIdWithRole(messageId, MessageRole.ASSISTANT);
		if (!result) return;
		const { index: messageIndex } = result;
		let assistantMessage: DatabaseMessage | undefined;
		try {
			const messagesToRemove = conversationsStore.activeMessages.slice(messageIndex);
			for (const message of messagesToRemove) {
				this.state.clearMessageStatus(message.id);
				await DatabaseService.deleteMessage(message.id);
			}
			conversationsStore.sliceActiveMessages(messageIndex);
			conversationsStore.updateConversationTimestamp();
			this.state.setChatLoading(activeConv.id, true);
			this.state.clearChatStreaming(activeConv.id);
			const parentMessageId =
				conversationsStore.activeMessages.length > 0
					? conversationsStore.activeMessages[conversationsStore.activeMessages.length - 1].id
					: undefined;
			assistantMessage = await this.createAssistantMessage(parentMessageId);
			conversationsStore.addMessageToActive(assistantMessage);
			await this.streamManager.streamChatCompletion(
				conversationsStore.activeMessages.slice(0, -1),
				assistantMessage
			);
		} catch (error) {
			if (isAbortError(error)) {
				this.state.setChatLoading(activeConv?.id || '', false);
				if (assistantMessage) {
					const idx = conversationsStore.findMessageIndex(assistantMessage.id);
					if (idx !== -1) {
						const msg = conversationsStore.activeMessages[idx];
						if (!msg.content.trim()) {
							this.state.markMessageCancelled(assistantMessage.id);
						}
					}
				}
				return;
			}
			logger.error('Failed to regenerate message:', error);
			this.state.setChatLoading(activeConv?.id || '', false);
			this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
		}
	}

	async regenerateMessageWithBranching(messageId: string, modelOverride?: string): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv || this.state.isChatLoadingForConversation(activeConv.id)) return;
		let newAssistantMessage: DatabaseMessage | undefined;
		try {
			const idx = conversationsStore.findMessageIndex(messageId);
			if (idx === -1) return;
			const msg = conversationsStore.activeMessages[idx];
			if (msg.role !== MessageRole.ASSISTANT) return;
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const parentMessage = findMessageById(allMessages, msg.parent);
			if (!parentMessage) return;

			this.state.setChatLoading(activeConv.id, true);
			this.state.clearChatStreaming(activeConv.id);

			newAssistantMessage = await DatabaseService.createMessageBranch(
				{
					convId: msg.convId,
					type: msg.type,
					timestamp: Date.now(),
					role: msg.role,
					content: '',
					toolCalls: '',
					children: [],
					model: null
				},
				parentMessage.id
			);
			if (!newAssistantMessage) return;

			await conversationsStore.updateCurrentNode(newAssistantMessage.id);
			conversationsStore.updateConversationTimestamp();
			await conversationsStore.refreshActiveMessages();

			const conversationPath = filterByLeafNodeId(
				allMessages,
				parentMessage.id,
				false
			) as DatabaseMessage[];

			const modelToUse = modelOverride || undefined;

			await this.streamManager.streamChatCompletion(
				conversationPath,
				newAssistantMessage,
				undefined,
				undefined,
				modelToUse
			);
		} catch (error) {
			if (isAbortError(error)) {
				this.state.setChatLoading(activeConv?.id || '', false);
				if (newAssistantMessage) {
					const idx = conversationsStore.findMessageIndex(newAssistantMessage.id);
					if (idx !== -1) {
						const m = conversationsStore.activeMessages[idx];
						if (!m.content.trim()) {
							this.state.markMessageCancelled(newAssistantMessage.id);
						}
					}
				}
				return;
			}
			logger.error('Failed to regenerate message with branching:', error);
			this.state.setChatLoading(activeConv?.id || '', false);
			this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
		}
	}

	async getDeletionInfo(messageId: string): Promise<{
		totalCount: number;
		userMessages: number;
		assistantMessages: number;
		messageTypes: string[];
	}> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) {
			return { totalCount: 0, userMessages: 0, assistantMessages: 0, messageTypes: [] };
		}
		const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
		return MessageUtilsService.getDeletionInfo(
			allMessages,
			messageId,
			findMessageById,
			findDescendantMessages
		);
	}

	async deleteMessage(messageId: string): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;
		try {
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const messageToDelete = findMessageById(allMessages, messageId);

			if (!messageToDelete) return;

			const currentPath = filterByLeafNodeId(allMessages, activeConv.currNode || '', false);
			const isInCurrentPath = currentPath.some((m) => m.id === messageId);

			if (isInCurrentPath && messageToDelete.parent) {
				const siblings = allMessages.filter(
					(m) => m.parent === messageToDelete.parent && m.id !== messageId
				);

				if (siblings.length > 0) {
					const latestSibling = siblings.reduce((latest, sibling) =>
						sibling.timestamp > latest.timestamp ? sibling : latest
					);

					await conversationsStore.updateCurrentNode(findLeafNode(allMessages, latestSibling.id));
				} else if (messageToDelete.parent) {
					await conversationsStore.updateCurrentNode(
						findLeafNode(allMessages, messageToDelete.parent)
					);
				}
			}

			await DatabaseService.deleteMessageCascading(activeConv.id, messageId);
			await conversationsStore.refreshActiveMessages();

			conversationsStore.updateConversationTimestamp();
		} catch (error) {
			logger.error('Failed to delete message:', error);
		}
	}

	async editAssistantMessage(
		messageId: string,
		newContent: string,
		shouldBranch: boolean
	): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv || this.state.isChatLoadingForConversation(activeConv.id)) return;

		const result = this.state.findMessageByIdWithRole(messageId, MessageRole.ASSISTANT);
		if (!result) return;

		const { message: msg, index: idx } = result;

		try {
			this.state.clearMessageStatus(messageId);
			if (shouldBranch) {
				const newMessage = await DatabaseService.createMessageBranch(
					{
						convId: msg.convId,
						type: msg.type,
						timestamp: Date.now(),
						role: msg.role,
						content: newContent,
						toolCalls: msg.toolCalls || '',
						children: [],
						model: msg.model
					},
					msg.parent!
				);

				await conversationsStore.updateCurrentNode(newMessage.id);
			} else {
				await DatabaseService.updateMessage(msg.id, { content: newContent });
				conversationsStore.updateMessageAtIndex(idx, { content: newContent });
			}

			conversationsStore.updateConversationTimestamp();

			await conversationsStore.refreshActiveMessages();
		} catch (error) {
			logger.error('Failed to edit assistant message:', error);
		}
	}

	async editUserMessagePreserveResponses(
		messageId: string,
		newContent: string,
		newExtras?: DatabaseMessageExtra[]
	): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;

		const result = this.state.findMessageByIdWithRole(messageId, MessageRole.USER);
		if (!result) return;

		const { message: msg, index: idx } = result;
		try {
			const updateData: Partial<DatabaseMessage> = { content: newContent };

			if (newExtras !== undefined) updateData.extra = JSON.parse(JSON.stringify(newExtras));

			await DatabaseService.updateMessage(messageId, updateData);

			conversationsStore.updateMessageAtIndex(idx, updateData);

			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const rootMessage = allMessages.find((m) => m.type === 'root' && m.parent === null);

			if (rootMessage && msg.parent === rootMessage.id && newContent.trim()) {
				await conversationsStore.updateConversationTitleWithConfirmation(
					activeConv.id,
					newContent.trim()
				);
				agenticStore.clearAutoToolSelection();
			}

			conversationsStore.updateConversationTimestamp();
		} catch (error) {
			logger.error('Failed to edit user message:', error);
		}
	}

	async editMessageWithBranching(
		messageId: string,
		newContent: string,
		newExtras?: DatabaseMessageExtra[]
	): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv || this.state.isChatLoadingForConversation(activeConv.id)) return;
		let result = this.state.findMessageByIdWithRole(messageId, MessageRole.USER);
		if (!result) result = this.state.findMessageByIdWithRole(messageId, MessageRole.SYSTEM);
		if (!result) return;
		const { message: msg, index: idx } = result;
		try {
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const rootMessage = allMessages.find((m) => m.type === 'root' && m.parent === null);
			const isFirstUserMessage =
				msg.role === MessageRole.USER && rootMessage && msg.parent === rootMessage.id;
			const extrasToUse =
				newExtras !== undefined
					? JSON.parse(JSON.stringify(newExtras))
					: msg.extra
						? JSON.parse(JSON.stringify(msg.extra))
						: undefined;

			let messageIdForResponse: string;

			const dbMsg = findMessageById(allMessages, msg.id);
			const hasChildren = dbMsg ? dbMsg.children.length > 0 : msg.children.length > 0;

			if (!hasChildren) {
				const updates: Partial<DatabaseMessage> = {
					content: newContent,
					timestamp: Date.now(),
					extra: extrasToUse
				};
				await DatabaseService.updateMessage(msg.id, updates);
				conversationsStore.updateMessageAtIndex(idx, updates);
				messageIdForResponse = msg.id;
			} else {
				const parentId = msg.parent || rootMessage?.id;
				if (!parentId) return;
				const newMessage = await DatabaseService.createMessageBranch(
					{
						convId: msg.convId,
						type: msg.type,
						timestamp: Date.now(),
						role: msg.role,
						content: newContent,
						toolCalls: msg.toolCalls || '',
						children: [],
						extra: extrasToUse,
						model: msg.model
					},
					parentId
				);
				await conversationsStore.updateCurrentNode(newMessage.id);
				messageIdForResponse = newMessage.id;
			}

			conversationsStore.updateConversationTimestamp();
			if (isFirstUserMessage && newContent.trim()) {
				await conversationsStore.updateConversationTitleWithConfirmation(
					activeConv.id,
					generateConversationTitle(newContent, Boolean(config().titleGenerationUseFirstLine))
				);
				agenticStore.clearAutoToolSelection();
			}
			await conversationsStore.refreshActiveMessages();
			if (msg.role === MessageRole.USER)
				await this.generateResponseForMessage(messageIdForResponse);
		} catch (error) {
			logger.error('Failed to edit message with branching:', error);
		}
	}

	async stopGeneration(): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;
		await this.stopGenerationForChat(activeConv.id);
	}

	async stopGenerationForChat(convId: string): Promise<void> {
		await this.streamManager.stopGenerationForChat(convId);
	}

	private async createAssistantMessage(parentId?: string): Promise<DatabaseMessage> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) throw new Error('No active conversation');
		return await DatabaseService.createMessageBranch(
			{
				convId: activeConv.id,
				type: MessageType.TEXT,
				role: MessageRole.ASSISTANT,
				content: '',
				timestamp: Date.now(),
				toolCalls: '',
				children: [],
				model: null
			},
			parentId || null
		);
	}

	private async generateResponseForMessage(userMessageId: string): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;

		this.errorHandler.showErrorDialog(null);
		this.state.setChatLoading(activeConv.id, true);
		this.state.clearChatStreaming(activeConv.id);

		let assistantMessage: DatabaseMessage | undefined;
		try {
			const allMessages = await conversationsStore.getConversationMessages(activeConv.id);
			const conversationPath = filterByLeafNodeId(
				allMessages,
				userMessageId,
				false
			) as DatabaseMessage[];
			assistantMessage = await DatabaseService.createMessageBranch(
				{
					convId: activeConv.id,
					type: MessageType.TEXT,
					timestamp: Date.now(),
					role: MessageRole.ASSISTANT,
					content: '',
					toolCalls: '',
					children: [],
					model: null
				},
				userMessageId
			);
			if (!assistantMessage) return;

			conversationsStore.addMessageToActive(assistantMessage);

			await this.streamManager.streamChatCompletion(conversationPath, assistantMessage);
		} catch (error) {
			if (isAbortError(error)) {
				this.state.setChatLoading(activeConv.id, false);
				if (assistantMessage) {
					const idx = conversationsStore.findMessageIndex(assistantMessage.id);
					if (idx !== -1) {
						const msg = conversationsStore.activeMessages[idx];
						if (!msg.content.trim()) {
							this.state.markMessageCancelled(assistantMessage.id);
						}
					}
				}
				return;
			}
			logger.error('Failed to generate response:', error);
			this.state.setChatLoading(activeConv.id, false);
			this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
		}
	}

	private async processPostStream(convId: string): Promise<void> {
		const steering = this.queue.getSteeringRequest(convId);
		if (steering) {
			this.queue.clearSteeringRequest(convId);
			await this.sendMessage(steering.content, steering.extras, 'followup').catch((err) =>
				logger.error('Failed to send steering message:', err)
			);
		} else {
			await this.drainQueue(convId).catch((err) => logger.error('Failed to drain queue:', err));
		}
	}

	private async onStopCleanup(
		convId: string,
		streamingState?: { response: string; messageId: string }
	): Promise<void> {
		const steering = this.queue.getSteeringRequest(convId);
		if (steering) {
			this.queue.clearSteeringRequest(convId);
			if (streamingState && !streamingState.response.trim()) {
				this.state.markMessageCancelled(streamingState.messageId);
			}
			await this.sendMessage(steering.content, steering.extras, 'followup').catch((err) =>
				logger.error('Failed to send steering message:', err)
			);
			return;
		}

		if (streamingState && !streamingState.response.trim()) {
			this.state.markMessageCancelled(streamingState.messageId);
			return;
		}

		if (!streamingState) {
			const activeConv = conversationsStore.activeConversation;
			const messages =
				activeConv && convId === activeConv.id
					? conversationsStore.activeMessages
					: await conversationsStore.getConversationMessages(convId);
			for (let i = messages.length - 1; i >= 0; i--) {
				const msg = messages[i];
				if (msg.role === MessageRole.ASSISTANT && !msg.content.trim()) {
					this.state.markMessageCancelled(msg.id);
					break;
				}
			}
		}
	}

	private async drainQueue(convId: string): Promise<void> {
		const item = this.queue.dequeue(convId);
		if (!item) return;
		const activeConv = conversationsStore.activeConversation;
		if (activeConv?.id !== convId) return;
		await this.sendMessage(item.content, item.extras, item.mode);
	}
}
