<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		Trash2,
		Pencil,
		Pin,
		PanelLeft,
		PanelLeftClose,
		FolderPlus,
		ChevronDown,
		ChevronRight
	} from '@lucide/svelte';
	import { ChatSidebarConversationItem, DialogConfirmation } from '$lib/components/app';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import Label from '$lib/components/ui/label/label.svelte';
	import ScrollArea from '$lib/components/ui/scroll-area/scroll-area.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import * as Sidebar from '$lib/components/ui/sidebar';
	import Input from '$lib/components/ui/input/input.svelte';
	import {
		conversationsStore,
		conversations,
		buildConversationTree
	} from '$lib/stores/conversations.svelte';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { getPreviewText } from '$lib/utils';
	import ChatSidebarActions from './ChatSidebarActions.svelte';
	import ChatSidebarFolderItem from './ChatSidebarFolderItem.svelte';
	import FolderMemoryPopup from './FolderMemoryPopup.svelte';

	const sidebar = Sidebar.useSidebar();

	let currentChatId = $derived(page.params.id);
	let isSearchModeActive = $state(false);
	let searchQuery = $state('');
	let showDeleteDialog = $state(false);
	let deleteWithForks = $state(false);
	let showEditDialog = $state(false);
	let selectedConversation = $state<DatabaseConversation | null>(null);
	let editedName = $state('');
	let selectedConversationNamePreview = $derived.by(() =>
		selectedConversation ? getPreviewText(selectedConversation.name) : ''
	);
	let showNewFolderInput = $state(false);
	let newFolderName = $state('');
	let newFolderDescription = $state('');
	let selectedFolderForMemory = $state<DatabaseFolder | null>(null);
	let selectedFolderConversationId = $state<string>('');
	let foldersExpanded = $state(true);
	let conversationsExpanded = $state(true);

	let filteredConversations = $derived.by(() => {
		if (searchQuery.trim().length > 0) {
			return conversations().filter((conversation: { name: string }) =>
				conversation.name.toLowerCase().includes(searchQuery.toLowerCase())
			);
		}

		return conversations();
	});

	let conversationTree = $derived(buildConversationTree(filteredConversations));

	let pinnedConversations = $derived.by(() => {
		return conversationTree.filter(({ conversation }) => conversation.pinned);
	});

	let unpinnedConversations = $derived.by(() => {
		return conversationTree.filter(({ conversation }) => !conversation.pinned);
	});

	let unfolderedConversations = $derived.by(() => {
		return unpinnedConversations.filter(({ conversation }) => !conversation.folderId);
	});

	let selectedConversationHasDescendants = $derived.by(() => {
		if (!selectedConversation) return false;

		const allConvs = conversations();
		const queue = [selectedConversation.id];

		while (queue.length > 0) {
			const parentId = queue.pop()!;

			for (const c of allConvs) {
				if (c.forkedFromConversationId === parentId) return true;
			}
		}

		return false;
	});

	async function handleDeleteConversation(id: string) {
		const conversation = conversations().find((conv) => conv.id === id);
		if (conversation) {
			selectedConversation = conversation;
			deleteWithForks = false;
			showDeleteDialog = true;
		}
	}

	async function handleEditConversation(id: string) {
		const conversation = conversations().find((conv) => conv.id === id);
		if (conversation) {
			selectedConversation = conversation;
			editedName = conversation.name;
			showEditDialog = true;
		}
	}

	function handleConfirmDelete() {
		if (!selectedConversation) return;

		const stillExists = conversations().some((c) => c.id === selectedConversation.id);
		if (!stillExists) {
			showDeleteDialog = false;
			selectedConversation = null;
			return;
		}

		const convId = selectedConversation.id;
		const withForks = deleteWithForks;
		showDeleteDialog = false;
		selectedConversation = null;

		conversationsStore.deleteConversation(convId, { deleteWithForks: withForks });
	}

	function handleConfirmEdit() {
		if (!editedName.trim() || !selectedConversation) return;

		showEditDialog = false;

		conversationsStore.updateConversationName(selectedConversation.id, editedName);
		selectedConversation = null;
	}

	export function handleMobileSidebarItemClick() {
		if (sidebar.isMobile) {
			sidebar.toggle();
		}
	}

	export function activateSearchMode() {
		isSearchModeActive = true;
	}

	export function editActiveConversation() {
		if (currentChatId) {
			conversationsStore.editingConversationId = currentChatId;
		}
	}

	async function selectConversation(id: string) {
		if (isSearchModeActive) {
			isSearchModeActive = false;
			searchQuery = '';
		}

		await goto(`#/chat/${id}`);
	}

	function handleStopGeneration(id: string) {
		chatStore.stopGenerationForChat(id);
	}

	async function handleCreateFolder() {
		showNewFolderInput = true;
		newFolderName = '';
		newFolderDescription = '';
	}

	async function submitNewFolder() {
		if (!newFolderName.trim()) {
			showNewFolderInput = false;
			return;
		}
		await conversationsStore.createFolder(
			newFolderName.trim(),
			newFolderDescription.trim() || undefined
		);
		showNewFolderInput = false;
		newFolderName = '';
		newFolderDescription = '';
	}

	function handleDeleteFolder(id: string) {
		conversationsStore.deleteFolder(id);
	}

	function handleEditFolder(id: string) {
		conversationsStore.updateFolder(id, { name: 'New Folder Name' });
	}

	function openFolderMemory(folder: DatabaseFolder, convId: string) {
		selectedFolderForMemory = folder;
		selectedFolderConversationId = convId;
	}
