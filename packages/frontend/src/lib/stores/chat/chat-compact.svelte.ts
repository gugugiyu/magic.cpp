import { DatabaseService } from '$lib/services/database.service';
import { MessageUtilsService } from '$lib/services';
import { conversationsStore } from '$lib/stores/conversations.svelte';
import { selectedModelName } from '$lib/stores/models.svelte';
import { isAbortError } from '$lib/utils';
import { MessageRole, MessageType, AttachmentType } from '$lib/enums';
import type { DatabaseMessage } from '$lib/types';
import type { CompactSessionResponse } from '$lib/types/compact';
import { serverEndpointStore } from '$lib/services/server-endpoint.service';
import { loadingContext } from '$lib/stores/loading-context.svelte';
import { createModuleLogger } from '$lib/utils/logger';
import type { ChatStateManager } from './chat-state.svelte';
import type { ChatErrorHandler } from './chat-error.svelte';

const logger = createModuleLogger('chatCompact');

export class ChatCompactor {
	constructor(
		private state: ChatStateManager,
		private errorHandler: ChatErrorHandler
	) {}

	async compactSession(): Promise<void> {
		const activeConv = conversationsStore.activeConversation;
		if (!activeConv) return;
		if (this.state.isChatLoadingForConversation(activeConv.id)) return;

		const messages = conversationsStore.activeMessages;
		if (messages.length < 2) return;

		this.errorHandler.showErrorDialog(null);
		this.state.setChatLoading(activeConv.id, true);
		this.state.clearChatStreaming(activeConv.id);
		loadingContext.setCompaction(true);

		try {
			const convId = activeConv.id;
			const abortController = new AbortController();
			this.state.abortControllers.set(convId, abortController);

			try {
				const allMessages = await conversationsStore.getConversationMessages(convId);
				const rootMessage = allMessages.find((m) => m.type === 'root' && m.parent === null);
				if (!rootMessage) {
					throw new Error('Root message not found');
				}

				const messagesToCompact = messages.filter((m) => m.id !== rootMessage.id);

				const previousSummary = this.findPreviousCompactionSummary(allMessages);

				const compactRequest = {
					messages: messagesToCompact.map((m) => ({
						role: m.role,
						content: m.content || ''
					})),
					model: selectedModelName() || undefined,
					previousSummary: previousSummary || undefined
				};

				const url = serverEndpointStore.getBaseUrl() || '';
				if (!url) {
					throw new Error('Server endpoint is not configured');
				}

				const response = await fetch(`${url}/compact`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(compactRequest),
					signal: abortController.signal
				});

				if (!response.ok) {
					const errorData = await response.json().catch(() => ({}));
					throw new Error(errorData.error || `Compact request failed: ${response.status}`);
				}

				const compactResult = (await response.json()) as CompactSessionResponse;

				if (
					typeof compactResult.summary !== 'string' ||
					typeof compactResult.tokensSaved !== 'number'
				) {
					throw new Error('Invalid compact response from server');
				}

				const summaryMessage = await DatabaseService.createMessageBranch(
					{
						convId,
						type: MessageType.TEXT,
						role: MessageRole.ASSISTANT,
						content: compactResult.summary,
						timestamp: Date.now(),
						toolCalls: '',
						children: [],
						model: selectedModelName() || null,
						extra: [
							{
								type: AttachmentType.COMPACTION_SUMMARY,
								name: 'compaction_summary',
								tokensSaved: compactResult.tokensSaved
							}
						]
					},
					rootMessage.id
				);

				const firstChildOfRoot = messagesToCompact.find((m) => m.parent === rootMessage.id);

				if (firstChildOfRoot) {
					await DatabaseService.deleteMessageCascading(convId, firstChildOfRoot.id);
				}

				conversationsStore.addMessageToActive(summaryMessage);

				await conversationsStore.refreshActiveMessages();
				await conversationsStore.updateCurrentNode(summaryMessage.id);

				conversationsStore.lastCompactionSummaryId = summaryMessage.id;
				conversationsStore.lastCompactionTokensSaved = compactResult.tokensSaved;

				this.state.setChatLoading(convId, false);
				this.state.clearChatStreaming(convId);
				this.state.setProcessingState(convId, null);
				loadingContext.setCompaction(false);
			} finally {
				this.state.abortControllers.delete(convId);
			}
		} catch (error) {
			if (isAbortError(error)) {
				this.state.setChatLoading(activeConv.id, false);
				loadingContext.setCompaction(false);
				return;
			}
			logger.error('Failed to compact session:', error);
			this.state.setChatLoading(activeConv.id, false);
			loadingContext.setCompaction(false);
			this.errorHandler.showErrorDialog(this.errorHandler.resolveErrorDialogState(error));
		}
	}

	private findPreviousCompactionSummary(allMessages: DatabaseMessage[]): string | null {
		return MessageUtilsService.findPreviousCompactionSummary(allMessages);
	}
}
