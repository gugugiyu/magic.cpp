/**
 * HTTP handlers for /api/folders/* endpoints.
 */

import type { DrizzleDB } from "../database/index.ts";
import {
  getAllFolders,
  getFolder,
  createFolder,
  updateFolder,
  deleteFolder,
} from "../database/queries/folders.ts";
import { getConversationsByFolderId } from "../database/queries/conversations.ts";
import { createLogger } from "../utils/logger.ts";

const log = createLogger("api");

function uuid(): string {
  return crypto.randomUUID();
}

/**
 * GET /api/folders
 */
export function handleGetFolders(db: DrizzleDB): Response {
  try {
    const folders = getAllFolders(db);
    return Response.json(folders);
  } catch (error) {
    log.error("failed to get folders:", error);
    return Response.json(
      { error: "Failed to retrieve folders" },
      { status: 500 },
    );
  }
}

/**
 * GET /api/folders/:id
 */
export function handleGetFolder(db: DrizzleDB, id: string): Response {
  try {
    const folder = getFolder(db, id);
    if (!folder) {
      return Response.json(
        { error: "Folder not found" },
        { status: 404 },
      );
    }
    return Response.json(folder);
  } catch (error) {
    log.error("failed to get folder:", error);
    return Response.json(
      { error: "Failed to retrieve folder" },
      { status: 500 },
    );
  }
}

/**
 * GET /api/folders/:id/conversations
 */
export function handleGetFolderConversations(db: DrizzleDB, id: string): Response {
  try {
    const folder = getFolder(db, id);
    if (!folder) {
      return Response.json(
        { error: "Folder not found" },
        { status: 404 },
      );
    }
    const conversations = getConversationsByFolderId(db, id);
    return Response.json(conversations);
  } catch (error) {
    log.error("failed to get folder conversations:", error);
    return Response.json(
      { error: "Failed to retrieve folder conversations" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/folders
 * Body: { name: string, description?: string }
 */
export async function handleCreateFolder(req: Request, db: DrizzleDB): Promise<Response> {
  try {
    const body = await req.json();
    if (!body.name || typeof body.name !== "string") {
      return Response.json(
        { error: 'Missing or invalid "name" field' },
        { status: 400 },
      );
    }

    const id = uuid();
    createFolder(db, id, body.name, body.description);

    const folder = getFolder(db, id);
    return Response.json(folder, { status: 201 });
  } catch (error) {
    log.error("failed to create folder:", error);
    return Response.json(
      { error: "Failed to create folder" },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/folders/:id
 * Body: { name?: string, description?: string, summary?: string }
 */
export async function handleUpdateFolder(
  req: Request,
  db: DrizzleDB,
  id: string,
): Promise<Response> {
  try {
    const existing = getFolder(db, id);
    if (!existing) {
      return Response.json(
        { error: "Folder not found" },
        { status: 404 },
      );
    }

    const body = await req.json();
    const updates: { name?: string; description?: string; summary?: string } = {};

    if (body.name !== undefined) updates.name = body.name;
    if (body.description !== undefined) updates.description = body.description;
    if (body.summary !== undefined) updates.summary = body.summary;

    updateFolder(db, id, updates);

    const updated = getFolder(db, id);
    return Response.json(updated);
  } catch (error) {
    log.error("failed to update folder:", error);
    return Response.json(
      { error: "Failed to update folder" },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/folders/:id
 */
export function handleDeleteFolder(db: DrizzleDB, id: string): Response {
  try {
    const existing = getFolder(db, id);
    if (!existing) {
      return Response.json(
        { error: "Folder not found" },
        { status: 404 },
      );
    }

    deleteFolder(db, id);
    return new Response(null, { status: 204 });
  } catch (error) {
    log.error("failed to delete folder:", error);
    return Response.json(
      { error: "Failed to delete folder" },
      { status: 500 },
    );
  }
}
