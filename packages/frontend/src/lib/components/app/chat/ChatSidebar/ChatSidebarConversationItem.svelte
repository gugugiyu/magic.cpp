<script lang="ts">
	import {
		Trash2,
		Pencil,
		MoreHorizontal,
		Download,
		Loader2,
		Square,
		GitBranch,
		Pin,
		PinOff,
		Sparkles,
		FolderInput,
		FolderX,
	} from '@lucide/svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { FORK_TREE_DEPTH_PADDING } from '$lib/constants';
	import { getAllLoadingChats } from '$lib/stores/chat.svelte';
	import { conversationsStore, conversations } from '$lib/stores/conversations.svelte';

	interface Props {
		isActive?: boolean;
		depth?: number;
		conversation: DatabaseConversation;
		handleMobileSidebarItemClick?: () => void;
		onDelete?: (id: string) => void;
		onEdit?: (id: string) => void;
		onSelect?: (id: string) => void;
		onStop?: (id: string) => void;
	}

	let {
		conversation,
		handleMobileSidebarItemClick,
		onDelete,
		onEdit,
		onSelect,
		onStop,
		isActive = false,
		depth = 0
	}: Props = $props();

	let renderActionsDropdown = $state(false);
	let dropdownOpen = $state(false);

	let isLoading = $derived(getAllLoadingChats().includes(conversation.id));
	let isSummarizing = $derived(conversationsStore.summarizingConversationIds.has(conversation.id));
	let hasParentInList = $derived(
		conversation.forkedFromConversationId
			? conversations().some((c) => c.id === conversation.forkedFromConversationId)
			: false
	);

	function handleEdit(event: Event) {
		event.stopPropagation();
		onEdit?.(conversation.id);
	}

	function handleDelete(event: Event) {
		event.stopPropagation();
		onDelete?.(conversation.id);
	}

	function handleStop(event: Event) {
		event.stopPropagation();
		onStop?.(conversation.id);
	}

	function handleMouseLeave() {
		if (!dropdownOpen) {
			renderActionsDropdown = false;
		}
	}

	function handleMouseOver() {
		renderActionsDropdown = true;
	}

	function handleSelect() {
		onSelect?.(conversation.id);
	}

	function handleTogglePin() {
		conversationsStore.toggleConversationPin(conversation.id);
	}

	function handleSummarize(event: Event) {
		event.stopPropagation();
		conversationsStore.summarizeAndRenameConversation(conversation.id);
	}

	async function handleMoveToFolder(folderId: string | null) {
		await conversationsStore.moveConversationToFolder(conversation.id, folderId);
	}

	$effect(() => {
		if (!dropdownOpen) {
			renderActionsDropdown = false;
		}
	});

	$effect(() => {
		const editingId = conversationsStore.editingConversationId;
		if (editingId === conversation.id && isActive) {
			onEdit?.(conversation.id);
			conversationsStore.editingConversationId = null;
		}
	});
</script>

<!-- svelte-ignore a11y_mouse_events_have_key_events -->
<button
	class="group flex min-h-9 w-full cursor-pointer items-center justify-between space-x-3 rounded-lg py-1.5 text-left transition-colors hover:bg-foreground/10 {isActive
		? 'bg-foreground/5 text-foreground'
		: ''} px-3"
	onclick={handleSelect}
	onmouseover={handleMouseOver}
	onmouseleave={handleMouseLeave}
