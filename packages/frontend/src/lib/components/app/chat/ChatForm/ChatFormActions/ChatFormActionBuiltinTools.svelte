<script lang="ts">
	import { Wrench } from '@lucide/svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Switch } from '$lib/components/ui/switch';
	import { config, settingsStore } from '$lib/stores/settings.svelte';
	import { builtinToolFields, BUILTIN_TOOL_SETTING_KEY_TARGET } from '$lib/enums/builtin-tools';

	interface Props {
		class?: string;
		disabled?: boolean;
	}

	let { class: className = '', disabled = false }: Props = $props();

	let dropdownOpen = $state(false);
	let currentConfig = $derived(config());

	let enabledCount = $derived(builtinToolFields.filter((tool) => !!currentConfig[tool.key]).length);

	let builtinToolsGrouped = $derived.by(() => {
		const frontend = builtinToolFields.filter(
			(tool) => BUILTIN_TOOL_SETTING_KEY_TARGET[tool.key] === 'frontend'
		);
		const backend = builtinToolFields.filter(
			(tool) => BUILTIN_TOOL_SETTING_KEY_TARGET[tool.key] === 'backend'
		);
		return [
			{ label: 'Frontend Tools', items: frontend },
			{ label: 'Backend Tools', items: backend }
		].filter((g) => g.items.length > 0);
	});

	function toggleBuiltinTool(key: string, enabled: boolean) {
		settingsStore.updateConfig(key as keyof typeof currentConfig, enabled);
	}
</script>

<div class={className}>
	<DropdownMenu.Root bind:open={dropdownOpen}>
		<DropdownMenu.Trigger {disabled}>
			<button
				type="button"
				{disabled}
				class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted-foreground transition-colors transition-transform duration-75 hover:bg-accent hover:text-accent-foreground active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
			>
				<Wrench class="h-3 w-3" />
				<span class="tabular-nums">{enabledCount}</span>
				<span>tools</span>
			</button>
		</DropdownMenu.Trigger>

		<DropdownMenu.Content align="start" class="w-64 pt-0">
			<div class="px-2 py-1.5">
				<p class="text-xs font-medium text-muted-foreground">Toggle built-in tools</p>
				<p class="text-xs text-muted-foreground">Tools are shared across all conversations</p>
			</div>

			<div class="max-h-64 overflow-y-auto">
				{#each builtinToolsGrouped as group (group.label)}
					<div class="sticky top-0 z-10 bg-background px-2 py-1.5">
						<p class="text-xs font-semibold text-muted-foreground">{group.label}</p>
					</div>
					{#each group.items as tool (tool.key)}
						{@const isEnabled = !!currentConfig[tool.key]}
						<button
							type="button"
							class="flex w-full items-center justify-between gap-2 rounded-sm px-2 py-2 text-left text-sm transition-colors hover:bg-accent"
							onclick={() => toggleBuiltinTool(tool.key, !isEnabled)}
						>
							<span class="text-sm hover:text-foreground">{tool.label}</span>
							<Switch checked={isEnabled} />
						</button>
					{/each}
				{/each}
			</div>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>
