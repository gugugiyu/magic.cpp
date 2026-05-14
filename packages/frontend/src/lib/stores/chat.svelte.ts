import {
	MAX_INACTIVE_CONVERSATION_STATES,
	INACTIVE_CONVERSATION_STATE_MAX_AGE_MS
} from '$lib/constants';
import type { ApiProcessingState, DatabaseMessage, DatabaseMessageExtra } from '$lib/types';
import type { ChatMessagePromptProgress, ErrorDialogState } from '$lib/types/chat';
import { MessageRole, MessageType } from '$lib/enums';
import type { ChatUploadedFile } from '$lib/types/chat';
import { ChatStateManager } from './chat/chat-state.svelte';
import { ChatQueueManager } from './chat/chat-queue.svelte';
import { ChatErrorHandler } from './chat/chat-error.svelte';
import { ChatMessageOps } from './chat/chat-message-ops.svelte';
import { ChatCompactor } from './chat/chat-compact.svelte';

class ChatStore {
	readonly state = new ChatStateManager();
	readonly queue = new ChatQueueManager();
	readonly errorHandler = new ChatErrorHandler();
	readonly messageOps: ChatMessageOps;
	readonly compactor: ChatCompactor;

	constructor() {
		this.messageOps = new ChatMessageOps(this.state, this.queue, this.errorHandler);
		this.compactor = new ChatCompactor(this.state, this.errorHandler);
	}

	get activeProcessingState() {
		return this.state.activeProcessingState;
	}
	set activeProcessingState(v: ApiProcessingState | null) {
		this.state.activeProcessingState = v;
	}

	get currentResponse() {
		return this.state.currentResponse;
	}
	set currentResponse(v: string) {
		this.state.currentResponse = v;
	}

	get errorDialogState() {
		return this.state.errorDialogState;
	}
	set errorDialogState(v: ErrorDialogState | null) {
		this.state.errorDialogState = v;
	}

	get isLoading() {
		return this.state.isLoading;
	}
	set isLoading(v: boolean) {
		this.state.isLoading = v;
	}

	get chatLoadingStates() {
		return this.state.chatLoadingStates;
	}
	get chatStreamingStates() {
		return this.state.chatStreamingStates;
	}
	get pendingEditMessageId() {
		return this.state.pendingEditMessageId;
	}
	set pendingEditMessageId(v: string | null) {
		this.state.pendingEditMessageId = v;
	}

	syncLoadingStateForChat(convId: string): void {
		this.messageOps.syncLoadingStateForChat(convId);
	}

	clearUIState(): void {
		this.state.clearUIState();
	}

	setActiveProcessingConversation(conversationId: string | null): void {
		this.state.setActiveProcessingConversation(conversationId);
	}

	getProcessingState(conversationId: string): ApiProcessingState | null {
		return this.state.getProcessingState(conversationId);
	}

	clearProcessingState(conversationId: string): void {
		this.state.clearProcessingState(conversationId);
	}

	getActiveProcessingState(): ApiProcessingState | null {
		return this.state.getActiveProcessingStateValue();
	}

	getCurrentProcessingStateSync(): ApiProcessingState | null {
		return this.state.getActiveProcessingStateValue();
	}

	isStreaming(): boolean {
		return this.state.isStreaming();
	}

	clearEditMode(): void {
		this.state.clearEditMode();
	}

	isEditing(): boolean {
		return this.state.isEditing();
	}

	setEditModeActive(handler: (files: File[]) => void): void {
		this.state.setEditModeActive(handler);
	}

	getAddFilesHandler(): ((files: File[]) => void) | null {
		return this.state.getAddFilesHandler();
	}

	clearPendingEditMessageId(): void {
		this.state.clearPendingEditMessageId();
	}

	savePendingDraft(message: string, files: ChatUploadedFile[]): void {
		this.state.savePendingDraft(message, files);
	}

	consumePendingDraft(): { message: string; files: ChatUploadedFile[] } | null {
		return this.state.consumePendingDraft();
	}

	hasPendingDraft(): boolean {
		return this.state.hasPendingDraft();
	}

	getAllLoadingChats(): string[] {
		return this.state.getAllLoadingChats();
	}

	getAllStreamingChats(): string[] {
		return this.state.getAllStreamingChats();
	}

	getChatStreamingPublic(convId: string): { response: string; messageId: string } | undefined {
		return this.state.getChatStreamingPublic(convId);
	}

	isChatLoadingPublic(convId: string): boolean {
		return this.state.isChatLoadingPublic(convId);
	}

	getMessageStatus(messageId: string): { type: 'cancelled' } | undefined {
		return this.state.getMessageStatus(messageId);
	}

	clearMessageStatus(messageId: string): void {
		this.state.clearMessageStatus(messageId);
	}

	getMessageQueueLength(convId: string): number {
		return this.queue.getLength(convId);
	}

	hasQueuedMessages(convId: string): boolean {
		return this.queue.hasItems(convId);
	}

	hasSteeringRequest(convId: string): boolean {
		return this.queue.hasSteeringRequest(convId);
	}

