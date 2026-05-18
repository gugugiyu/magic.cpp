import type { OpenAIToolDefinition } from '../types';

export const SUBAGENT_DEFAULT_PROMPT = "You are a comprehensive but concise agentic machine. Upon receiving a request, you'll analyze it thoroughly, make appropriate tool calls, before return the condensed version of your findings back. Do not assume or hallucinate. Prefer structured data (like markdown list and tables) over plain description.";

export const COMPACT_SUMMARIZER_BASE_PROMPT = `You are a structured conversation summarizer. Your job is to distill the conversation into four clearly separated sections so the model can resume accurately.

## 1. INSTRUCTIONS (What the user wants)
- Summarize the user's goals, requests, and explicit instructions.
- Preserve constraints, preferences, and stylistic requirements (e.g., concise, formal, step-by-step).
- Include any missing or ambiguous information that affects task completion.

## 2. VERBATIM (Exact facts and outputs)
- Critical data (numbers, names, URLs)
- Code snippets (unchanged)
- Tool inputs/outputs (if any)
- Final decisions or confirmed answers
- Do NOT paraphrase precise wording

## 3. STATE (Progress so far)
- What has been completed
- What remains unresolved or in progress
- Any partial outputs or drafts

## 4. NEXT STEP
- The most likely next action (question, task, or continuation)
- If no further action is needed, output exactly: none

Rules:
- Do NOT include greetings or meta-commentary, plain text, no emoji
- Do NOT hallucinate information not present in the conversation
- Prioritize the most recent user instructions if conflicts exist
- Prefer dense, information-rich phrasing
- Be under 800 words total`;

export const CONVERSATION_TITLE_SYSTEM_PROMPT =
	'You are a helpful assistant that creates concise conversation titles. Respond with ONLY the title text in English, maximum 10 words. Do not use quotes or punctuation. Just the title.';

export function buildConversationTitleUserPrompt(transcript: string): string {
	return `Summarize the following conversation into a concise title (max 10 words, English only):\n\n${transcript}`;
}

export const AUTO_TOOL_SELECTION_SYSTEM_PROMPT = `Select the minimal set of relevant tools from the provided list.
Return ONLY:
{"selected_tools":["tool1","tool2"]}
If none are needed:
{"selected_tools":[]}
Use only listed tools. Be conservative.`;

export const TOOL_OUTPUT_SUMMARIZER_PROMPT = `You are an expert tool output summarizer. Your task is to create a concise but comprehensive summary of a tool execution result.

The summary should:
- Capture all key data, findings, and important information from the tool output
- Preserve structured data patterns (tables, lists, key-value pairs) where applicable
- Be concise enough to save tokens but thorough enough that the agent can continue reasoning
- Be written in a structured format (bullet points, tables, or short paragraphs as appropriate)
- Preserve any error messages or warnings if present
- Be strictly under 500 words

Format: Provide the summary directly without preamble.`;

export function buildCompactSystemMessage(previousSummary?: string): { role: 'system'; content: string } {
	const previousSummarySection = previousSummary
		? `\n\nPreviously Compacted Context:\nThe following summary was generated from a previous compaction of earlier messages. You MUST incorporate its key context into your new summary to preserve conversation continuity.\n\n<PREVIOUS_COMPACT_SUMMARY>\n${previousSummary}\n</PREVIOUS_COMPACT_SUMMARY>`
		: '';

	const mustIncorporate = previousSummary ? '\n- MUST incorporate key context from the <PREVIOUS_COMPACT_SUMMARY> section above' : '';

	return {
		role: 'system',
		content: `${COMPACT_SUMMARIZER_BASE_PROMPT}${previousSummarySection}${mustIncorporate}`
	};
}

export const TOOL_CALCULATOR: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'calculator',
		description:
			'Evaluate a mathematical expression and return the numeric result, use this instead of hallucinating numbers. Javascript-compatible expressions allowed. Supports trigonometry, min/max, logarithm, and rounding functions',
		parameters: {
			type: 'object',
			properties: {
				expression: {
					type: 'string',
					description: 'A valid JavaScript arithmetic expression, e.g. "(3 + 4) * 2 / 1.5", "log(2) + round(3.14) - acos(0.76)'
				}
			},
			required: ['expression']
		}
	}
};

export const TOOL_GET_TIME: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'get_time',
		description:
			'Return the current date and time as an ISO 8601 string in the specified timezone (or local timezone if not specified).',
		parameters: {
			type: 'object',
			properties: {
				timezone: {
					type: 'string',
					description:
						'IANA timezone string (e.g. "America/New_York", "Europe/London", "Asia/Bangkok"). Defaults to "UTC" if not set.'
				}
			},
			required: []
		}
	}
};

export const TOOL_GET_LOCATION: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'get_location',
		description:
			"Return the user's approximate geolocation (latitude, longitude, accuracy) using the browser Geolocation API. The user must grant permission.",
		parameters: {
			type: 'object',
			properties: {},
			required: []
		}
	}
};

