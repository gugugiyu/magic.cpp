import { AgenticToolRegistry } from './agentic-tool-registry.service';
import { AgenticLoopHarness } from './agentic-loop-harness.service';
import {
	BUILTIN_TOOL_EXECUTION_TARGET,
	MATH_ALLOWED_IDENTIFIERS,
	MATH_SCOPE
} from '$lib/enums/builtin-tools';
import { serverEndpointStore } from '$lib/services/server-endpoint.service';
import { modelsStore } from '$lib/stores/models.svelte';
import { runCommandSessionStore } from '$lib/stores/run-command-session.svelte';
import { subagentConfigStore, subagentSessionStore } from '$lib/stores/subagent';
import { modelCapabilityStore } from '$lib/stores/model-capabilities.svelte';
import { skillsStore } from '$lib/stores/skills.svelte';
import { todoStore } from '$lib/stores/todos.svelte';
import { DatabaseService } from '$lib/services/database.service';
import { createLinkedController } from '$lib/utils';
import {
	SUBAGENT_DEFAULT_PROMPT,
	AUTO_TOOL_SELECTION_SYSTEM_PROMPT
} from '@shared/constants/prompts-and-tools';
import { AttachmentType, MessageRole, MessageType } from '$lib/enums';
import type { OpenAIToolDefinition } from '$lib/types';
import type { DatabaseMessageExtra } from '$lib/types/database';
import type { ApiChatMessageData } from '$lib/types/api';
import { normalizeCalculatorExpression } from '$lib/utils/formatters';
import { stripMarkdownFences, repairJsonObject } from '$lib/utils/json-repair';
import { formatFileForModel } from '$lib/utils/path-tokens-expansion.js';

interface ToolSelectionResponse {
	selected_tools: string[];
}

export class AgenticBuiltinToolExecutor {
	/**
	 * Ask the model to select tools based on the user's first message.
	 * Uses a single non-streaming chat completion with structured JSON output.
	 */
	static async autoSelectTools(
		userMessage: string,
		allTools: OpenAIToolDefinition[],
		signal?: AbortSignal
	): Promise<string[] | null> {
		try {
			const baseUrl = serverEndpointStore.isDefault() ? '' : serverEndpointStore.getBaseUrl();
			const url = baseUrl ? `${baseUrl}/v1/chat/completions` : '/v1/chat/completions';

			const modelName = modelsStore.selectedModelName || modelsStore.models[0]?.model || '';

			const requestBody: Record<string, unknown> = {
				model: modelName,
				messages: [
					{ role: 'system', content: AUTO_TOOL_SELECTION_SYSTEM_PROMPT },
					{
						role: 'user',
						content: `Available tools:\n${JSON.stringify(
							allTools.map((t) => ({ name: t.function.name, description: t.function.description })),
							null,
							2
						)}\n\nUser request: ${userMessage}`
					}
				],
				stream: false,
				response_format: { type: 'json_object' }
			};

			const response = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(requestBody),
				signal
			});

			if (!response.ok) {
				return null;
			}

			const data = await response.json();
			const content = data.choices?.[0]?.message?.content;

			if (!content) {
				return null;
			}

			const cleaned = repairJsonObject(stripMarkdownFences(content));
			const parsed = JSON.parse(cleaned) as ToolSelectionResponse;

			if (!Array.isArray(parsed.selected_tools)) {
				return null;
			}

			const availableNames = new Set(allTools.map((t) => t.function.name));
			const validTools = parsed.selected_tools.filter((name) => availableNames.has(name));