</script>

<ScrollArea
	class="h-[100vh]"
	onclick={(e) => {
		if (!sidebar.isMobile && e.target === e.currentTarget) {
			sidebar.toggle();
		}
	}}
>
	<Sidebar.Header
		class="top-0 z-10 gap-4 bg-sidebar/50 p-4 pb-2 backdrop-blur-lg group-data-[collapsible=icon]:gap-2 group-data-[collapsible=icon]:p-2 md:sticky"
	>
		<div
			class="flex items-center justify-between gap-2 group-data-[collapsible=icon]:justify-center"
		>
			<a
				href="#/"
				onclick={handleMobileSidebarItemClick}
				class="hide-when-collapsed inline-flex items-center gap-1 px-2 text-xl font-semibold"
			>
				magic.cpp
			</a>
			<Button
				variant="ghost"
				size="icon"
				onclick={(e) => {
					e.stopPropagation();

					// If in search mode, deactivate it first
					if (isSearchModeActive) {
						isSearchModeActive = false;
						searchQuery = '';
					} else {
						const willBeOpen = sidebar.state === 'collapsed';
						sidebar.toggle();
						// Persist user's manual toggle preference
						settingsStore.updateConfig('alwaysShowSidebarOnDesktop', willBeOpen);
					}
				}}
				class="hidden shrink-0 md:inline-flex"
				title="Toggle Sidebar"
			>
				{#if sidebar.state === 'collapsed'}
					<PanelLeft />
				{:else}
					<PanelLeftClose />
				{/if}
			</Button>
		</div>

		<ChatSidebarActions
			{handleMobileSidebarItemClick}
			bind:isSearchModeActive
			bind:searchQuery
			onActivateSearch={() => {
				if (!sidebar.isMobile && sidebar.state === 'collapsed') {
					sidebar.setOpen(true);
				}
			}}
		/>
	</Sidebar.Header>

	{#if !isSearchModeActive && pinnedConversations.length > 0}
		<Sidebar.Group class="hide-when-collapsed p-0 px-4">
			<Sidebar.GroupLabel>
				<div class="flex items-center gap-1">
					<Pin class="h-3.5 w-3.5" />
					<span>Pinned</span>
				</div>
			</Sidebar.GroupLabel>
			<Sidebar.GroupContent>
				<Sidebar.Menu>
					{#each pinnedConversations as { conversation, depth } (conversation.id)}
						<Sidebar.MenuItem class="mb-1 p-0">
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
								onSelect={selectConversation}
								onEdit={handleEditConversation}
								onDelete={handleDeleteConversation}
								onStop={handleStopGeneration}
							/>
						</Sidebar.MenuItem>
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>
	{/if}

	{#if !isSearchModeActive}
		<Sidebar.Group class="hide-when-collapsed p-0 px-4">
			<Sidebar.GroupLabel>
				<div
					class="flex w-full cursor-pointer items-center justify-between select-none"
					onclick={() => (foldersExpanded = !foldersExpanded)}
					role="button"
					tabindex="0"
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							foldersExpanded = !foldersExpanded;
						}
					}}
				>
					<div class="flex items-center gap-1">
						{#if foldersExpanded}
							<ChevronDown class="h-3.5 w-3.5 text-muted-foreground" />
						{:else}
							<ChevronRight class="h-3.5 w-3.5 text-muted-foreground" />
						{/if}
						<span>Folders</span>
					</div>
					<Button
						variant="ghost"
						size="icon"
						class="h-5 w-5"
						onclick={(e) => {
							e.stopPropagation();
							handleCreateFolder();
						}}
					>
						<FolderPlus class="h-3 w-3 hover:text-foreground" />
					</Button>
				</div>
			</Sidebar.GroupLabel>
			{#if foldersExpanded}
				<Sidebar.GroupContent>
					<Sidebar.Menu>
						{#each conversationsStore.folders as folder (folder.id)}
							<Sidebar.MenuItem class="mb-1 p-0">
								<ChatSidebarFolderItem
									{folder}
									{handleMobileSidebarItemClick}
									onDelete={handleDeleteFolder}
									onEdit={handleEditFolder}
									onOpenMemory={openFolderMemory}
									onSelectConversation={selectConversation}
									onEditConversation={handleEditConversation}
									onDeleteConversation={handleDeleteConversation}
									onStopConversation={handleStopGeneration}
								/>
							</Sidebar.MenuItem>
						{/each}
						{#if showNewFolderInput}
							<Sidebar.MenuItem class="mb-2 p-0">
								<div class="rounded-lg border bg-card p-3 shadow-sm">
									<div class="mb-2 text-sm font-medium">New Folder</div>
									<Input
										class="mb-2 h-8 text-sm"
										placeholder="Folder name..."
										bind:value={newFolderName}
										onkeydown={(e) => {
											if (e.key === 'Enter') submitNewFolder();
											if (e.key === 'Escape') showNewFolderInput = false;
										}}
									/>
									<Input
										class="mb-2 h-8 text-sm"
										placeholder="Description (optional)..."
										bind:value={newFolderDescription}
										onkeydown={(e) => {
											if (e.key === 'Enter') submitNewFolder();
											if (e.key === 'Escape') showNewFolderInput = false;
										}}
									/>
									<div class="flex items-center justify-end gap-2">
										<Button
											variant="ghost"
											size="sm"
											class="h-7 text-xs"
											onclick={() => {
												showNewFolderInput = false;
												newFolderName = '';
												newFolderDescription = '';
											}}
										>
											Cancel
										</Button>
										<Button
											size="sm"
											class="h-7 text-xs"
											disabled={!newFolderName.trim()}
											onclick={submitNewFolder}
										>
											Save
										</Button>
									</div>
								</div>
							</Sidebar.MenuItem>
						{/if}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			{/if}
		</Sidebar.Group>
	{/if}

	<Sidebar.Group class="hide-when-collapsed mt-2 space-y-2 p-0 px-4">
		{#if (filteredConversations.length > 0 && isSearchModeActive) || !isSearchModeActive}
			<Sidebar.GroupLabel>
				<div
					class="flex w-full cursor-pointer items-center gap-1 select-none"
					onclick={() => (conversationsExpanded = !conversationsExpanded)}
					role="button"
					tabindex="0"
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							conversationsExpanded = !conversationsExpanded;
						}
					}}
				>
					{#if conversationsExpanded}
						<ChevronDown class="h-3.5 w-3.5 text-muted-foreground" />
					{:else}
						<ChevronRight class="h-3.5 w-3.5 text-muted-foreground" />
					{/if}
					{isSearchModeActive ? 'Search results' : 'Conversations'}
				</div>
			</Sidebar.GroupLabel>
		{/if}

		{#if conversationsExpanded || isSearchModeActive}
			<Sidebar.GroupContent>
				<Sidebar.Menu>
					{#each isSearchModeActive ? conversationTree : unfolderedConversations as { conversation, depth } (conversation.id)}
						<Sidebar.MenuItem class="mb-1 p-0">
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
								onSelect={selectConversation}
								onEdit={handleEditConversation}
								onDelete={handleDeleteConversation}
								onStop={handleStopGeneration}
							/>
						</Sidebar.MenuItem>
					{/each}

					{#if (isSearchModeActive ? conversationTree : unfolderedConversations).length === 0}
						<div class="px-2 py-4 text-center">
							<p class="mb-4 p-4 text-sm text-muted-foreground">
								{searchQuery.length > 0
									? `No conversations matching "${searchQuery}"`
									: isSearchModeActive
										? 'Start typing to see results'
										: 'No conversations yet'}
							</p>
						</div>
					{/if}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		{/if}
	</Sidebar.Group>
</ScrollArea>

<DialogConfirmation
	bind:open={showDeleteDialog}
	title="Delete Conversation"
	description={selectedConversation
		? `Are you sure you want to delete "${selectedConversationNamePreview}"? This action cannot be undone and will permanently remove all messages in this conversation.`
		: ''}
	confirmText="Delete"
	cancelText="Cancel"
	variant="destructive"
	icon={Trash2}
	onConfirm={handleConfirmDelete}
	onCancel={() => {
		showDeleteDialog = false;
		selectedConversation = null;
	}}
>
	{#if selectedConversationHasDescendants}
		<div class="flex items-center gap-2 py-2">
			<Checkbox id="delete-with-forks" bind:checked={deleteWithForks} />

			<Label for="delete-with-forks" class="text-sm">Also delete all forked conversations</Label>
		</div>
	{/if}
</DialogConfirmation>

<DialogConfirmation
	bind:open={showEditDialog}
	title="Edit Conversation Name"
	description=""
	confirmText="Save"
	cancelText="Cancel"
	icon={Pencil}
	onConfirm={handleConfirmEdit}
	onCancel={() => {
		showEditDialog = false;
		selectedConversation = null;
	}}
	onKeydown={(e) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			e.stopImmediatePropagation();
			handleConfirmEdit();
		}
	}}
>
	<Input
		class="text-foreground"
		placeholder="Enter a new name"
		type="text"
		bind:value={editedName}
	/>
</DialogConfirmation>

{#if selectedFolderForMemory}
	<FolderMemoryPopup
		folder={selectedFolderForMemory}
		conversationId={selectedFolderConversationId}
		onClose={() => {
			selectedFolderForMemory = null;
			selectedFolderConversationId = '';
		}}
	/>
{/if}