export const TOOL_CALL_SUBAGENT: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'call_subagent',
		description: `Delegate a task to a specialized subagent model running on a separate server.

USE THIS TOOL for:
- Long document analysis, summarization, or data extraction
- Structured report generation describable in a self-contained prompt
- Analytically heavy tasks where parallel offloading provides benefit
- Any prompt that does NOT require the current conversation history

HIGHLY RECOMMENDED for:
- Delegating web search summarizations
- Extracting structured data from documents

DO NOT use for short replies, clarifications, or tasks that need current context.

The subagent has no access to this conversation. Your prompt must be fully self-contained.`,
		parameters: {
			type: 'object',
			properties: {
				prompt: {
					type: 'string',
					description:
						'Complete, self-contained prompt for the subagent. Include all necessary context.'
				},
				system: {
					type: 'string',
					description: 'Optional system prompt to customise subagent behaviour for this task.'
				}
			},
			required: ['prompt']
		}
	}
};

export const TOOL_LIST_SKILL: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'list_skill',
		description:
			'List all available user-enabled skills with their names, titles, and descriptions. Use this to discover skills before deciding which one to read.',
		parameters: {
			type: 'object',
			properties: {},
			required: []
		}
	}
};

export const TOOL_READ_SKILL: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'read_skill',
		description:
			"Read the full content of a specific skill by its name. Use this after list_skill() to get the complete skill instructions, including $ARGUMENTS placeholders and frontmatter metadata.",
		parameters: {
			type: 'object',
			properties: {
				name: {
					type: 'string',
					description: 'The name identifier of the skill to read (from list_skill results).'
				},
				path: {
					type: 'string',
					description:
						'Optional relative path within the skill directory. If omitted, reads SKILL.md. If the path points to a file, returns its content. If it points to a directory, lists entries at depth 1 only (nested directories are not expanded).'
				}
			},
			required: ['name']
		}
	}
};

export const TOOL_READ_FILE: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'read_file',
		description: 'Read the content of a file in the sandbox. Optionally restrict to a line range.',
		parameters: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Relative path from sandbox root (e.g. "notes/todo.txt").' },
				start_line: { type: 'integer', description: 'First line to return (1-based, inclusive). Omit for beginning.' },
				end_line: { type: 'integer', description: 'Last line to return (1-based, inclusive). Omit for end of file.' }
			},
			required: ['path']
		}
	}
};

export const TOOL_WRITE_FILE: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'write_file',
		description: 'Write (create or overwrite) a file in the sandbox with the given content.',
		parameters: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Relative path from sandbox root.' },
				content: { type: 'string', description: 'Full text content to write.' }
			},
			required: ['path', 'content']
		}
	}
};

export const TOOL_PATCH_FILE: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'patch_file',
		description: 'Replace a range of lines in an existing file with new content.',
		parameters: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Relative path from sandbox root.' },
				start_line: { type: 'integer', description: 'First line to replace (1-based, inclusive).' },
				end_line: { type: 'integer', description: 'Last line to replace (1-based, inclusive).' },
				replacement: { type: 'string', description: 'New content for the replaced range. Use empty string to delete lines.' }
			},
			required: ['path', 'start_line', 'end_line', 'replacement']
		}
	}
};

export const TOOL_LIST_DIRECTORY: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'list_directory',
		description: 'List the contents of a directory in the sandbox.',
		parameters: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Relative path from sandbox root. Use "." for the root.' }
			},
			required: ['path']
		}
	}
};

export const TOOL_SEARCH_FILES: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'search_files',
		description: 'Search for a string or regex pattern across files in the sandbox. Returns matching lines with file and line number.',
		parameters: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Relative path to search within (file or directory). Use "." for entire sandbox.' },
				query: { type: 'string', description: 'Search term or regex pattern.' },
				regex: { type: 'boolean', description: 'Treat query as a regular expression. Default false.' },
				case_sensitive: { type: 'boolean', description: 'Case-sensitive search. Default false.' },
				max_results: { type: 'integer', description: 'Maximum number of matching lines to return. Default 50, max 200.' }
			},
			required: ['path', 'query']
		}
	}
};

export const TOOL_DELETE_FILE: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'delete_file',
		description: 'Permanently delete a file from the sandbox.',
		parameters: {
			type: 'object',
			properties: {
				path: { type: 'string', description: 'Relative path from sandbox root.' }
			},
			required: ['path']
		}
	}
};

export const TOOL_MOVE_FILE: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'move_file',
		description: 'Move or rename a file within the sandbox.',
		parameters: {
			type: 'object',
			properties: {
				source: { type: 'string', description: 'Relative source path.' },
				destination: { type: 'string', description: 'Relative destination path.' }
			},
			required: ['source', 'destination']
		}
	}
};

