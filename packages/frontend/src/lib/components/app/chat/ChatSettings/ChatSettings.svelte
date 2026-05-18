<script lang="ts">
	import { ChevronLeft, ChevronRight, Info, Settings, X } from '@lucide/svelte';
	import {
		ChatSettingsFooter,
		ChatSettingsImportExportTab,
		ChatSettingsConnectionTab,
		ChatSettingsFields,
		McpServersSettings,
		BuiltinToolsSection,
		SettingsSectionDivider
	} from '$lib/components/app';
	import { ScrollArea } from '$lib/components/ui/scroll-area';
	import { config, settingsStore } from '$lib/stores/settings.svelte';
	import { agenticStore } from '$lib/stores/agentic.svelte';
	import { selectedModelOption } from '$lib/stores/models.svelte';
	import {
		SETTINGS_SECTION_TITLES,
		SETTINGS_SECTION_SLUGS,
		SETTINGS_SECTION_TITLE_TO_SLUG,
		NUMERIC_FIELDS,
		POSITIVE_INTEGER_FIELDS,
		SETTINGS_KEYS,
		OPENAI_SUPPORTED_KEYS
	} from '$lib/constants';
	import { SETTINGS_CHAT_SECTIONS } from '$lib/constants/settings/settings-registry';
	import { applyTheme } from '$lib/utils/theme';
	import { SettingsFieldType } from '$lib/enums/settings';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { useUnsavedChanges } from '$lib/hooks/use-unsaved-changes.svelte';
	import { useScrollController } from '$lib/hooks/use-scroll-controller.svelte';
	import { fade } from 'svelte/transition';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { presetsStore } from '$lib/stores/presets.svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import Checkbox from '$lib/components/ui/checkbox/checkbox.svelte';
	import type { SettingsSectionTitle } from '$lib/types';

	const SCROLL_CENTER_DELAY_MS = 50;
	const SCROLL_UPDATE_DELAY_MS = 100;

	let disabledFields = $derived.by(() => {
		const model = selectedModelOption();
		if (model?.upstreamType !== 'openai') return new Set<string>();
		const disabled = new SvelteSet<string>();
		const samplingSection = SETTINGS_CHAT_SECTIONS.find(
			(s) => s.title === SETTINGS_SECTION_TITLES.SAMPLING
		);
		const penaltiesSection = SETTINGS_CHAT_SECTIONS.find(
			(s) => s.title === SETTINGS_SECTION_TITLES.PENALTIES
		);
		for (const field of samplingSection?.fields ?? []) {
			if (!(OPENAI_SUPPORTED_KEYS as Set<string>).has(field.key)) disabled.add(field.key);
		}
		for (const field of penaltiesSection?.fields ?? []) {
			if (!(OPENAI_SUPPORTED_KEYS as Set<string>).has(field.key)) disabled.add(field.key);
		}
		return disabled;
	});

	let dismissedOpenAiAlert = $state(false);

	$effect(() => {
		// Reset dismissal when the disabled set changes (e.g. model switched)
		const _ = disabledFields;
		dismissedOpenAiAlert = false;
	});

	let activeSection = $derived.by<SettingsSectionTitle>(() => {
		const sectionParam = page.params.section?.toLowerCase() ?? '';
		return SETTINGS_SECTION_SLUGS[sectionParam] ?? SETTINGS_SECTION_TITLES.GENERAL;
	});
	let currentSection = $derived(
		SETTINGS_CHAT_SECTIONS.find((section) => section.title === activeSection) ||
			SETTINGS_CHAT_SECTIONS[0]
	);
	let localConfig: SettingsConfigType = $state({ ...config() });

	let displayFields = $derived(
		currentSection.title === SETTINGS_SECTION_TITLES.DISPLAY
			? (currentSection.fields?.filter((f) => !f.key.startsWith('filter')) ?? [])
			: []
	);
	let filterFields = $derived(
		currentSection.title === SETTINGS_SECTION_TITLES.DISPLAY
			? (currentSection.fields?.filter((f) => f.key.startsWith('filter')) ?? [])
			: []
	);

	const unsaved = useUnsavedChanges(
		() => localConfig,
		() => config()
	);
	const scroll = useScrollController();
	let settingsScrollRef: HTMLElement | null = $state(null);

	function navigateToSection(section: SettingsSectionTitle) {
		const slug = SETTINGS_SECTION_TITLE_TO_SLUG[section];
		goto(`#/settings/${slug}`);
		tick().then(() => {
			document.getElementById('settings-heading')?.focus();
		});
	}

	// Scroll mobile menu to active section on route change
	$effect(() => {
		const section = activeSection;
		const container = scroll.container;
		if (!container) return;
		setTimeout(() => {
			const buttons = container.querySelectorAll('button');
			for (const btn of buttons) {
				const span = btn.querySelector('span');
				if (span && span.textContent?.trim() === section) {
					scroll.scrollToCenter(btn as HTMLElement);
					break;
				}
			}
		}, SCROLL_CENTER_DELAY_MS);
	});

	// Reset settings scroll to top when switching sections
	$effect(() => {
		const _ = activeSection;
		tick().then(() => {
			const viewport = settingsScrollRef?.querySelector('[data-slot="scroll-area-viewport"]');
			if (viewport) {
				viewport.scrollTop = 0;
			}
		});
	});

	function handleThemeChange(newTheme: string) {
		localConfig.theme = newTheme;
		// Theme is a display preference — persist immediately so config().theme
		// stays authoritative and survives reload without needing an explicit Save.
		settingsStore.updateConfig('theme', newTheme as SettingsConfigType['theme']);
		applyTheme(newTheme);
	}

	function handleConfigChange(key: string, value: string | boolean) {
		if (key === SETTINGS_KEYS.FILTER_NORMALIZE_MARKDOWN && value === true) {
			localConfig[SETTINGS_KEYS.FILTER_CODEBLOCK_ONLY] = false;
		} else if (key === SETTINGS_KEYS.SYSTEM_MESSAGE) {
			// If system message, tool calls changed, reset presets entirely
			presetsStore.clearActivePreset();
			const toastMsg = `Preset is no longer active because ${SETTINGS_KEYS.SYSTEM_MESSAGE ? 'system prompt' : 'built in tools list'} has changed`;
			toast.info(toastMsg);
		} else if (key === SETTINGS_KEYS.AUTO_TOOL_SELECTION && value === false) {
			agenticStore.clearAutoToolSelection();
		}

		settingsStore.updateConfig(key as keyof typeof SETTINGS_KEYS, value);
		localConfig[key as keyof typeof localConfig] =
			value as (typeof localConfig)[keyof typeof localConfig];
	}

	function handleReset() {
		localConfig = { ...config() };

		applyTheme(localConfig.theme as string);
	}

	function handleSave() {
		if (localConfig.custom && typeof localConfig.custom === 'string' && localConfig.custom.trim()) {
			try {
				JSON.parse(localConfig.custom);
			} catch (error) {
				toast.error('Invalid JSON in custom parameters. Please check the format and try again.');
				console.error(error);
				return false;
			}
		}

		// Convert numeric strings to numbers for numeric fields
		// Preserve mcpServers from the authoritative config() since McpServersSettings
		// mutates it directly via mcpStore (outside localConfig).
		const processedConfig = { ...localConfig, mcpServers: config().mcpServers };

		for (const field of NUMERIC_FIELDS) {
			if (processedConfig[field] !== undefined && processedConfig[field] !== '') {
				const numValue = Number(processedConfig[field]);
				if (!isNaN(numValue)) {
					if ((POSITIVE_INTEGER_FIELDS as readonly string[]).includes(field)) {
						processedConfig[field] = Math.max(1, Math.round(numValue));
					} else {
						processedConfig[field] = numValue;
					}
				} else {
					toast.error(`Invalid numeric value for ${field}. Please enter a valid number.`);
					return false;
				}
			}
		}

		settingsStore.updateMultipleConfig(processedConfig);
		return true;
	}

	export function reset() {
		localConfig = { ...config() };

		setTimeout(scroll.update, SCROLL_UPDATE_DELAY_MS);
	}

	console.log(SETTINGS_CHAT_SECTIONS);
