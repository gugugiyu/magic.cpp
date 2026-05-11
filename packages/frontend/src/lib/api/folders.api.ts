/**
 * Folder API service.
 * HTTP API calls to backend for folder CRUD operations.
 */

import { apiFetch, apiPost } from '$lib/utils/api-fetch';
import { routeUrl, RouteHandlers } from '$lib/utils/api-routes';
import type { DatabaseFolder, DatabaseConversation } from '$lib/types/database';

/**
 * Create a new folder.
 */
export async function createFolder(name: string, description?: string): Promise<DatabaseFolder> {
	return apiPost<DatabaseFolder>(routeUrl(RouteHandlers.createFolder), {
		name,
		description
	});
}

/**
 * Get a folder by ID.
 */
export async function getFolder(id: string): Promise<DatabaseFolder> {
	return apiFetch<DatabaseFolder>(routeUrl(RouteHandlers.getFolder, { id }));
}

/**
 * Get all folders.
 */
export async function getAllFolders(): Promise<DatabaseFolder[]> {
	return apiFetch<DatabaseFolder[]>(routeUrl(RouteHandlers.getFolders));
}

/**
 * Update a folder.
 */
export async function updateFolder(
	id: string,
	updates: { name?: string; description?: string; summary?: string }
): Promise<DatabaseFolder> {
	return apiFetch<DatabaseFolder>(routeUrl(RouteHandlers.updateFolder, { id }), {
		method: 'PUT',
		body: JSON.stringify(updates)
	});
}

/**
 * Delete a folder.
 */
export async function deleteFolder(id: string): Promise<void> {
	await apiFetch(routeUrl(RouteHandlers.deleteFolder, { id }), {
		method: 'DELETE'
	});
}

/**
 * Get conversations in a folder.
 */
export async function getFolderConversations(folderId: string): Promise<DatabaseConversation[]> {
	return apiFetch<DatabaseConversation[]>(
		routeUrl(RouteHandlers.getFolderConversations, { id: folderId })
	);
}