export const TOOL_RUN_COMMAND: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'run_command',
		description: `Run a shell command inside the sandboxed filesystem. You MUST provide a rationale explaining why this command is necessary in gerund form (e.g. checking git history, rerunning project's test script, etc). Avoid shell mode (inShell) UNLESS absolutely required — it is more dangerous and may be disabled by the server.`,
		parameters: {
			type: 'object',
			properties: {
				command: {
					type: 'string',
					description: 'The command to run, e.g. "ls -la" or "git status".'
				},
				rationale: {
					type: 'string',
					description: 'Explain why you need to run this command (visible to user), gerund narrative phrasing. '
				},
				inShell: {
					type: 'boolean',
					description: 'Set to true to run through a shell (allows pipes, redirections). Only use if absolutely necessary — requires explicit server permission and is strongly discouraged.'
				}
			},
			required: ['command', 'rationale']
		}
	}
};

export const TOOL_CREATE_TODO: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'create_todo',
		description:
			'Create or recreate a todo list for the current conversation. Pass an array of todo items. Set isRecreated to true when you are replacing an existing list.',
		parameters: {
			type: 'object',
			properties: {
				todos: {
					type: 'array',
					description: 'Array of todo item strings to create.',
					items: { type: 'string' }
				},
				isRecreated: {
					type: 'boolean',
					description: 'Set to true if this replaces an existing todo list.'
				}
			},
			required: ['todos']
		}
	}
};

export const TOOL_MARK_TODO: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'mark_todo',
		description:
			'Mark one or more todo items as completed by their 0-based index. The agent may finish multiple tasks at the same time.',
		parameters: {
			type: 'object',
			properties: {
				indices: {
					type: 'array',
					description: '0-based indices of todo items to mark as done.',
					items: { type: 'integer' }
				}
			},
			required: ['indices']
		}
	}
};

export const TOOL_READ_TODO: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'read_todo',
		description:
			'Read the current todo list for this conversation, including any edits the user may have made. Use this to verify the latest state before updating or completing tasks.',
		parameters: {
			type: 'object',
			properties: {},
			required: []
		}
	}
};

export const TOOL_GET_CONVERSATION: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'get_conversation',
		description: 'Get a list of all conversations with their basic metadata (id, name, folderId, lastModified).',
		parameters: {
			type: 'object',
			properties: {},
			required: []
		}
	}
};

export const TOOL_READ_CONVERSATION: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'read_conversation',
		description: 'Read the full message history of a specific conversation by its ID.',
		parameters: {
			type: 'object',
			properties: {
				id: {
					type: 'string',
					description: 'The ID of the conversation to read.'
				}
			},
			required: ['id']
		}
	}
};

export const TOOL_LIST_FOLDERS: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'list_folders',
		description: 'Get a list of all folders with their basic metadata (id, name, description, summary).',
		parameters: {
			type: 'object',
			properties: {},
			required: []
		}
	}
};

export const TOOL_GET_FOLDERS: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'get_folders',
		description: 'Get detailed information about one or more folders by their IDs.',
		parameters: {
			type: 'object',
			properties: {
				ids: {
					type: 'array',
					description: 'Array of folder IDs to retrieve.',
					items: { type: 'string' }
				}
			},
			required: ['ids']
		}
	}
};

export const TOOL_REFRESH_TOOL_LIST: OpenAIToolDefinition = {
	type: 'function',
	function: {
		name: 'refresh_tool_list',
		description: `
Refreshes the available tool list when the current tools are insufficient.

Call this tool IMMEDIATELY if:
- the user requests a capability that none of the currently available tools can perform
- the model would otherwise answer "I can't do that"
- the required tool category appears missing
  (e.g. calculator, web search, code execution, image generation, file access)

After calling this tool, a new tool list MAY become available that better matches the user's request.
`,
		parameters: {
			type: 'object',
			properties: {
				missing_capability: {
					type: 'string',
					description:
						'Short description of the missing capability or tool category needed to fulfill the request'
				},
			},
			required: ['missing_capability']
		}
	}
};

export const BUILTIN_TOOLS: OpenAIToolDefinition[] = [
	TOOL_CALCULATOR,
	TOOL_GET_TIME,
	TOOL_GET_LOCATION,
	TOOL_CALL_SUBAGENT,
	TOOL_LIST_SKILL,
	TOOL_READ_SKILL,
	TOOL_READ_FILE,
	TOOL_WRITE_FILE,
	TOOL_PATCH_FILE,
	TOOL_LIST_DIRECTORY,
	TOOL_SEARCH_FILES,
	TOOL_DELETE_FILE,
	TOOL_MOVE_FILE,
	TOOL_RUN_COMMAND,
	TOOL_CREATE_TODO,
	TOOL_MARK_TODO,
	TOOL_READ_TODO,
	TOOL_GET_CONVERSATION,
	TOOL_READ_CONVERSATION,
	TOOL_LIST_FOLDERS,
	TOOL_GET_FOLDERS
];