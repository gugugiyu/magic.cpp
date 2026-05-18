<script lang="ts">
	import { Square } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import {
		ChatFormActionAttachmentsDropdown,
		ChatFormActionAttachmentsSheet,
		ChatFormActionBuiltinTools,
		ChatFormActionRecord,
		ChatFormActionSubmit,
		McpServersSelector,
		ModelsSelector,
		ModelsSelectorSheet
	} from '$lib/components/app';
	import { mcpStore } from '$lib/stores/mcp.svelte';
	import { goto } from '$app/navigation';
	import { FileTypeCategory } from '$lib/enums';
	import { getFileTypeCategory } from '$lib/utils';
	import { config } from '$lib/stores/settings.svelte';
	import {
		modelsStore,
		modelOptions,
		selectedModelId,
		propsCacheVersion
	} from '$lib/stores/models.svelte';
	import { isRouterMode, serverError } from '$lib/stores/connection';
	import { chatStore } from '$lib/stores/chat.svelte';
	import {
		activeMessages,
		conversationsStore,
		activeConversation
	} from '$lib/stores/conversations.svelte';
	import { todoStore } from '$lib/stores/todos.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { subagentConfigStore } from '$lib/stores/subagent';
	import { ListChecks } from '@lucide/svelte';
	import TokenCounter from '../TokenCounter.svelte';
	import TokenPocket from '../TokenPocket.svelte';
	import { estimateTokenCount, estimateMessagesTokenCount } from '@shared/utils/token-estimator';
	import { MessageRole } from '$lib/enums';
	import * as Tooltip from '$lib/components/ui/tooltip';

	interface Props {
		canSend?: boolean;
		class?: string;
		disabled?: boolean;
		hasLoadingAttachments?: boolean;
		isLoading?: boolean;
		isRecording?: boolean;
		hasText?: boolean;
		uploadedFiles?: ChatUploadedFile[];
		onFileUpload?: () => void;
		onMicClick?: () => void;
		onStop?: () => void;
		onSystemPromptClick?: () => void;
		onMcpPromptClick?: () => void;
		onMcpResourcesClick?: () => void;
		onTodoPocketToggle?: () => void;
	}

	let {
		canSend = false,
		class: className = '',
		disabled = false,
		hasLoadingAttachments = false,
		isLoading = false,
		isRecording = false,
		hasText = false,
		uploadedFiles = [],
		onFileUpload,
		onMicClick,
		onStop,
		onSystemPromptClick,
		onMcpPromptClick,
		onMcpResourcesClick,
		onTodoPocketToggle
	}: Props = $props();

	let currentConfig = $derived(config());
	let isRouter = $derived(isRouterMode());
	let isOffline = $derived(serverError() && !serverError()?.includes('(/props)'));

	let conversationModel = $derived(
		chatStore.getConversationModel(activeMessages() as DatabaseMessage[])
	);

	$effect(() => {
		if (conversationModel) {
			modelsStore.selectModelByName(conversationModel);
		} else if (!isRouter && !modelsStore.selectedModelId && modelOptions().length > 0) {
			modelsStore.selectModelById(modelOptions()[0].id);
		} else if (isRouter && !modelsStore.selectedModelId && modelsStore.loadedModelIds.length > 0) {
			// auto-select the first loaded model only when nothing is selected yet
			const first = modelOptions().find((m) => modelsStore.loadedModelIds.includes(m.model));
			if (first) modelsStore.selectModelById(first.id);
		}
	});

	let activeModelId = $derived.by(() => modelsStore.resolveActiveModelId(conversationModel));

	let hasAudioModality = $derived.by(() => {
		if (activeModelId) {
			propsCacheVersion();
			return modelsStore.modelSupportsAudio(activeModelId);
		}
		return false;
	});

	let hasVideoModality = $derived.by(() => {
		if (activeModelId) {
			propsCacheVersion();
			return modelsStore.modelSupportsVideo(activeModelId);
		}
		return false;
	});

	let hasVisionModality = $derived.by(() => {
		if (activeModelId) {
			propsCacheVersion();
			return modelsStore.modelSupportsVision(activeModelId);
		}
		return false;
	});

	let hasAudioAttachments = $derived(
		uploadedFiles.some((file) => getFileTypeCategory(file.type) === FileTypeCategory.AUDIO)
	);
	let shouldShowRecordButton = $derived(
		hasAudioModality && !hasText && !hasAudioAttachments && currentConfig.autoMicOnEmpty
	);

	let hasModelSelected = $derived(!isRouter || !!conversationModel || !!selectedModelId());

	let isSelectedModelInCache = $derived.by(() => {
		if (!isRouter) return true;

		if (conversationModel) {
			return modelOptions().some((option) => option.model === conversationModel);
		}

		const currentModelId = selectedModelId();
		if (!currentModelId) return false;

		return modelOptions().some((option) => option.id === currentModelId);
	});

	let submitTooltip = $derived.by(() => {
		if (!hasModelSelected) {
			return 'Please select a model first';
		}

		if (!isSelectedModelInCache) {
			return 'Selected model is not available, please select another';
		}

		return '';
	});

	let subagentModel = $derived.by(() => {
		if (!subagentConfigStore.isConfigured || !config().builtinToolCallSubagent) return null;
		const model = subagentConfigStore.getModel();
		return model.split('/').pop() ?? model;
	});

	let selectorModelRef: ModelsSelector | ModelsSelectorSheet | undefined = $state(undefined);

	let isMobile = new IsMobile();

	export function openModelSelector() {
		selectorModelRef?.open();
	}

	let hasMcpPromptsSupport = $derived.by(() => {
		const perChatOverrides = conversationsStore.getAllMcpServerOverrides();

		return mcpStore.hasPromptsCapability(perChatOverrides);
	});

	let hasMcpResourcesSupport = $derived.by(() => {
		const perChatOverrides = conversationsStore.getAllMcpServerOverrides();

		return mcpStore.hasResourcesCapability(perChatOverrides);
	});

	let activeConvId = $derived(activeConversation()?.id ?? '');
	let todos = $derived(activeConvId ? todoStore.getTodos(activeConvId) : []);
	let todoCompleted = $derived(todos.filter((t) => t.done).length);
	let todoTotal = $derived(todos.length);
	let hasTodos = $derived(todoTotal > 0);

	let isTokenPocketOpen = $state(false);

	let showTokenCounter = $derived(currentConfig.tokenCounter && activeMessages().length > 0);

	let tokenBreakdown = $derived.by(() => {
		const msgs = activeMessages();
		let userChars = 0;
		let assistantChars = 0;
		let toolChars = 0;
		let userTokens = 0;
		let assistantTokens = 0;
		let toolTokens = 0;

		for (const m of msgs) {
			if (m.role === MessageRole.USER) {
				userChars += m.content.length;
				userTokens += estimateTokenCount(m.content);
			} else if (m.role === MessageRole.ASSISTANT) {
				const text = m.content + (m.toolCalls || '');
				assistantChars += text.length;
				assistantTokens += estimateTokenCount(text);
			} else if (m.role === MessageRole.TOOL) {
				toolChars += m.content.length;
				toolTokens += estimateTokenCount(m.content);
			}
		}

		const totalTokens = estimateMessagesTokenCount(
			msgs.map((m) => {
				let content = m.content;
				if (m.role === MessageRole.ASSISTANT && m.toolCalls) {
					content += m.toolCalls;
				}
				return { content };
			})
		);

		return {
			userChars,
			assistantChars,
			toolChars,
			userTokens,
			assistantTokens,
			toolTokens,
			totalTokens
		};
	});

	let donutBreakdown = $derived.by(() => {
		const { userTokens, assistantTokens, toolTokens } = tokenBreakdown;
		const total = userTokens + assistantTokens + toolTokens;
		return {
			user: userTokens,
			assistant: assistantTokens,
			tool: toolTokens,
			total
		};
	});