</script>

<div class="flex h-full flex-col overflow-hidden">
	<!-- Mobile-only top header with X close button -->
	<div
		class="flex shrink-0 items-center justify-between border-b border-border/30 px-5 py-4 md:hidden"
	>
		<div class="flex items-center gap-2 pb-10">
			<Settings class="h-6 w-6" />
			<h2 class="text-2xl font-bold tracking-tight">Settings</h2>
		</div>
		<button
			class="inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-accent"
			onclick={() => goto('/')}
			aria-label="Close settings"
		>
			<X class="h-4 w-4" />
		</button>
	</div>

	<div class="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
		<!-- Desktop Sidebar -->
		<div class="hidden w-64 p-10 md:block">
			<div class="mb-6 flex items-center gap-3">
				<Settings class="h-6 w-6" />
				<h2 class="text-2xl font-bold tracking-tight">Settings</h2>
			</div>
			<nav class="space-y-1 py-2">
				{#each SETTINGS_CHAT_SECTIONS as section (section.title)}
					<button
						aria-current={activeSection === section.title ? 'page' : undefined}
						class="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors transition-transform duration-75 hover:bg-accent active:scale-[0.98] {activeSection ===
						section.title
							? 'bg-accent text-accent-foreground'
							: 'text-muted-foreground hover:bg-muted'}"
						onclick={() => navigateToSection(section.title)}
					>
						<section.icon class="h-4 w-4" />

						<span class="ml-2">{section.title}</span>
					</button>
				{/each}
			</nav>
		</div>

		<div class="flex min-h-0 flex-1 flex-col">
			<!-- Mobile Header with Horizontal Scrollable Menu -->
			<div class="flex flex-col md:hidden">
				<div class="border-b border-border/30 pt-2 md:py-4">
					<!-- Horizontal Scrollable Category Menu with Navigation -->
					<div class="relative flex scroll-p-4 items-center">
						<button
							class="absolute left-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-muted shadow-md backdrop-blur-sm hover:bg-accent motion-safe:transition-opacity {scroll.canScrollLeft
								? 'opacity-100'
								: 'pointer-events-none opacity-0'}"
							onclick={scroll.scrollLeft}
							aria-label="Scroll left"
						>
							<ChevronLeft class="h-4 w-4" />
						</button>

						<div
							class="scrollbar-hide overflow-x-auto py-2"
							bind:this={scroll.container}
							onscroll={scroll.update}
						>
							<div class="flex min-w-max gap-2">
								{#each SETTINGS_CHAT_SECTIONS as section (section.title)}
									<button
										aria-current={activeSection === section.title ? 'page' : undefined}
										class="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors first:ml-4 last:mr-4 hover:bg-accent {activeSection ===
										section.title
											? 'bg-accent text-accent-foreground'
											: 'text-muted-foreground'}"
										onclick={(e: MouseEvent) => {
											navigateToSection(section.title);
											scroll.scrollToCenter(e.currentTarget as HTMLElement);
										}}
									>
										<section.icon class="h-4 w-4 flex-shrink-0" />
										<span>{section.title}</span>
									</button>
								{/each}
							</div>
						</div>

						<button
							class="absolute right-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-muted shadow-md backdrop-blur-sm hover:bg-accent motion-safe:transition-opacity {scroll.canScrollRight
								? 'opacity-100'
								: 'pointer-events-none opacity-0'}"
							onclick={scroll.scrollRight}
							aria-label="Scroll right"
						>
							<ChevronRight class="h-4 w-4" />
						</button>
					</div>
				</div>
			</div>

			<ScrollArea
				bind:ref={settingsScrollRef}
				class="min-h-0 flex-1"
				type="hover"
				scrollHideDelay={20}
			>
				{#key activeSection}
					<div class="mx-auto max-w-3xl flex-1">
						<div class="flex min-h-full flex-col p-4 md:p-6" in:fade={{ duration: 100 }}>
							<div
								class="sticky top-0 z-10 -mx-4 -mt-4 mb-6 hidden items-center gap-2 border-b border-border/30 bg-background px-4 pt-4 pb-6 md:-mx-6 md:-mt-6 md:flex md:px-6 md:pt-6"
							>
								<currentSection.icon class="h-5 w-5" />

								<h3 id="settings-heading" class="text-lg font-semibold" tabindex="-1">
									{currentSection.title}
								</h3>
							</div>

							<div class="flex-1">
								{#if currentSection.title === SETTINGS_SECTION_TITLES.IMPORT_EXPORT}
									<ChatSettingsImportExportTab />
								{:else if currentSection.title === SETTINGS_SECTION_TITLES.CONNECTION}
									<ChatSettingsConnectionTab
										subagentEnabled={!!localConfig[SETTINGS_KEYS.BUILTIN_TOOL_CALL_SUBAGENT]}
									/>
								{:else if currentSection.title === SETTINGS_SECTION_TITLES.MCP}
									<div class="space-y-6">
										<ChatSettingsFields
											fields={currentSection.fields ?? []}
											{localConfig}
											{disabledFields}
											onConfigChange={handleConfigChange}
											onThemeChange={handleThemeChange}
										/>

										{#if localConfig.mcpSummarizeOutputs}
											<div class="ml-1 space-y-4 border-l-2 border-border/40 pl-4">
												<ChatSettingsFields
													fields={[
														{
															key: SETTINGS_KEYS.MCP_SUMMARIZE_LINE_THRESHOLD,
															label: 'Soft line threshold',
															type: SettingsFieldType.INPUT
														},
														{
															key: SETTINGS_KEYS.MCP_SUMMARIZE_HARD_CAP,
															label: 'Hard line cap (-1 to disable)',
															type: SettingsFieldType.INPUT
														},
														{
															key: SETTINGS_KEYS.MCP_SUMMARIZE_ALL_TOOLS,
															label: 'Apply to all tools (including built-in)',
															type: SettingsFieldType.CHECKBOX
														},
														{
															key: SETTINGS_KEYS.MCP_SUMMARIZE_AUTO_TIMEOUT,
															label: 'Auto-keep-raw timeout (s, 0 = off)',
															type: SettingsFieldType.INPUT
														}
													]}
													{localConfig}
													{disabledFields}
													onConfigChange={handleConfigChange}
													onThemeChange={handleThemeChange}
												/>
											</div>
										{/if}

										<SettingsSectionDivider>
											<McpServersSettings />
										</SettingsSectionDivider>
									</div>
								{:else if currentSection.title == SETTINGS_SECTION_TITLES.TOOLS}
									<div class="space-y-6">
										<!-- Auto tool selection toggle -->
										<div class="item-center flex items-start space-x-3 rounded-sm bg-muted p-3">
											<Checkbox
												id="autoToolSelection"
												checked={!!localConfig[SETTINGS_KEYS.AUTO_TOOL_SELECTION]}
												onCheckedChange={(checked) =>
													handleConfigChange(SETTINGS_KEYS.AUTO_TOOL_SELECTION, checked)}
											/>
											<div class="space-y-1">
												<label
													for="autoToolSelection"
													class="flex cursor-pointer items-center gap-1.5 pb-0.5 text-sm leading-none font-medium"
												>
													Auto tool selection
												</label>
												<p class="text-xs text-muted-foreground">
													The model will automatically select from the tools you have enabled below.
													Enable at least one tool to allow auto-selection to work.
												</p>
											</div>
										</div>

										<BuiltinToolsSection
											{localConfig}
											onConfigChange={handleConfigChange}
											disabledTools={!!localConfig[SETTINGS_KEYS.AUTO_TOOL_SELECTION]}
										/>
									</div>
								{:else if currentSection.title === SETTINGS_SECTION_TITLES.DISPLAY}
									<div class="space-y-6">
										{#if disabledFields.size > 0 && !dismissedOpenAiAlert}
											<div
												class="flex items-start gap-2 rounded-md bg-info-bg p-3 text-sm text-info"
											>
												<Info class="mt-0.5 h-4 w-4 shrink-0" />
												<span class="flex-1">
													Some fields are disabled because the selected model is served by an
													OpenAI-compatible endpoint.
												</span>
												<button
													type="button"
													class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors hover:bg-info/20"
													onclick={() => (dismissedOpenAiAlert = true)}
													aria-label="Dismiss"
													title="Dismiss"
												>
													<X class="h-3.5 w-3.5" />
												</button>
											</div>
										{/if}
										<ChatSettingsFields
											fields={displayFields}
											{localConfig}
											{disabledFields}
											onConfigChange={handleConfigChange}
											onThemeChange={handleThemeChange}
										/>
										<SettingsSectionDivider class="space-y-4">
											<h4 class="text-sm font-medium">Output Filters</h4>
											<ChatSettingsFields
												fields={filterFields}
												{localConfig}
												{disabledFields}
												onConfigChange={handleConfigChange}
												onThemeChange={handleThemeChange}
											/>
										</SettingsSectionDivider>
									</div>
								{:else}
									<div class="space-y-6">
										{#if disabledFields.size > 0 && !dismissedOpenAiAlert}
											<div
												class="flex items-start gap-2 rounded-md bg-info-bg p-3 text-sm text-info"
											>
												<Info class="mt-0.5 h-4 w-4 shrink-0" />
												<span class="flex-1">
													Some fields are disabled because the selected model is served by an
													OpenAI-compatible endpoint.
												</span>
												<button
													type="button"
													class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors hover:bg-info/20"
													onclick={() => (dismissedOpenAiAlert = true)}
													aria-label="Dismiss"
													title="Dismiss"
												>
													<X class="h-3.5 w-3.5" />
												</button>
											</div>
										{/if}
										<ChatSettingsFields
											fields={currentSection.fields ?? []}
											{localConfig}
											{disabledFields}
											onConfigChange={handleConfigChange}
											onThemeChange={handleThemeChange}
										/>
									</div>
								{/if}
							</div>

							<div class="mt-8 border-t pt-6">
								<p class="text-xs text-muted-foreground">
									Settings are saved in browser's localStorage
								</p>
							</div>
						</div>
					</div>
				{/key}
			</ScrollArea>

			<ChatSettingsFooter onReset={handleReset} onSave={handleSave} isDirty={unsaved.isDirty} />
		</div>
	</div>
</div>
