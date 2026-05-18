import { readFileContentWithMeta, listDirectoryContent } from '$lib/services/filesystem.service.js';
import type { FileReadResult } from '$lib/services/filesystem.service.js';

const PATH_TOKEN_REGEX = /@file\("([^"]*)"\)/g;

function getFileExtension(path: string): string {
	const dot = path.lastIndexOf('.');
	if (dot === -1) return '';
	return path.slice(dot + 1);
}

export function formatFileForModel(
	content: string,
	meta: Pick<FileReadResult, 'filePath' | 'fileSize' | 'startLine' | 'endLine' | 'truncated'>,
	index?: number
): string {
	const ext = getFileExtension(meta.filePath);
	const lines = content.split('\n');
	const numberedLines = lines.map((line, i) => `${meta.startLine + i} | ${line}`).join('\n');

	let result = '';
	result += index !== undefined ? `[FILE ${index}]\n` : `[FILE]\n`;
	result += `path: ${meta.filePath}\n`;
	result += `size: ${meta.fileSize} bytes\n`;
	result += `lines: ${meta.startLine}-${meta.endLine}\n`;
	result += `truncated: ${meta.truncated}\n\n`;
	result += '```' + ext + '\n';
	result += numberedLines;
	if (numberedLines.length > 0 && !numberedLines.endsWith('\n')) {
		result += '\n';
	}
	result += '```';

	return result;
}

export function extractPathTokens(text: string): string[] {
	const tokens = new Set<string>();
	let match: RegExpExecArray | null;

	PATH_TOKEN_REGEX.lastIndex = 0;

	while ((match = PATH_TOKEN_REGEX.exec(text)) !== null) {
		tokens.add(match[1]);
	}

	return Array.from(tokens);
}

export async function expandPathTokensInMessage(
	content: string,
	cache: Map<string, FileReadResult>
): Promise<string> {
	const tokens = extractPathTokens(content);
	if (tokens.length === 0) return content;

	for (const token of tokens) {
		if (cache.has(token)) continue;
		try {
			cache.set(token, await readFileContentWithMeta(token));
		} catch (_err) {
			try {
				const dirContent = await listDirectoryContent(token);
				const lines = dirContent.split('\n');
				cache.set(token, {
					content: dirContent,
					filePath: token,
					fileSize: 0,
					startLine: 1,
					endLine: lines.length,
					totalLines: lines.length,
					truncated: false
				});
			} catch (_dirErr) {
				cache.set(token, {
					content: `[Error reading file or directory: ${token}]`,
					filePath: token,
					fileSize: 0,
					startLine: 1,
					endLine: 1,
					totalLines: 1,
					truncated: false
				});
			}
		}
	}

	const uniqueTokens = [...new Set(tokens)];
	const formattedBlocks = new Map<string, string>();
	uniqueTokens.forEach((token, idx) => {
		const meta = cache.get(token)!;
		formattedBlocks.set(token, formatFileForModel(meta.content, meta, idx + 1));
	});

	let expanded = content;
	for (const [token, formatted] of formattedBlocks) {
		const tokenRegex = new RegExp(
			`@file\\("${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\)`,
			'g'
		);
		expanded = expanded.replace(tokenRegex, formatted);
	}

	return expanded;
}

export async function expandPathTokensInMessages(
	messages: Array<{ role: string; content: string }>,
	cache: Map<string, FileReadResult>
): Promise<Array<{ role: string; content: string }>> {
	const expanded: Array<{ role: string; content: string }> = [];

	for (const msg of messages) {
		if (msg.role === 'user' && msg.content) {
			const expandedContent = await expandPathTokensInMessage(msg.content, cache);
			expanded.push({ ...msg, content: expandedContent });
		} else {
			expanded.push(msg);
		}
	}

	return expanded;
}
