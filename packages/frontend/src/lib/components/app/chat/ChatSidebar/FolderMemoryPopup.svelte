<script lang="ts">
	import { X, Sparkles, Edit2, Save, FileText } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import Label from '$lib/components/ui/label/label.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { conversationsStore } from '$lib/stores/conversations.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { DatabaseService } from '$lib/services/database.service';

	interface Props {
		folder: DatabaseFolder;
		conversationId: string;
		onClose: () => void;
	}

	let { folder, conversationId: _conversationId, onClose }: Props = $props();

	let open = $state(true);
	let isEditing = $state(false);
	let editSummary = $state('');
	let isGenerating = $state(false);
	let memoryDisabled = $state(!(settingsStore.config.folderMemoryEnabled ?? true));

	function openEdit() {
		editSummary = folder.summary;
		isEditing = true;
	}

	function cancelEdit() {
		isEditing = false;
	}

	async function saveEdit() {
		await conversationsStore.updateFolder(folder.id, { summary: editSummary });
		isEditing = false;
	}

	async function autoGenerate() {
		isGenerating = true;
		isEditing = true;
		editSummary = '';
		try {
			const allConvs = conversationsStore.conversations.filter((c) => c.folderId === folder.id);
			if (allConvs.length === 0) {
				editSummary = 'No conversations yet to generate summary from.';
				return;
			}
			const messageArrays = await Promise.all(
				allConvs.map((c) => DatabaseService.getConversationMessages(c.id))
			);
			const messages = messageArrays
				.flat()
				.filter((m) => m.role === 'user' || m.role === 'assistant');
			if (messages.length === 0) {
				editSummary = 'No messages found in folder conversations.';
				return;
			}
			const prompt = `Summarize the key topics, decisions, and context from these conversations in 2-3 paragraphs. Focus on information that would be useful as memory for future conversations:\n\n${messages
				.slice(-20)
				.map((m) => `${m.role}: ${m.content}`)
				.join('\n\n')}`;

			const response = await fetch('/api/chat/completions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					messages: [{ role: 'user', content: prompt }],
					stream: false,
					max_tokens: 500
				})
			});
			const data = await response.json();
			editSummary = data.choices?.[0]?.message?.content ?? 'Failed to generate summary.';
			await conversationsStore.updateFolder(folder.id, { summary: editSummary });
		} catch (_e) {
			editSummary = 'Error generating summary.';
		} finally {
			isGenerating = false;
		}
	}

	function toggleMemoryDisabled() {
		memoryDisabled = !memoryDisabled;
		settingsStore.updateConfig('folderMemoryEnabled', !memoryDisabled);
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(o) => {
		if (!o) onClose();
	}}
>
	<Dialog.Content showCloseButton={false} class="max-w-lg">
		<div class="mb-4 flex items-center justify-between">
			<div class="flex items-center gap-2">
				<FileText class="h-5 w-5 text-muted-foreground" />
				<h2 class="text-lg font-semibold">Folder Memory: {folder.name}</h2>
			</div>
			<button class="rounded p-1 hover:bg-accent" onclick={onClose}>
				<X class="h-4 w-4" />
			</button>
		</div>

		{#if isEditing}
			<Textarea
				class="mb-4 min-h-[200px]"
				bind:value={editSummary}
				placeholder="Enter folder memory summary..."
			/>
			<div class="flex justify-end gap-2">
				<Button variant="outline" onclick={cancelEdit}>Cancel</Button>
				<Button onclick={saveEdit}>
					<Save class="mr-2 h-4 w-4" />
					Save
				</Button>
			</div>
		{:else}
			<div class="mb-4 rounded-md bg-muted p-4 text-sm whitespace-pre-wrap">
				{folder.summary || 'No memory summary yet.'}
			</div>
			<div class="flex flex-col gap-3">
				<div class="flex items-center gap-2">
					<Checkbox id="memory-toggle" checked={!memoryDisabled} onclick={toggleMemoryDisabled} />
					<Label for="memory-toggle" class="text-sm">Enable folder memory injection</Label>
				</div>
				<div class="flex gap-2">
					<Button variant="outline" onclick={openEdit}>
						<Edit2 class="mr-2 h-4 w-4" />
						Edit
					</Button>
					<Button onclick={autoGenerate} disabled={isGenerating}>
						<Sparkles class="mr-2 h-4 w-4" />
						{isGenerating ? 'Generating...' : 'Auto-generate'}
					</Button>
				</div>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
