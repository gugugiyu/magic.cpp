/**
 * Skill I/O service — parses skill markdown files with frontmatter support.
 *
 * All skills (local and provider) follow the directory convention:
 *   <skillName>/SKILL.md
 *
 * Additional files within a skill directory can be read via the read_skill
 * tool's optional `path` parameter.
 */

// SEED SECTION
import qaSystemGuideContent from '#database/seeds/skills/qa-system-guide.md' with { type: 'text' };

import { resolve, join } from 'path';
import { homedir } from 'os';
import { mkdir, rm, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'fs';
import type {
	SkillDefinition,
	SkillFrontmatter,
	SkillSource
} from '#shared/types/skills';
import {
	SKILL_DEFAULT_TITLE,
	SKILL_DEFAULT_DESCRIPTION,
	sanitizeSkillName
} from '#shared/constants/skills';
import { createLogger } from '../utils/logger.ts';
import { loadConfig } from '../config';

const log = createLogger('skill-io');

// ─── Configuration ────────────────────────────────────────────────────────────

/** Convention: all skills stored as <skillName>/SKILL.md */
const SKILL_MD_FILENAME = 'SKILL.md';

/** Configuration for skill source directories. */
interface SkillSourceConfig {
	source: SkillSource;
	dirPath: string;
}

/** Get all configured skill source directories. */
async function getSkillSourceConfigs(): Promise<SkillSourceConfig[]> {
	const configs: SkillSourceConfig[] = [];
	const home = homedir();

	configs.push({
		source: 'local',
		dirPath: loadConfig().resolvedSkillsFolder
	});

	if (home) {
		const globalDirs: { source: SkillSource; subdir: string }[] = [
			{ source: 'claude', subdir: '.claude/skills' },
			{ source: 'gemini', subdir: '.gemini/skills' },
			{ source: 'qwen', subdir: '.qwen/skills' },
			{ source: 'codex', subdir: '.codex/skills' }
		];

		for (const { source, subdir } of globalDirs) {
			const fullPath = resolve(home, subdir);
			if (existsSync(fullPath)) {
				configs.push({ source, dirPath: fullPath });
			}
		}
	}

	return configs;
}

// ─── Path Resolution ──────────────────────────────────────────────────────────

/** Resolve the directory path for a skill within a given store root. */
export function resolveSkillDir(storeRoot: string, name: string): string {
	return resolve(storeRoot, sanitizeSkillName(name));
}

/** Resolve the full path to SKILL.md within a skill directory. */
export function resolveSkillFilePath(storeRoot: string, name: string): string {
	return join(resolveSkillDir(storeRoot, name), SKILL_MD_FILENAME);
}

// ─── Frontmatter Parsing ──────────────────────────────────────────────────────

/** Regex for YAML frontmatter at the start of a file. */
const FRONTMATTER_REGEX = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/;

/**
 * Parse YAML frontmatter from a string (lightweight, no external dependency).
 * Supports: title, description, context, user-invocable, disable-model-invocation.
 * Handles YAML folded scalars (>, |) for multi-line values.
 */
function parseFrontmatter(yaml: string): Record<string, unknown> {
	const result: Record<string, unknown> = {};

	const normalizeKey = (key: string) =>
		key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

	const lines = yaml.split('\n');
	let i = 0;

	while (i < lines.length) {
		const line = lines[i];
		const trimmed = line.trim();

		if (!trimmed || trimmed.startsWith('#')) {
			i++;
			continue;
		}

		const colonIndex = trimmed.indexOf(':');
		if (colonIndex === -1) {
			i++;
			continue;
		}

		const rawKey = trimmed.slice(0, colonIndex).trim();
		const key = normalizeKey(rawKey);
		let valuePart = trimmed.slice(colonIndex + 1).trim();

		const foldMatch = valuePart.match(/^([>|])([+-]?)$/);
		let values: string[] = [];
		let isFolded = false;

		if (foldMatch) {
			isFolded = foldMatch[1] === '>';
			i++;
			while (i < lines.length) {
				const contLine = lines[i];
				if (contLine === '' || contLine.startsWith(' ')) {
					values.push(contLine);
					i++;
				} else {
					break;
				}
			}
		} else {
			i++;
			if (valuePart === '' && i < lines.length) {
				const nextLine = lines[i];
				if (nextLine.startsWith(' ') || nextLine === '') {
					values.push(nextLine);
					i++;
					while (i < lines.length) {
						const contLine = lines[i];
						if (contLine.startsWith(' ') || contLine === '') {
							values.push(contLine);
							i++;
						} else {
							break;
						}
					}
				}
			}
		}

		let value: string;
		if (values.length > 0) {
			const joined = values.join('\n');
			const stripped = joined.replace(/^[ \t]+/gm, '').trim();
			const shouldFold = isFolded || !foldMatch;
			value = shouldFold ? stripped.replace(/\n+/g, ' ') : stripped;
		} else {
			value = valuePart;
		}

		if ((value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))) {
			value = value.slice(1, -1);
		}

		if (value === 'true') result[key] = true;
		else if (value === 'false') result[key] = false;
		else if (!isNaN(Number(value)) && value !== '') result[key] = Number(value);
		else result[key] = value;
	}

	return result;
}

