<script lang="ts">
	import {
		ChevronDown,
		ChevronRight,
		FileText,
		Folder,
		FolderOpen,
		MoreHorizontal,
		Plus,
		Trash2,
		Pencil
	} from '@lucide/svelte';
	import { ChatSidebarConversationItem } from '$lib/components/app';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import Input from '$lib/components/ui/input/input.svelte';
	import {
		conversationsStore,
		conversations,
		buildConversationTree
	} from '$lib/stores/conversations.svelte';
	import { page } from '$app/state';

	interface Props {
		folder: DatabaseFolder;
		handleMobileSidebarItemClick?: () => void;
		onDelete?: (id: string) => void;
		onEdit?: (id: string) => void;
		onOpenMemory?: (folder: DatabaseFolder, convId: string) => void;
		onSelectConversation?: (id: string) => void;
		onEditConversation?: (id: string) => void;
		onDeleteConversation?: (id: string) => void;
		onStopConversation?: (id: string) => void;
	}

	let {
		folder,
		handleMobileSidebarItemClick,
		onDelete,
		onEdit: _onEdit,
		onOpenMemory,
		onSelectConversation,
		onEditConversation,
		onDeleteConversation,
		onStopConversation
	}: Props = $props();

	let currentChatId = $derived(page.params.id);
	let isExpanded = $state(true);
	let isEditing = $state(false);
	let editName = $state('');
	let showNewConversationInput = $state(false);
	let newConversationName = $state('');
	let renderActionsDropdown = $state(false);
	let dropdownOpen = $state(false);

	let folderConversations = $derived.by(() => {
		const convs = conversations().filter((c) => c.folderId === folder.id);
		return buildConversationTree(convs);
	});

	function toggleExpand() {
		isExpanded = !isExpanded;
		if (!isExpanded) {
			showNewConversationInput = false;
		}
	}

	function handleMouseLeave() {
		if (!dropdownOpen) {
			renderActionsDropdown = false;
		}
	}

	function handleMouseOver() {
		renderActionsDropdown = true;
	}

	$effect(() => {
		if (!dropdownOpen) {
			renderActionsDropdown = false;
		}
	});

	function startEdit() {
		editName = folder.name;
		isEditing = true;
	}

	function cancelEdit() {
		isEditing = false;
	}

	async function saveEdit() {
		if (!editName.trim()) {
			cancelEdit();
			return;
		}
		await conversationsStore.updateFolder(folder.id, { name: editName.trim() });
		isEditing = false;
	}

	async function handleDelete() {
		onDelete?.(folder.id);
	}

	async function handleCreateConversation() {
		isExpanded = true;
		showNewConversationInput = true;
		newConversationName = '';
	}

	async function submitNewConversation() {
		if (!newConversationName.trim()) {
			showNewConversationInput = false;
			return;
		}
		const convId = await conversationsStore.createConversation(
			newConversationName.trim(),
			folder.id
		);
		if (convId) {
			onSelectConversation?.(convId);
		}
		showNewConversationInput = false;
		newConversationName = '';
	}
</script>

<div class="folder-item">
	<div
		class="folder-header flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm hover:bg-accent"
		role="button"
		tabindex="0"
		aria-expanded={isExpanded}
		onclick={toggleExpand}
		onkeydown={(e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				toggleExpand();
			}
		}}
		onmouseover={handleMouseOver}
		onmouseleave={handleMouseLeave}
		onfocus={handleMouseOver}
		onblur={(e) => {
			if (!e.currentTarget.contains(e.relatedTarget as Node)) {
				handleMouseLeave();
			}
		}}
	>
		<div class="flex items-center gap-1">
			{#if isExpanded}
				<ChevronDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
			{:else}
				<ChevronRight class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
			{/if}

			{#if isEditing}
				<Input
					class="h-6 text-sm"
					bind:value={editName}
					onkeydown={(e) => {
						if (e.key === 'Enter') saveEdit();
						if (e.key === 'Escape') cancelEdit();
					}}
					onblur={saveEdit}
				/>
			{:else}
				{#if isExpanded}
					<FolderOpen class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
				{:else}
					<Folder class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
				{/if}
				<span class="truncate font-medium">{folder.name}</span>
				<div class="ml-auto flex shrink-0 items-center">
					{#if renderActionsDropdown}
						<DropdownMenu.Root bind:open={dropdownOpen}>
							<DropdownMenu.Trigger
								class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md p-0 text-sm font-medium transition-colors hover:bg-muted-foreground hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground focus:outline-none disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
								onclick={(e) => e.stopPropagation()}
							>
								<MoreHorizontal class="h-3.5 w-3.5" />
							</DropdownMenu.Trigger>
							<DropdownMenu.Content>
								<DropdownMenu.Item onclick={startEdit}>
									<Pencil class="mr-2 h-4 w-4" />
									Rename
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={handleCreateConversation}>
									<Plus class="mr-2 h-4 w-4" />
									New Chat in Folder
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={() => onOpenMemory?.(folder, currentChatId ?? '')}>
									<FileText class="mr-2 h-4 w-4" />
									Folder Memory
								</DropdownMenu.Item>
								<DropdownMenu.Separator />
								<DropdownMenu.Item onclick={handleDelete} class="text-destructive">
									<Trash2 class="mr-2 h-4 w-4" />
									Delete Folder
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					{:else}
						<span class="text-xs text-muted-foreground">{folderConversations.length}</span>
					{/if}
				</div>
			{/if}
		</div>

		{#if folder.description && !isEditing}
			<div class="truncate pt-0.5 pl-4.5 text-xs text-muted-foreground">{folder.description}</div>
		{/if}
	</div>

	{#if isExpanded}
		<div class="mt-1 ml-4 min-h-[2.25rem] space-y-1">
			{#each folderConversations as { conversation, depth } (conversation.id)}
				<ChatSidebarConversationItem
					conversation={{
						id: conversation.id,
						name: conversation.name,
						lastModified: conversation.lastModified,
						currNode: conversation.currNode,
						forkedFromConversationId: conversation.forkedFromConversationId,
						pinned: conversation.pinned
					}}
					{depth}
					{handleMobileSidebarItemClick}
					isActive={currentChatId === conversation.id}
					onSelect={onSelectConversation}
					onEdit={onEditConversation}
					onDelete={onDeleteConversation}
					onStop={onStopConversation}
				/>
			{/each}

			{#if showNewConversationInput}
				<div class="flex items-center gap-1 px-2">
					<Input
						class="h-7 text-sm"
						placeholder="Title (enter to save)"
						bind:value={newConversationName}
						onkeydown={(e) => {
							if (e.key === 'Enter') submitNewConversation();
							if (e.key === 'Escape') {
								showNewConversationInput = false;
							}
						}}
					/>
				</div>
			{/if}

			{#if folderConversations.length === 0 && !showNewConversationInput}
				<div class="px-2 py-1 text-xs text-muted-foreground">No conversations yet</div>
			{/if}
		</div>
	{/if}
</div>