	cleanupOldConversationStates(activeConversationIds?: string[]): number {
		const now = Date.now();
		const activeIdsList = activeConversationIds ?? [];
		const preserveIds = this.state.activeConversationId
			? [...activeIdsList, this.state.activeConversationId]
			: activeIdsList;
		const allConvIds = [
			...new Set([
				...this.state.chatLoadingStates.keys(),
				...this.state.chatStreamingStates.keys(),
				...this.state.abortControllers.keys(),
				...this.state.processingStates.keys(),
				...this.state.conversationStateTimestamps.keys()
			])
		];
		const cleanupCandidates: Array<{ convId: string; lastAccessed: number }> = [];
		for (const convId of allConvIds) {
			if (preserveIds.includes(convId)) continue;
			if (this.state.chatLoadingStates.get(convId)) continue;
			if (this.state.chatStreamingStates.has(convId)) continue;
			const ts = this.state.conversationStateTimestamps.get(convId);
			cleanupCandidates.push({ convId, lastAccessed: ts?.lastAccessed ?? 0 });
		}
		cleanupCandidates.sort((a, b) => a.lastAccessed - b.lastAccessed);
		let cleanedUp = 0;
		for (const { convId, lastAccessed } of cleanupCandidates) {
			if (
				cleanupCandidates.length - cleanedUp > MAX_INACTIVE_CONVERSATION_STATES ||
				now - lastAccessed > INACTIVE_CONVERSATION_STATE_MAX_AGE_MS
			) {
				this.state.cleanupConversationState(convId);
				this.queue.cleanupConversationState(convId);
				cleanedUp++;
			}
		}
		return cleanedUp;
	}

	dismissErrorDialog(): void {
		this.errorHandler.dismissErrorDialog();
	}

	getTrackedConversationCount(): number {
		return this.state.getTrackedConversationCount();
	}

	async addMessage(
		role: MessageRole,
		content: string,
		type: MessageType = MessageType.TEXT,
		parent: string = '-1',
		extras?: DatabaseMessageExtra[]
	): Promise<DatabaseMessage> {
		return this.messageOps.addMessage(role, content, type, parent, extras);
	}

	async addSystemPrompt(): Promise<void> {
		return this.messageOps.addSystemPrompt();
	}

	async removeSystemPromptPlaceholder(messageId: string): Promise<boolean> {
		return this.messageOps.removeSystemPromptPlaceholder(messageId);
	}

	async sendMessage(
		content: string,
		extras?: DatabaseMessageExtra[],
		mode: 'followup' | 'steering' = 'followup'
	): Promise<void> {
		return this.messageOps.sendMessage(content, extras, mode);
	}

	async stopGeneration(): Promise<void> {
		return this.messageOps.stopGeneration();
	}

	async stopGenerationForChat(convId: string): Promise<void> {
		return this.messageOps.stopGenerationForChat(convId);
	}

	async updateMessage(messageId: string, newContent: string): Promise<void> {
		return this.messageOps.updateMessage(messageId, newContent);
	}

	async regenerateMessage(messageId: string): Promise<void> {
		return this.messageOps.regenerateMessage(messageId);
	}

	async regenerateMessageWithBranching(messageId: string, modelOverride?: string): Promise<void> {
		return this.messageOps.regenerateMessageWithBranching(messageId, modelOverride);
	}

	async getDeletionInfo(messageId: string): Promise<{
		totalCount: number;
		userMessages: number;
		assistantMessages: number;
		messageTypes: string[];
	}> {
		return this.messageOps.getDeletionInfo(messageId);
	}

	async deleteMessage(messageId: string): Promise<void> {
		return this.messageOps.deleteMessage(messageId);
	}

	async continueAssistantMessage(messageId: string): Promise<void> {
		return this.messageOps.streamManager.continueAssistantMessage(messageId);
	}

	async editAssistantMessage(
		messageId: string,
		newContent: string,
		shouldBranch: boolean
	): Promise<void> {
		return this.messageOps.editAssistantMessage(messageId, newContent, shouldBranch);
	}

	async editUserMessagePreserveResponses(
		messageId: string,
		newContent: string,
		newExtras?: DatabaseMessageExtra[]
	): Promise<void> {
		return this.messageOps.editUserMessagePreserveResponses(messageId, newContent, newExtras);
	}

	async editMessageWithBranching(
		messageId: string,
		newContent: string,
		newExtras?: DatabaseMessageExtra[]
	): Promise<void> {
		return this.messageOps.editMessageWithBranching(messageId, newContent, newExtras);
	}

	async compactSession(): Promise<void> {
		return this.compactor.compactSession();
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
		return this.messageOps.streamManager.updateProcessingStateFromTimings(
			timingData,
			conversationId
		);
	}

	restoreProcessingStateFromMessages(messages: DatabaseMessage[], conversationId: string): void {
		return this.messageOps.streamManager.restoreProcessingStateFromMessages(
			messages,
			conversationId
		);
	}

	getConversationModel(messages: DatabaseMessage[]): string | null {
		return this.messageOps.streamManager.getConversationModel(messages);
	}
}

export const chatStore = new ChatStore();

export const activeProcessingState = () => chatStore.state.activeProcessingState;
export const currentResponse = () => chatStore.state.currentResponse;
export const errorDialog = () => chatStore.state.errorDialogState;
export const getAddFilesHandler = () => chatStore.state.getAddFilesHandler();
export const getAllLoadingChats = () => chatStore.state.getAllLoadingChats();
export const getAllStreamingChats = () => chatStore.state.getAllStreamingChats();
export const getChatStreaming = (convId: string) => chatStore.state.getChatStreamingPublic(convId);
export const isChatLoading = (convId: string) => chatStore.state.isChatLoadingPublic(convId);
export const isChatStreaming = () => chatStore.state.isStreaming();
export const isEditing = () => chatStore.state.isEditing();
export const isLoading = () => chatStore.state.isLoading;
export const getMessageQueueLength = (convId: string) => chatStore.queue.getLength(convId);
export const hasQueuedMessages = (convId: string) => chatStore.queue.hasItems(convId);
export const hasSteeringRequest = (convId: string) => chatStore.queue.hasSteeringRequest(convId);
export const pendingEditMessageId = () => chatStore.state.pendingEditMessageId;
export const getMessageStatus = (messageId: string) => chatStore.state.getMessageStatus(messageId);