/** Convert raw frontmatter keys to SkillFrontmatter type. */
function toSkillFrontmatter(raw: Record<string, unknown>): SkillFrontmatter {
	return {
		context: raw.context !== undefined ? (raw.context as 'fork') : undefined,
		userInvocable: raw.userInvocable !== undefined ? Boolean(raw.userInvocable) : undefined,
		disableModelInvocation: raw.disableModelInvocation !== undefined
			? Boolean(raw.disableModelInvocation)
			: undefined
	};
}

/**
 * Parse a skill markdown file into a SkillDefinition.
 * Extracts frontmatter, title, description, and content body.
 */
export function parseSkillMarkdown(name: string, content: string, source?: SkillSource): SkillDefinition {
	const frontmatterMatch = content.match(FRONTMATTER_REGEX);

	let rawFrontmatter: Record<string, unknown> = {};
	if (frontmatterMatch) {
		rawFrontmatter = parseFrontmatter(frontmatterMatch[1]);
	}

	const frontmatter = toSkillFrontmatter(rawFrontmatter);

	let title = (rawFrontmatter.title as string) ?? SKILL_DEFAULT_TITLE;
	if (title === SKILL_DEFAULT_TITLE) {
		title = name
			.replace(/[-_]/g, ' ')
			.replace(/\b\w/g, (c) => c.toUpperCase());
	}

	const description = (rawFrontmatter.description as string) ?? SKILL_DEFAULT_DESCRIPTION;

	const result: SkillDefinition = {
		name,
		title,
		description,
		content,
		frontmatter
	};

	if (source) {
		result.source = source;
	}

	return result;
}

/** Check if a skill should be hidden from model discovery. */
export function isSkillVisibleToModel(skill: SkillDefinition): boolean {
	return !skill.frontmatter.disableModelInvocation;
}

// ─── Directory Operations ─────────────────────────────────────────────────────

/** Check if a skill directory with SKILL.md exists. */
export async function skillDirExists(storeRoot: string, name: string): Promise<boolean> {
	return Bun.file(resolveSkillFilePath(storeRoot, name)).exists();
}

/** Read SKILL.md content from a skill directory. Returns null if not found. */
export async function readSkillContent(storeRoot: string, name: string): Promise<string | null> {
	const file = Bun.file(resolveSkillFilePath(storeRoot, name));
	if (!(await file.exists())) return null;
	return await file.text();
}

/** Write SKILL.md to a skill directory (creates directory if needed). */
export async function writeSkillContent(storeRoot: string, name: string, content: string): Promise<void> {
	const dir = resolveSkillDir(storeRoot, name);
	await mkdir(dir, { recursive: true });
	await Bun.write(resolveSkillFilePath(storeRoot, name), content);
}

/** Delete an entire skill directory. Returns true if deleted, false if not found. */
export async function deleteSkillDir(storeRoot: string, name: string): Promise<boolean> {
	const dir = resolveSkillDir(storeRoot, name);
	try {
		await stat(dir);
	} catch {
		return false;
	}
	await rm(dir, { recursive: true, force: true });
	return true;
}

/** Read a file within a skill directory. Returns null if not found. */
export async function readSkillFile(storeRoot: string, name: string, relPath: string): Promise<string | null> {
	if (relPath.includes('..')) return null;
	const dir = resolveSkillDir(storeRoot, name);
	const fullPath = resolve(dir, relPath);
	if (!fullPath.startsWith(dir)) return null;

	const file = Bun.file(fullPath);
	if (!(await file.exists())) return null;
	return await file.text();
}

/** List entries within a skill subdirectory at depth 1. Returns formatted string. */
export async function listSkillDirectory(storeRoot: string, name: string, relPath?: string): Promise<string | null> {
	const baseDir = relPath ? resolve(resolveSkillDir(storeRoot, name), relPath) : resolveSkillDir(storeRoot, name);
	const skillDir = resolveSkillDir(storeRoot, name);
	if (!baseDir.startsWith(skillDir)) return null;

	let entries: string[];
	try {
		entries = await readdir(baseDir);
	} catch {
		return null;
	}

	const lines: string[] = [];
	for (const entry of entries.sort()) {
		try {
			const s = await stat(join(baseDir, entry));
			const type = s.isDirectory() ? 'dir' : 'file';
			const size = s.isFile() ? ` (${s.size}B)` : '';
			lines.push(`${type}  ${entry}${size}`);
		} catch {
			lines.push(`?     ${entry}`);
		}
	}
	return lines.length > 0 ? lines.join('\n') : '(empty directory)';
}

// ─── Skill Discovery ──────────────────────────────────────────────────────────

/**
 * Recursively scan a directory for SKILL.md files.
 * Returns entries as { name: skillName, path: relativePath } where
 * name is extracted from the parent directory of SKILL.md.
 */
