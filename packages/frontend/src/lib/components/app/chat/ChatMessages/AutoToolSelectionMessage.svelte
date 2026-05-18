<script lang="ts">
	import { Search, Check, AlertCircle, Loader2 } from '@lucide/svelte';
	import { BUILTIN_TOOLS } from '@shared/constants/prompts-and-tools';

	interface Props {
		isSelecting: boolean;
		selectedTools: string[];
		error: string | null;
		class?: string;
	}

	let { isSelecting, selectedTools, error, class: className = '' }: Props = $props();

	const toolLabels = new Map(
		BUILTIN_TOOLS.map((t) => [
			t.function.name,
			t.function.name
				.split('_')
				.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
				.join(' ')
		])
	);

	function getToolLabel(name: string): string {
		return (
			toolLabels.get(name) ??
			name
				.split('_')
				.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
				.join(' ')
		);
	}
</script>

<div
	class="mx-auto w-full max-w-[48rem] {className}"
	role="region"
	aria-label="Auto tool selection status"
>
	<!-- Separator line -->
	<div class="relative flex items-center justify-center py-2">
		<div class="flex-1">
			<div class="h-px bg-border/50"></div>
		</div>
		<div class="mx-3 flex items-center gap-1.5 text-xs text-muted-foreground">
			{#if isSelecting}
				<Loader2 class="h-3.5 w-3.5 animate-spin text-info" />
				<span>Model is selecting tools</span>
			{:else if error}
				<AlertCircle class="h-3.5 w-3.5 text-warning" />
				<span>Tool selection failed - using all available tools</span>
			{:else if selectedTools.length > 0}
				<Search class="h-3.5 w-3.5 text-success" />
				<span>Model selected {selectedTools.length} tool{selectedTools.length > 1 ? 's' : ''}</span>
			{:else}
				<Check class="h-3.5 w-3.5 text-muted-foreground" />
				<span>No tools needed for this request</span>
			{/if}
		</div>
		<div class="flex-1">
			<div class="h-px bg-border/50"></div>
		</div>
	</div>

	<!-- Selected tools badges -->
	{#if !isSelecting && selectedTools.length > 0}
		<div class="flex flex-wrap gap-1.5 px-2 pb-2">
			{#each selectedTools as tool (tool)}
				<span
					class="inline-flex items-center gap-1 rounded-full border border-info/30 bg-info-bg px-2.5 py-0.5 text-xs font-medium text-info"
				>
					<Search class="h-3 w-3" />
					{getToolLabel(tool)}
				</span>
			{/each}
		</div>
	{/if}
</div>
