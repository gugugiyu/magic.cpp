/**
 * DatabaseService - Compatibility layer for migration from Dexie to SQLite.
 *
 * This module provides the same interface as the old Dexie-based DatabaseService,
 * but now makes HTTP API calls to the backend SQLite database.
 *
 * All stores (conversations.svelte.ts, chat.svelte.ts) can use this without changes.
 */

import * as conversationsAPI from '$lib/api/conversations.api';
import * as messagesAPI from '$lib/api/messages.api';
import * as foldersAPI from '$lib/api/folders.api';

/**
 * DatabaseService - Static class providing backward-compatible API for conversation/message operations.
 */
export class DatabaseService {
	/**
	 * Conversations
	 */

	static async createConversation(name: string): Promise<DatabaseConversation> {
		return conversationsAPI.createConversation({ name });
	}

	static async getConversation(id: string): Promise<DatabaseConversation | undefined> {
		try {
			return await conversationsAPI.getConversation(id);
		} catch {
			return undefined;
		}
	}

	static async getAllConversations(): Promise<DatabaseConversation[]> {
		return conversationsAPI.getAllConversations();
	}

	static async updateConversation(
		id: string,
		updates: Partial<Omit<DatabaseConversation, 'id'>>
	): Promise<void> {
		await conversationsAPI.updateConversation(id, updates);
	}

	static async deleteConversation(
		id: string,
		options?: { deleteWithForks?: boolean }
	): Promise<void> {
		await conversationsAPI.deleteConversation(id, options);
	}

	static async forkConversation(
		sourceConvId: string,
		atMessageId: string,
		options: { name: string; includeAttachments: boolean }
	): Promise<DatabaseConversation> {
		return conversationsAPI.forkConversation(sourceConvId, {
			messageId: atMessageId,
			name: options.name,
			includeAttachments: options.includeAttachments
		});
	}

	static async importConversations(
		data: { conv: DatabaseConversation; messages: DatabaseMessage[] }[]
	): Promise<{ imported: number; skipped: number }> {
		return conversationsAPI.importConversations(data);
	}

	static async exportConversations(
		limit?: number
	): Promise<{ conv: DatabaseConversation; messages: DatabaseMessage[] }[]> {
		return conversationsAPI.exportConversations(limit);
	}

	static async deleteAllConversations(deleteWithForks: boolean = false): Promise<void> {
		await conversationsAPI.deleteAllConversations(deleteWithForks);
	}

	/**
	 * Messages
	 */

	static async createRootMessage(convId: string): Promise<string> {
		const message = await messagesAPI.createRootMessage(convId);
		return message.id;
	}

	static async createSystemMessage(
		convId: string,
		systemPrompt: string,
		parentId: string
	): Promise<DatabaseMessage> {
		return messagesAPI.createSystemMessage(convId, systemPrompt, parentId);
	}

	static async createMessageBranch(
		message: Omit<DatabaseMessage, 'id'>,
		parentId: string | null
	): Promise<DatabaseMessage> {
		return messagesAPI.createMessageBranch(
			{
				type: message.type,
				role: message.role,
				content: message.content,
				reasoningContent: message.reasoningContent,
				toolCalls: message.toolCalls ?? '',
				toolCallId: message.toolCallId,
				extra: message.extra,
				timings: message.timings,
				model: message.model,
				timestamp: message.timestamp,
				subagentSessionId: message.subagentSessionId
			},
			message.convId,
			parentId
		);
	}

	static async getConversationMessages(convId: string): Promise<DatabaseMessage[]> {
		return messagesAPI.getConversationMessages(convId);
	}

	static async getSubagentSessions(convId: string): Promise<string[]> {
		return messagesAPI.getSubagentSessions(convId);
	}

	static async getSubagentMessages(convId: string, sessionId: string): Promise<DatabaseMessage[]> {
		return messagesAPI.getSubagentMessages(convId, sessionId);
	}

	static async getMessageById(id: string): Promise<DatabaseMessage | undefined> {
		try {
			return await messagesAPI.getMessageById(id);
		} catch {
			return undefined;
		}
	}

	static async addMessageToDatabase(message: DatabaseMessage): Promise<DatabaseMessage> {
		return messagesAPI.createMessage(
			message.convId,
			{
				type: message.type,
				role: message.role,
				content: message.content,
				parentId: message.parent,
				reasoningContent: message.reasoningContent,
				toolCalls: message.toolCalls,
				toolCallId: message.toolCallId,
				extra: message.extra,
				timings: message.timings,
				model: message.model,
				timestamp: message.timestamp,
				subagentSessionId: message.subagentSessionId
			},
			{ parentId: message.parent }
		);
	}