			return validTools;
		} catch {
			return null;
		}
	}
	/**
	 * Re-run auto tool selection with the given context and candidate tools.
	 * Used by the refresh_tool_list built-in tool during an active agentic flow.
	 */
	static async executeRefreshToolList(
		contextMessages: string,
		allTools: OpenAIToolDefinition[],
		signal?: AbortSignal
	): Promise<string[] | null> {
		return this.autoSelectTools(contextMessages, allTools, signal);
	}

	static async executeBuiltinTool(
		name: string,
		args: string,
		conversationId: string,
		messageId: string,
		allTools?: OpenAIToolDefinition[],
		signal?: AbortSignal,
		toolCallId?: string
	): Promise<{ content: string; extras?: DatabaseMessageExtra[] }> {
		let parsed: Record<string, unknown> = {};
		try {
			parsed = JSON.parse(args || '{}');
		} catch {
			/* use empty object if args are malformed */
		}

		if (BUILTIN_TOOL_EXECUTION_TARGET[name] === 'backend') {
			if (name === 'run_command') {
				const command = String(parsed.command ?? '');
				if (!command) return { content: 'Error: command is required' };
				if (!runCommandSessionStore.isApproved(command)) {
					const approved = await runCommandSessionStore.requestApproval(
						toolCallId || '',
						command,
						signal
					);
					if (!approved) {
						const baseCommand = command.trim().split(/\s+/)[0];
						return {
							content: `Error: command '${baseCommand}' is not approved for this session`
						};
					}
				}
			}

			if (name === 'get_time') {
				const endpoint = serverEndpointStore.getBaseUrl();
				try {
					const resp = await fetch(`${endpoint}/api/tools/execute`, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ name, args: parsed }),
						signal
					});
					if (!resp.ok) {
						const text = await resp.text().catch(() => 'Unknown error');
						return { content: `Error: HTTP ${resp.status} — ${text}` };
					}
					const data = (await resp.json()) as {
						result?: string;
						error?: string;
					};
					if (data.error) return { content: `Error: ${data.error}` };
					return { content: String(data.result ?? '') };
				} catch (err) {
					return { content: `Error: ${err instanceof Error ? err.message : String(err)}` };
				}
			}

			if (name === 'read_file') {
				const endpoint = serverEndpointStore.getBaseUrl();
				try {
					const resp = await fetch(`${endpoint}/api/tools/execute`, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ name, args: parsed }),
						signal
					});
					if (!resp.ok) {
						const text = await resp.text().catch(() => 'Unknown error');
						return { content: `Error: HTTP ${resp.status} — ${text}` };
					}
					const data = (await resp.json()) as Record<string, unknown>;
					if (data.error) return { content: `Error: ${data.error}` };
					const content = String(data.result ?? '');
					if (content.startsWith('Error:')) return { content };
					const formatted = formatFileForModel(content, {
						filePath: String(data.filePath ?? parsed.path ?? ''),
						fileSize: Number(data.fileSize ?? 0),
						startLine: Number(data.startLine ?? 1),
						endLine: Number(data.endLine ?? 1),
						truncated: data.truncated === true || data.truncated === 'true'
					});
					return { content: formatted };
				} catch (err) {
					return { content: `Error: ${err instanceof Error ? err.message : String(err)}` };
				}
			}

			const endpoint = serverEndpointStore.getBaseUrl();
			try {
				const resp = await fetch(`${endpoint}/api/tools/execute`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ name, args: parsed }),
					signal
				});
				if (!resp.ok) {
					const text = await resp.text().catch(() => 'Unknown error');
					return { content: `Error: HTTP ${resp.status} — ${text}` };
				}
				const data = (await resp.json()) as {
					result?: string;
					error?: string;
					truncated?: boolean;
					originalLength?: number;
				};
				if (data.error) return { content: `Error: ${data.error}` };
				const extras: DatabaseMessageExtra[] = [];
				if (data.truncated && typeof data.originalLength === 'number') {
					extras.push({
						type: AttachmentType.TRUNCATED,
						name: 'truncated',
						originalLength: data.originalLength
					});
				}
				return {
					content: String(data.result ?? ''),
					extras: extras.length > 0 ? extras : undefined
				};
			} catch (err) {
				return { content: `Error: ${err instanceof Error ? err.message : String(err)}` };
			}
		}

		switch (name) {
			case 'calculator':
				return { content: this.executeCalculator(parsed) };
			case 'get_location':
				return { content: await this.executeGetLocation() };
			case 'call_subagent':
				return {
					content: await this.executeCallSubagent(
						parsed,
						conversationId,
						messageId,
						allTools,
						signal,
						toolCallId
					)
				};
			case 'list_skill':
				return { content: await this.executeListSkill() };
			case 'create_todo': {
				const texts = Array.isArray(parsed.todos)
					? parsed.todos.filter((t: unknown) => typeof t === 'string')
					: [];
				const isRecreated = Boolean(parsed.isRecreated);
				const items = await todoStore.createTodos(conversationId, texts, isRecreated);
				return { content: todoStore.formatMarkdownList(items) };
			}
			case 'mark_todo': {
				const indices = Array.isArray(parsed.indices)
					? parsed.indices.filter((i: unknown) => typeof i === 'number' && Number.isInteger(i))
					: [];
				await todoStore.markTodos(conversationId, indices);
				return { content: 'Confirmed' };
			}
			case 'read_todo': {
				const current = await todoStore
					.loadTodos(conversationId)
					.then(() => todoStore.getTodos(conversationId));
				return { content: todoStore.formatMarkdownList(current) };
			}
			default:
				return { content: `Error: unknown built-in tool "${name}"` };
		}
	}

	static validateCalculatorExpression(expression: string): void {
		if (!/^[0-9a-z_+\-*/%().,\s*]*$/i.test(expression)) {
			throw new Error('expression contains invalid characters');
		}

		const identifiers = expression.match(/[a-z_][a-z0-9_]*/gi) ?? [];

		for (const id of identifiers) {
			if (!MATH_ALLOWED_IDENTIFIERS.has(id)) {
				throw new Error(`unknown identifier: ${id}`);
			}
		}
	}

	private static executeCalculator(parsed: Record<string, unknown>): string {
		const raw = String(parsed.expression ?? '').trim();
		if (!raw) return 'Error: missing expression';

		try {
			// Normalize common LLM hallucinations
			const expression = normalizeCalculatorExpression(raw);

			// Reject dangerous or unsupported syntax
			this.validateCalculatorExpression(expression);

			const argNames = Object.keys(MATH_SCOPE);
			const argValues = Object.values(MATH_SCOPE);

			const result = new Function(...argNames, `"use strict"; return (${expression})`)(
				...argValues
			);

			if (typeof result !== 'number' || !Number.isFinite(result)) {
				return 'Error: expression did not produce a finite number';
			}

			return String(result);
		} catch (err) {
			return `Error: ${err instanceof Error ? err.message : String(err)}`;
		}
	}

	private static executeGetLocation(): Promise<string> {
		if (!navigator.geolocation) {
			return Promise.resolve('Error: Geolocation is not supported by this browser');
		}
		return new Promise<string>((resolve) => {
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					resolve(
						JSON.stringify({
							latitude: pos.coords.latitude,
							longitude: pos.coords.longitude,
							accuracy_meters: pos.coords.accuracy
						})
					);
				},
				(err) => {
					resolve(`Error: ${err.message}`);
				},
				{ timeout: 10_000 }
			);
		});
	}

	private static async executeCallSubagent(
		parsed: Record<string, unknown>,
		conversationId: string,
		messageId: string,
		allTools?: OpenAIToolDefinition[],
		signal?: AbortSignal,
		toolCallId?: string
	): Promise<string> {
		if (!subagentConfigStore.isConfigured) {
			return JSON.stringify({
				error:
					'Subagent not configured. Please set endpoint, model, and enable the subagent in Settings.'
			});
		}

		const subagentModelId = subagentConfigStore.getModel();
		if (!modelCapabilityStore.isToolCallingEnabled(subagentModelId)) {
			return JSON.stringify({
				error:
					`Subagent model "${subagentModelId}" has tool-calling disabled. ` +
					'A subagent needs tool-calling capabilities to assist the main model. ' +
					'Please select another model that supports function calling in Settings → Connection → Subagent.'
			});
		}

		const { prompt, system } = parsed as { prompt: string; system?: string };
		if (!prompt) {
			return JSON.stringify({ error: 'call_subagent requires a prompt argument' });
		}

		const sessionId = toolCallId || `subagent_${Date.now()}_${Math.random().toString(36).slice(2)}`;
		const registry = AgenticToolRegistry.fromToolDefinitions(allTools ?? []);
		const subagentTools = registry.getSubagentTools(allTools ?? []);

		const linkedController = createLinkedController(signal);
		const subagentSignal = linkedController.signal;

		const endpoint = subagentConfigStore.getEndpoint();
		const apiKey = subagentConfigStore.getApiKey();

		subagentSessionStore.startSession({
			sessionId,
			conversationId,
			modelName: subagentModelId
		});

		const loopMessages: ApiChatMessageData[] = [];
		const systemContent = system || SUBAGENT_DEFAULT_PROMPT;
		loopMessages.push({ role: MessageRole.SYSTEM, content: systemContent });
		loopMessages.push({ role: MessageRole.USER, content: prompt });

		const SUBAGENT_MAX_TURNS = 10;
		let lastMessageId: string | null = null;

		try {
			// Persist system message to DB
			const systemMsg = await DatabaseService.createMessageBranch(
				{
					convId: conversationId,
					type: MessageType.TEXT,
					role: MessageRole.SYSTEM,
					content: systemContent,
					timestamp: Date.now(),
					subagentSessionId: sessionId
				} as Omit<DatabaseMessage, 'id'>,
				null
			);
			lastMessageId = systemMsg.id;

			for (let turn = 0; turn < SUBAGENT_MAX_TURNS; turn++) {
				if (subagentSignal?.aborted) {
					throw new DOMException('Aborted', 'AbortError');
				}

				subagentSessionStore.setTurn(sessionId, turn + 1);

				const turnResult = await AgenticLoopHarness.runSingleTurn(
					loopMessages,
					{
						model: subagentModelId,
						endpoint,
						apiKey,
						tools: subagentTools.length > 0 ? subagentTools : undefined,
						signal: subagentSignal
					},
					{
						onChunk: (chunk) => {
							subagentSessionStore.appendContent(sessionId, chunk);
						},
						onReasoningChunk: (chunk) => {
							subagentSessionStore.appendReasoning(sessionId, chunk);
						},
						onToolCallChunk: () => {
							// Tool calls are handled after the turn completes
						},
						onModel: (model) => {
							subagentSessionStore.setModel(sessionId, model);
						},
						onTimings: (timings) => {
							if (timings) {
								subagentSessionStore.addUsage(
									sessionId,
									timings.prompt_n || 0,
									timings.predicted_n || 0,
									(timings.prompt_n || 0) + (timings.predicted_n || 0)
								);
							}
						}
					}
				);

				if (subagentSignal?.aborted) {
					throw new DOMException('Aborted', 'AbortError');
				}

				// Persist assistant message to DB
				const assistantMsg = await DatabaseService.createMessageBranch(
					{
						convId: conversationId,
						type: MessageType.TEXT,
						role: MessageRole.ASSISTANT,
						content: turnResult.content,
						reasoningContent: turnResult.reasoningContent,
						toolCalls: turnResult.toolCalls ? JSON.stringify(turnResult.toolCalls) : '',
						model: subagentModelId,
						timestamp: Date.now(),
						subagentSessionId: sessionId
					} as Omit<DatabaseMessage, 'id'>,
					lastMessageId
				);
				lastMessageId = assistantMsg.id;

				// Add assistant to loop history
				loopMessages.push({
					role: MessageRole.ASSISTANT,
					content: turnResult.content,
					reasoning_content: turnResult.reasoningContent,
					tool_calls: turnResult.toolCalls
				});

				// No tool calls = final turn
				if (!turnResult.toolCalls || turnResult.toolCalls.length === 0) {
					subagentSessionStore.completeSession(sessionId);
					return JSON.stringify({ result: turnResult.content });
				}

				// Execute tools via shared harness
				const executeBuiltinToolForSubagent: import('./agentic-loop-harness.service').ExecuteBuiltinToolFn =
					(name, args, convId, msgId, tcId) =>
						AgenticBuiltinToolExecutor.executeBuiltinTool(
							name,
							args,
							convId,
							msgId,
							allTools,
							subagentSignal,
							tcId
						);

				const toolOutcomes = await AgenticLoopHarness.executeTools(turnResult.toolCalls, {
					registry,
					conversationId,
					messageId: assistantMsg.id,
					allTools,
					signal: subagentSignal,
					effectiveModel: subagentModelId,
					mcpSummarizeOutputs: false,
					mcpSummarizeLineThreshold: 400,
					mcpSummarizeHardCap: 800,
					mcpSummarizeAllTools: false,
					executeBuiltinTool: executeBuiltinToolForSubagent
				});

				if (subagentSignal?.aborted) {
					throw new DOMException('Aborted', 'AbortError');
				}

				// Persist tool results and add to history
				for (const outcome of toolOutcomes) {
					subagentSessionStore.addStep(
						sessionId,
						outcome.toolCall.function?.name || 'tool',
						'done'
					);
					subagentSessionStore.incrementToolCallsCount(sessionId);

					const toolMsg = await DatabaseService.createMessageBranch(
						{
							convId: conversationId,
							type: MessageType.TEXT,
							role: MessageRole.TOOL,
							content: outcome.result,
							toolCallId: outcome.toolCall.id,
							extra: outcome.extras,
							timestamp: Date.now(),
							subagentSessionId: sessionId
						} as Omit<DatabaseMessage, 'id'>,
						lastMessageId
					);
					lastMessageId = toolMsg.id;

					loopMessages.push({
						role: MessageRole.TOOL,
						tool_call_id: outcome.toolCall.id,
						content: outcome.contentParts ?? outcome.result
					});
				}
			}

			subagentSessionStore.completeSession(sessionId);
			return JSON.stringify({
				error: 'Subagent reached maximum turn limit without producing a final answer'
			});
		} catch (error) {
			if (error instanceof DOMException && error.name === 'AbortError') {
				subagentSessionStore.setError(sessionId, 'Aborted');
				throw error;
			}
			const message = error instanceof Error ? error.message : String(error);
			subagentSessionStore.setError(sessionId, message);
			return JSON.stringify({ error: `Subagent request failed: ${message}` });
		}
	}

	private static async executeListSkill(): Promise<string> {
		await skillsStore.loadSkillsIfStale(30_000);
		const entries = skillsStore.getListSkillEntries();
		if (entries.length === 0) {
			return JSON.stringify({
				skills: [],
				message: 'No skills are currently enabled.'
			});
		}
		return JSON.stringify({ skills: entries });
	}
}