>
	<div
		class="flex min-w-0 flex-1 items-center gap-2"
		style:padding-left="{depth * FORK_TREE_DEPTH_PADDING}px"
	>
		{#if depth > 0 && hasParentInList}
			<Tooltip.Root>
				<Tooltip.Trigger>
					<a
						href="#/chat/{conversation.forkedFromConversationId}"
						class="flex shrink-0 items-center text-muted-foreground transition-colors hover:text-foreground"
					>
						<GitBranch class="h-3.5 w-3.5" />
					</a>
				</Tooltip.Trigger>

				<Tooltip.Content>
					<p>See parent conversation</p>
				</Tooltip.Content>
			</Tooltip.Root>
		{/if}

		{#if isLoading}
			<Tooltip.Root>
				<Tooltip.Trigger>
					<div
						class="stop-button flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded text-info transition-colors hover:text-foreground"
						onclick={handleStop}
						onkeydown={(e) => e.key === 'Enter' && handleStop(e)}
						role="button"
						tabindex="0"
						aria-label="Stop generation"
					>
						<Loader2 class="loading-icon h-3.5 w-3.5 animate-spin" />

						<Square class="stop-icon hidden h-3 w-3 fill-current text-destructive" />
					</div>
				</Tooltip.Trigger>

				<Tooltip.Content>
					<p>Stop generation</p>
				</Tooltip.Content>
			</Tooltip.Root>
		{/if}

		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		{#if isSummarizing}
			<Skeleton class="h-4 w-3/4" />
		{:else}
			<span class="truncate text-sm font-medium" onclick={handleMobileSidebarItemClick}>
				{conversation.name}
			</span>
		{/if}
	</div>

	{#if renderActionsDropdown}
		<div class="actions flex items-center">
			<DropdownMenu.Root bind:open={dropdownOpen}>
				<DropdownMenu.Trigger
					class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md p-0 text-sm font-medium transition-colors hover:bg-muted-foreground hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground focus:outline-none disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
					onclick={(e) => e.stopPropagation()}
				>
					<Tooltip.Root>
						<Tooltip.Trigger>
							<MoreHorizontal class="h-3 w-3" />
							<span class="sr-only">More actions</span>
						</Tooltip.Trigger>
						<Tooltip.Content>
							<p>More actions</p>
						</Tooltip.Content>
					</Tooltip.Root>
				</DropdownMenu.Trigger>
				<DropdownMenu.Content class="z-[999999] w-48">
					<DropdownMenu.Item onclick={handleTogglePin}>
						<div class="flex items-center gap-2">
							{#if conversation.pinned}
								<PinOff class="h-4 w-4" />
								Unpin
							{:else}
								<Pin class="h-4 w-4" />
								Pin
							{/if}
						</div>
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={handleSummarize} disabled={isLoading || isSummarizing}>
						<div class="flex items-center gap-2">
							<Sparkles class="h-4 w-4" />
							Summarize
						</div>
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={handleEdit}>
						<div class="flex items-center gap-2">
							<Pencil class="h-4 w-4" />
							Edit
						</div>
						<kbd class="ml-auto flex items-center gap-0.5 text-xs opacity-50">
							<span class="text-[10px]">⇧</span>
							<span class="text-[10px]">⌘</span>
							E
						</kbd>
					</DropdownMenu.Item>
					<DropdownMenu.Item
						onclick={(e: Event) => {
							e.stopPropagation();
							conversationsStore.downloadConversation(conversation.id);
						}}
					>
						<div class="flex items-center gap-2">
							<Download class="h-4 w-4" />
							Export
						</div>
						<kbd class="ml-auto flex items-center gap-0.5 text-xs opacity-50">
							<span class="text-[10px]">⇧</span>
							<span class="text-[10px]">⌘</span>
							S
						</kbd>
					</DropdownMenu.Item>
					<DropdownMenu.Sub>
						<DropdownMenu.SubTrigger>
							<div class="flex items-center gap-2">
								<FolderInput class="h-4 w-4" />
								Move to folder
							</div>
						</DropdownMenu.SubTrigger>
						<DropdownMenu.SubContent class="z-[999999]">
							{#if conversation.folderId}
								<DropdownMenu.Item onclick={() => handleMoveToFolder(null)}>
									<div class="flex items-center gap-2">
										<FolderX class="h-4 w-4" />
										Remove from folder
									</div>
								</DropdownMenu.Item>
								<DropdownMenu.Separator />
							{/if}
							{#each conversationsStore.folders as folder (folder.id)}
								<DropdownMenu.Item
									onclick={() => handleMoveToFolder(folder.id)}
									disabled={conversation.folderId === folder.id}
								>
									<div class="flex items-center gap-2">
										<FolderInput class="h-4 w-4" />
										{folder.name}
									</div>
								</DropdownMenu.Item>
							{/each}
							{#if conversationsStore.folders.length === 0}
								<DropdownMenu.Label class="text-muted-foreground">No folders</DropdownMenu.Label>
							{/if}
						</DropdownMenu.SubContent>
					</DropdownMenu.Sub>
					<DropdownMenu.Separator />
					<DropdownMenu.Item onclick={handleDelete} variant="destructive">
						<div class="flex items-center gap-2">
							<Trash2 class="h-4 w-4" />
							Delete
						</div>
						<kbd class="ml-auto flex items-center gap-0.5 text-xs opacity-50">
							<span class="text-[10px]">⇧</span>
							<span class="text-[10px]">⌘</span>
							D
						</kbd>
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
	{/if}
</button>

<style>
	button {
		:global([data-slot='dropdown-menu-trigger']:not([data-state='open'])) {
			opacity: 0;
		}

		&:is(:hover) :global([data-slot='dropdown-menu-trigger']) {
			opacity: 1;
		}
		@media (max-width: 768px) {
			:global([data-slot='dropdown-menu-trigger']) {
				opacity: 1 !important;
			}
		}

		.stop-button {
			:global(.stop-icon) {
				display: none;
			}

			:global(.loading-icon) {
				display: block;
			}
		}

		&:is(:hover) .stop-button {
			:global(.stop-icon) {
				display: block;
			}

			:global(.loading-icon) {
				display: none;
			}
		}
	}
</style>
