/**
 * Folder database queries using Drizzle ORM.
 */

import { eq, desc } from 'drizzle-orm';
import { folders as foldersTable } from '../schema-drizzle.ts';
import type { Folder } from '../schema-drizzle.ts';
import type { DrizzleDB } from '../index.ts';

export function createFolder(db: DrizzleDB, id: string, name: string, description?: string): void {
	db.insert(foldersTable).values({
		id,
		name,
		description: description ?? '',
		summary: '',
		createdAt: Date.now(),
		updatedAt: Date.now()
	}).run();
}

export function getFolder(db: DrizzleDB, id: string): ReturnType<typeof rowToFolder> | undefined {
	const row = db.select().from(foldersTable).where(eq(foldersTable.id, id)).get();
	if (!row) return undefined;
	return rowToFolder(row);
}

export function getAllFolders(db: DrizzleDB): ReturnType<typeof rowToFolder>[] {
	const rows = db
		.select()
		.from(foldersTable)
		.orderBy(desc(foldersTable.updatedAt))
		.all();
	return rows.map(rowToFolder);
}

export function updateFolder(
	db: DrizzleDB,
	id: string,
	updates: { name?: string; description?: string; summary?: string }
): void {
	const set: Partial<typeof foldersTable.$inferInsert> = {};
	if (updates.name !== undefined) set.name = updates.name;
	if (updates.description !== undefined) set.description = updates.description;
	if (updates.summary !== undefined) set.summary = updates.summary;
	set.updatedAt = Date.now();

	db.update(foldersTable).set(set).where(eq(foldersTable.id, id)).run();
}

export function deleteFolder(db: DrizzleDB, id: string): void {
	db.delete(foldersTable).where(eq(foldersTable.id, id)).run();
}

function rowToFolder(row: Folder): {
	id: string;
	name: string;
	description: string;
	summary: string;
	createdAt: number;
	updatedAt: number;
} {
	return {
		id: row.id,
		name: row.name,
		description: row.description ?? '',
		summary: row.summary ?? '',
		createdAt: row.createdAt,
		updatedAt: row.updatedAt
	};
}