	static async updateMessage(
		id: string,
		updates: Partial<Omit<DatabaseMessage, 'id'>>
	): Promise<void> {
		await messagesAPI.updateMessage(id, updates);
	}

	static async deleteMessage(messageId: string, newParentId?: string): Promise<void> {
		await messagesAPI.deleteMessage(messageId, { newParentId });
	}

	static async deleteMessageCascading(
		conversationId: string,
		messageId: string
	): Promise<string[]> {
		return messagesAPI.deleteMessageCascading(messageId, conversationId);
	}

	/**
	 * Navigation
	 */

	static async updateCurrentNode(convId: string, nodeId: string): Promise<void> {
		await messagesAPI.updateCurrentNode(convId, nodeId);
	}

	/**
	 * Toggles the pinned status of a conversation.
	 *
	 * @param id - Conversation ID
	 * @returns The new pinned status
	 */
	static async toggleConversationPin(id: string): Promise<boolean> {
		const conversation = await this.getConversation(id);
		if (!conversation) {
			throw new Error(`Conversation ${id} not found`);
		}
		const newPinnedState = !conversation.pinned;
		await this.updateConversation(id, { pinned: newPinnedState });
		return newPinnedState;
	}

	/**
	 * Folders
	 */

	static async createFolder(name: string, description?: string): Promise<DatabaseFolder> {
		return foldersAPI.createFolder(name, description);
	}

	static async getFolder(id: string): Promise<DatabaseFolder | undefined> {
		try {
			return await foldersAPI.getFolder(id);
		} catch {
			return undefined;
		}
	}

	static async getAllFolders(): Promise<DatabaseFolder[]> {
		return foldersAPI.getAllFolders();
	}

	static async updateFolder(
		id: string,
		updates: { name?: string; description?: string; summary?: string }
	): Promise<DatabaseFolder> {
		return foldersAPI.updateFolder(id, updates);
	}

	static async deleteFolder(id: string): Promise<void> {
		await foldersAPI.deleteFolder(id);
	}

	static async getFolderConversations(folderId: string): Promise<DatabaseConversation[]> {
		return foldersAPI.getFolderConversations(folderId);
	}
}

// Export db compatibility object for callers that need it
export const db = {
	conversations: {
		add: async (conv: DatabaseConversation) => {
			await conversationsAPI.createConversation({
				name: conv.name,
				mcpServerOverrides: conv.mcpServerOverrides
			});
		},
		get: async (id: string) => {
			try {
				return await conversationsAPI.getConversation(id);
			} catch {
				return undefined;
			}
		},
		update: async (id: string, updates: Partial<DatabaseConversation>) => {
			await conversationsAPI.updateConversation(id, updates);
		},
		delete: async (id: string) => {
			await conversationsAPI.deleteConversation(id);
		},
		orderBy: (_field: string) => ({
			reverse: () => ({
				toArray: async () => conversationsAPI.getAllConversations()
			})
		}),
		filter: () => ({
			toArray: async () => []
		})
	},
	messages: {
		add: async (msg: DatabaseMessage) => {
			await messagesAPI.createMessage(
				msg.convId,
				{
					type: msg.type,
					role: msg.role,
					content: msg.content,
					parentId: msg.parent,
					timestamp: msg.timestamp
				},
				{ parentId: msg.parent }
			);
		},
		get: async (id: string) => {
			try {
				return await messagesAPI.getMessageById(id);
			} catch {
				return undefined;
			}
		},
		update: async (id: string, updates: Partial<DatabaseMessage>) => {
			await messagesAPI.updateMessage(id, updates);
		},
		delete: async (id: string) => {
			await messagesAPI.deleteMessage(id);
		},
		put: async (msg: DatabaseMessage) => {
			await messagesAPI.updateMessage(msg.id, msg);
		},
		where: (_field: string) => ({
			equals: (value: string) => ({
				delete: async () => {
					// Bulk delete not supported via this interface
				},
				sortBy: async (_sortField: string) => {
					return messagesAPI.getConversationMessages(value);
				},
				toArray: async () => {
					return messagesAPI.getConversationMessages(value);
				}
			})
		}),
		bulkGet: async (ids: string[]) => {
			const results = [];
			for (const id of ids) {
				try {
					results.push(await messagesAPI.getMessageById(id));
				} catch {
					results.push(undefined);
				}
			}
			return results;
		},
		bulkPut: async (messages: DatabaseMessage[]) => {
			for (const msg of messages) {
				await messagesAPI.updateMessage(msg.id, msg);
			}
		},
		bulkDelete: async (ids: string[]) => {
			for (const id of ids) {
				await messagesAPI.deleteMessage(id);
			}
		}
	},
	transaction: async <T = void>(_mode: string, _tables: string[], callback: () => Promise<T>) => {
		// Transactions are handled server-side
		return callback();
	}
};