</script>

<div class="flex w-full items-center gap-3 {className}" style="container-type: inline-size">
	<div class="mr-auto flex items-center gap-2">
		{#if isMobile.current}
			<ChatFormActionAttachmentsSheet
				{disabled}
				{hasAudioModality}
				{hasVideoModality}
				{hasVisionModality}
				{hasMcpPromptsSupport}
				{hasMcpResourcesSupport}
				{onFileUpload}
				{onSystemPromptClick}
				{onMcpPromptClick}
				{onMcpResourcesClick}
				onMcpSettingsClick={() => goto('#/settings/mcp')}
			/>
		{:else}
			<ChatFormActionAttachmentsDropdown
				{disabled}
				{hasAudioModality}
				{hasVideoModality}
				{hasVisionModality}
				{hasMcpPromptsSupport}
				{hasMcpResourcesSupport}
				{onFileUpload}
				{onSystemPromptClick}
				{onMcpPromptClick}
				{onMcpResourcesClick}
				onMcpSettingsClick={() => goto('#/settings/mcp')}
			/>
		{/if}

		<McpServersSelector {disabled} onSettingsClick={() => goto('#/settings/mcp')} />

		<ChatFormActionBuiltinTools {disabled} />

		{#if hasTodos}
			<button
				type="button"
				class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted-foreground transition-colors transition-transform duration-75 hover:bg-accent hover:text-accent-foreground active:scale-[0.97]"
				onclick={() => onTodoPocketToggle?.()}
				title="Toggle todo list"
			>
				<ListChecks class="h-3 w-3" />
				<span class="tabular-nums">{todoCompleted}/{todoTotal}</span>
				<span class="hidden sm:inline">Todos</span>
			</button>
		{/if}
	</div>

	<div class="ml-auto flex items-center gap-1.5">
		{#if subagentModel}
			<span
				class="hidden items-center gap-1 rounded-sm border border-border/50 bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground sm:flex"
				title="Subagent model"
			>
				<span class="h-1.5 w-1.5 rounded-full bg-primary/60"></span>
				{subagentModel}
			</span>
		{/if}

		{#if isMobile.current}
			<ModelsSelectorSheet
				disabled={disabled || isOffline || hasLoadingAttachments}
				bind:this={selectorModelRef}
				currentModel={conversationModel}
				forceForegroundText
				useGlobalSelection
			/>
		{:else}
			<ModelsSelector
				disabled={disabled || isOffline || hasLoadingAttachments}
				bind:this={selectorModelRef}
				currentModel={conversationModel}
				forceForegroundText
				useGlobalSelection
			/>
		{/if}
	</div>

	{#if showTokenCounter}
		<div class="relative">
			<Tooltip.Root>
				<Tooltip.Trigger
					class="flex h-8 w-8 items-center justify-center rounded-full transition-transform duration-75 hover:bg-accent active:scale-[0.97]"
					onclick={() => (isTokenPocketOpen = !isTokenPocketOpen)}
				>
					<span class="sr-only">Token breakdown</span>
					<TokenCounter breakdown={donutBreakdown} class="hover:bg-muted" />
				</Tooltip.Trigger>
				<Tooltip.Content side="top" class="bg-muted">
					<p class="text-muted-foreground">
						Total conversation: ~{tokenBreakdown.totalTokens.toLocaleString()} tokens
					</p>
					<p class="text-xs text-muted-foreground/60">
						User: {tokenBreakdown.userTokens.toLocaleString()} · Assistant: {tokenBreakdown.assistantTokens.toLocaleString()}
						· Tool: {tokenBreakdown.toolTokens.toLocaleString()}
					</p>
				</Tooltip.Content>
			</Tooltip.Root>

			<TokenPocket
				isOpen={isTokenPocketOpen}
				breakdown={tokenBreakdown}
				onClose={() => (isTokenPocketOpen = false)}
			/>
		</div>
	{/if}

	{#if isLoading}
		<Button
			type="button"
			variant="secondary"
			onclick={onStop}
			class="group h-8 w-8 rounded-full p-0 transition-transform duration-75 hover:bg-destructive/10! active:scale-[0.97]"
		>
			<span class="sr-only">Stop</span>

			<Square
				class="h-8 w-8 fill-muted-foreground stroke-muted-foreground group-hover:fill-destructive group-hover:stroke-destructive hover:fill-destructive hover:stroke-destructive"
			/>
		</Button>
	{:else if shouldShowRecordButton}
		<ChatFormActionRecord {disabled} {hasAudioModality} {isLoading} {isRecording} {onMicClick} />
	{:else}
		<ChatFormActionSubmit
			canSend={canSend && hasModelSelected && isSelectedModelInCache}
			{disabled}
			{isLoading}
			tooltipLabel={submitTooltip}
			showErrorState={hasModelSelected && !isSelectedModelInCache}
		/>
	{/if}
</div>