async function scanSkillFiles(dirPath: string, basePath: string = ''): Promise<string[]> {
	const results: string[] = [];

	let entries: string[];
	try {
		entries = await readdir(dirPath);
	} catch {
		return results;
	}

	for (const entry of entries) {
		const fullPath = join(dirPath, entry);
		const entryPath = basePath ? `${basePath}/${entry}` : entry;
		const s = await stat(fullPath).catch(() => null);
		if (!s) continue;

		if (s.isDirectory()) {
			results.push(...await scanSkillFiles(fullPath, entryPath));
		} else if (entry === SKILL_MD_FILENAME && basePath) {
			results.push(basePath.split('/').pop()!);
		}
	}

	return results;
}

// ─── Service API ──────────────────────────────────────────────────────────────

/** Track which source each skill came from (for writes). */
const skillSourceMap = new Map<string, { storeRoot: string; source: SkillSource }>();

/** Find the source for a skill by name. */
export async function findSkillSource(name: string): Promise<{ storeRoot: string; source: SkillSource } | null> {
	const cached = skillSourceMap.get(name);
	if (cached) return cached;

	for (const config of await getSkillSourceConfigs()) {
		if (await skillDirExists(config.dirPath, name)) {
			const result = { storeRoot: config.dirPath, source: config.source };
			skillSourceMap.set(name, result);
			return result;
		}
	}

	return null;
}

/** List all skills as SkillDefinition objects from all sources. */
export async function listAllSkills(): Promise<SkillDefinition[]> {
	const skills: SkillDefinition[] = [];
	const sourceCounts: Record<string, number> = {};

	skillSourceMap.clear();

	for (const config of await getSkillSourceConfigs()) {
		const entries = await scanSkillFiles(config.dirPath);
		sourceCounts[config.source] = 0;

		for (const name of entries) {
			const content = await readSkillContent(config.dirPath, name);
			if (content !== null) {
				const skill = parseSkillMarkdown(name, content, config.source);
				skillSourceMap.set(name, { storeRoot: config.dirPath, source: config.source });
				skills.push(skill);
				sourceCounts[config.source]++;
			}
		}
	}

	const breakdown = Object.entries(sourceCounts)
		.map(([src, count]) => `${src}: ${count}`)
		.join(', ');
	log.debug(`loaded ${skills.length} skills (${breakdown})`);

	return skills;
}

/** Read a single skill by name. Returns null if not found. */
export async function readSkill(name: string): Promise<SkillDefinition | null> {
	const found = await findSkillSource(name);
	if (!found) return null;
	const content = await readSkillContent(found.storeRoot, name);
	if (content === null) return null;
	return parseSkillMarkdown(name, content, found.source);
}

/** Create a new skill. Always creates in local store. Throws if already exists. */
export async function createSkill(name: string, content: string): Promise<SkillDefinition> {
	const localRoot = loadConfig().resolvedSkillsFolder;
	if (await skillDirExists(localRoot, name)) {
		throw new Error(`Skill "${name}" already exists. Use updateSkill to modify it.`);
	}

	await writeSkillContent(localRoot, name, content);
	skillSourceMap.set(name, { storeRoot: localRoot, source: 'local' });
	return parseSkillMarkdown(name, content, 'local');
}

/** Update an existing skill. Throws if the skill doesn't exist. */
export async function updateSkill(name: string, content: string): Promise<SkillDefinition> {
	const found = await findSkillSource(name);
	if (!found) {
		throw new Error(`Skill "${name}" does not exist. Use createSkill to add it.`);
	}

	await writeSkillContent(found.storeRoot, name, content);
	return parseSkillMarkdown(name, content, found.source);
}

/** Delete a skill. Returns true if deleted, false if not found. */
export async function deleteSkill(name: string): Promise<boolean> {
	const found = await findSkillSource(name);
	if (!found) return false;

	const deleted = await deleteSkillDir(found.storeRoot, name);
	if (deleted) {
		skillSourceMap.delete(name);
	}
	return deleted;
}

// ─── Built-in Skills Seeding ──────────────────────────────────────────────────

const BUILT_IN_SKILLS: { name: string; content: string }[] = [
	{
		name: 'qa-system-guide',
		content: qaSystemGuideContent
	}
];

/**
 * Seed all built-in skills into the skill store.
 * Idempotent: skips skills that already exist.
 * Called at database initialization time.
 */
export async function seedBuiltInSkills(): Promise<void> {
	const localRoot = loadConfig().resolvedSkillsFolder;

	for (const { name, content } of BUILT_IN_SKILLS) {
		try {
			if (await skillDirExists(localRoot, name)) {
				continue;
			}

			await createSkill(name, content);
			log.debug(`seeded built-in skill: ${name}`);
		} catch (err) {
			if ((err as Error).message.includes('already exists')) {
				continue;
			}
			log.warn(`failed to seed skill "${name}":`, err);
		}
	}
}
