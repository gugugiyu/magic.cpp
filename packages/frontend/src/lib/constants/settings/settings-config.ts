import { AnimationSpeed, ColorMode } from '$lib/enums/ui';
import { SETTINGS_KEYS } from './settings-keys';

export const OPENAI_SUPPORTED_KEYS = new Set([
	SETTINGS_KEYS.TEMPERATURE,
	SETTINGS_KEYS.TOP_P,
	SETTINGS_KEYS.MAX_TOKENS,
	SETTINGS_KEYS.PRESENCE_PENALTY,
	SETTINGS_KEYS.FREQUENCY_PENALTY
]);

export const SETTING_CONFIG_DEFAULT: Record<string, string | number | boolean | undefined> = {
	// Note: in order not to introduce breaking changes, please keep the same data type (number, string, etc) if you want to change the default value.
	// Do not use nested objects, keep it single level. Prefix the key if you need to group them.
	// apiKey: removed - backend handles API key centrally
	systemMessage: '',
	showSystemMessage: true,
	theme: ColorMode.SYSTEM,
	showThoughtInProgress: true,
	disableReasoningParsing: false,
	excludeReasoningFromContext: false,
	showRawOutputSwitch: false,
	keepStatsVisible: false,
	showMessageStats: true,
	tokenCounter: true,
	askForTitleConfirmation: false,
	titleGenerationUseFirstLine: false,
	pasteLongTextToFileLen: 2500,
	copyTextAttachmentsAsPlainText: false,
	pdfAsImage: false,
	disableAutoScroll: false,
	renderUserContentAsMarkdown: false,
	alwaysShowSidebarOnDesktop: false,
	autoShowSidebarOnNewChat: true,
	animationSpeed: AnimationSpeed.BASE,
	autoMicOnEmpty: false,
	fullHeightCodeBlocks: false,
	showRawModelNames: false,
	mcpServers: '[]',
	mcpServerUsageStats: '{}', // JSON object: { [serverId]: usageCount }
	agenticMaxTurns: 10,
	agenticMaxToolPreviewLines: 25,
	agenticMaxToolCallsPerTurn: 10,
	showToolCallInProgress: true,
	alwaysShowAgenticTurns: false,
	mcpSummarizeOutputs: false,
	mcpSummarizeLineThreshold: 400,
	mcpSummarizeHardCap: 800,
	mcpSummarizeAllTools: false,
	mcpSummarizeAutoTimeout: 5,
	// filter settings
	filterEmojiRemoval: false,
	filterCodeblockOnly: false,
	filterRawMode: false,
	filterLanguagePinner: false,
	filterNormalizeMarkdown: true,
	// sampling params: empty means "use server default"
	// the server / preset is the source of truth
	// empty values are shown as placeholders from /props in the UI
	// and are NOT sent in API requests, letting the server decide
	samplers: '',
	backend_sampling: false,
	temperature: undefined,
	dynatemp_range: undefined,
	dynatemp_exponent: undefined,
	top_k: undefined,
	top_p: undefined,
	min_p: undefined,
	xtc_probability: undefined,
	xtc_threshold: undefined,
	typ_p: undefined,
	repeat_last_n: undefined,
	repeat_penalty: undefined,
	presence_penalty: undefined,
	frequency_penalty: undefined,
	dry_multiplier: undefined,
	dry_base: undefined,
	dry_allowed_length: undefined,
	dry_penalty_last_n: undefined,
	max_tokens: undefined,
	custom: '', // custom json-stringified object
	// built-in tools
	builtinToolCalculator: false,
	builtinToolTime: false,
	builtinToolLocation: false,
	builtinToolCallSubagent: false,
	builtinToolSkills: false,
	builtinToolSafeFileTools: false,
	builtinToolMutatingFileTools: false,
	builtinToolRunCommand: false,
	builtinToolTodoList: false,
	builtinToolFolderTools: false,
	autoToolSelection: false,
	// experimental features
	pyInterpreterEnabled: false,
	enableContinueGeneration: false,
	folderMemoryEnabled: true
};
