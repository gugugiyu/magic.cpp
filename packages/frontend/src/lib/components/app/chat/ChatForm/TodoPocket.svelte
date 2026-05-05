<script lang="ts">
	import { todoStore } from '$lib/stores/todos.svelte';
	import { slide, fade } from 'svelte/transition';
	import { Trash2, ChevronDown, ChevronUp, List } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import type { TodoItem } from '@shared/types';

	interface Props {
		convId: string;
		open?: boolean;
	}

	let { convId, open = true }: Props = $props();

	$effect(() => {
		if (convId) todoStore.loadTodos(convId);
	});

	let todos = $derived(todoStore.getTodos(convId));
	let completed = $derived(todos.filter((t) => t.done).length);
	let total = $derived(todos.length);
	let progress = $derived(total > 0 ? completed / total : 0);
	let firstUndoneIndex = $derived(todos.findIndex((t) => !t.done));

	let editingIndex = $state<number | null>(null);
	let editingText = $state('');
	let editInputRef: HTMLInputElement | undefined = $state(undefined);
	let isExpanded = $derived(false);

	function startEdit(i: number, text: string) {
		editingIndex = i;
		editingText = text;
		requestAnimationFrame(() => editInputRef?.focus());
	}

	function commitEdit() {
		if (editingIndex !== null && convId) {
			const trimmed = editingText.trim();
			if (trimmed) {
				todoStore.editTodo(convId, editingIndex, trimmed);
			}
		}
		editingIndex = null;
		editingText = '';
	}

	function cancelEdit() {
		editingIndex = null;
		editingText = '';
	}

	function handleEditKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			commitEdit();
		} else if (e.key === 'Escape') {
			cancelEdit();
		}
	}

	function handleDelete(e: MouseEvent, index: number) {
		e.stopPropagation();
		if (convId) {
			todoStore.deleteTodo(convId, index);
		}
	}

	function getRevolverItems() {
		if (todos.length === 0) return [];

		const activeIndex = firstUndoneIndex !== -1 ? firstUndoneIndex : todos.length - 1;
		const result: { item: TodoItem; index: number; position: 'before' | 'active' | 'after' }[] = [];

		for (let i = activeIndex - 2; i <= activeIndex + 2; i++) {
			if (i >= 0 && i < todos.length) {
				let position: 'before' | 'active' | 'after' = 'after';
				if (i < activeIndex) position = 'before';
				else if (i === activeIndex) position = 'active';
				result.push({ item: todos[i], index: i, position });
			}
		}

		return result;
	}

	let revolverItems = $derived(getRevolverItems());
</script>

{#if open && total > 0}
	<div
		class="border-b border-border/40 px-5 pt-2 pb-0"
		transition:slide={{ duration: 200, axis: 'y' }}
	>
		<div class="flex items-start gap-3">
			<!-- Circular progress -->
			<div class="relative shrink-0 pt-0.5">
				<svg class="h-8 w-8 -rotate-90" viewBox="0 0 36 36">
					<circle
						cx="18"
						cy="18"
						r="15.9155"
						fill="none"
						stroke="currentColor"
						stroke-width="3"
						class="text-border/60"
					/>
					<circle
						cx="18"
						cy="18"
						r="15.9155"
						fill="none"
						stroke="currentColor"
						stroke-width="3"
						stroke-dasharray={`${progress * 100} 100`}
						stroke-linecap="round"
						class="text-primary transition-all duration-500"
					/>
				</svg>
				<span
					class="absolute inset-0 flex items-center justify-center text-[10px] font-semibold tabular-nums"
				>
					{completed}/{total}
				</span>
			</div>

			<!-- Todo list -->
			<div class="flex min-w-0 flex-1 flex-col gap-1 pb-2">
				{#if isExpanded}
					<!-- Expanded view: show all todos -->
					<ul class="flex flex-col gap-1">
						{#each todos as todo, i (i)}
							{@const isDone = todo.done}
							{@const isCurrent = i === firstUndoneIndex}
							{@const isUpcoming = !isDone && !isCurrent}
							<li class="group text-sm leading-relaxed">
								{#if editingIndex === i}
									<input
										bind:this={editInputRef}
										bind:value={editingText}
										onkeydown={handleEditKeydown}
										onblur={commitEdit}
										class="w-full rounded-md bg-transparent px-1 py-0.5 text-sm ring-1 ring-primary/50 outline-none ring-inset"
									/>
								{:else}
									<div class="flex items-center gap-2">
										<button
											type="button"
											class="cursor-pointer text-left {isDone
												? 'line-through opacity-40'
												: ''} {isCurrent ? 'font-medium text-foreground' : ''} {isUpcoming
												? 'text-muted-foreground'
												: ''}"
											onclick={() => startEdit(i, todo.text)}
											title="Click to edit"
										>
											{todo.text}
										</button>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											class="ml-auto h-6 w-6 p-0 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
											aria-label="Delete todo"
											onclick={(e) => handleDelete(e, i)}
										>
											<Trash2 class="h-3.5 w-3.5" />
										</Button>
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<!-- Revolver view: show active + 2 before + 2 after -->
					<ul class="flex flex-col gap-1">
						{#each revolverItems as { item, index, position }, _i (index)}
							{@const isDone = item.done}
							{@const isCurrent = index === firstUndoneIndex}
							<li
								class="group flex items-center gap-2 text-sm leading-relaxed transition-all duration-300 {position ===
								'before'
									? '-translate-y-0.5 opacity-40'
									: position === 'active'
										? 'translate-y-0 opacity-100'
										: 'translate-y-0.5 opacity-40'}"
								transition:fade={{ duration: 200 }}
							>
								{#if editingIndex === index}
									<input
										bind:this={editInputRef}
										bind:value={editingText}
										onkeydown={handleEditKeydown}
										onblur={commitEdit}
										class="w-full rounded-md bg-transparent px-1 py-0.5 text-sm ring-1 ring-primary/50 outline-none ring-inset"
									/>
								{:else}
									<button
										type="button"
										class="cursor-pointer text-left {isDone ? 'line-through' : ''} {isCurrent
											? 'font-medium text-primary'
											: position === 'before'
												? 'text-muted-foreground'
												: 'text-muted-foreground'}"
										onclick={() => startEdit(index, item.text)}
										title="Click to edit"
									>
										{item.text}
									</button>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										class="ml-auto h-6 w-6 p-0 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
										aria-label="Delete todo"
										onclick={(e) => handleDelete(e, index)}
									>
										<Trash2 class="h-3.5 w-3.5" />
									</Button>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<!-- Expand/Collapse toggle -->
			<Button
				type="button"
				variant="ghost"
				size="icon-sm"
				class="h-6 w-6 shrink-0 p-0 text-muted-foreground hover:text-foreground"
				aria-label={isExpanded ? 'Collapse to revolver view' : 'Expand all todos'}
				title={isExpanded ? 'Collapse' : 'Expand all'}
				onclick={() => (isExpanded = !isExpanded)}
			>
				{#if isExpanded}
					<ChevronDown class="h-4 w-4" />
				{:else if total > 5}
					<List class="h-4 w-4" />
				{:else}
					<ChevronUp class="h-4 w-4" />
				{/if}
			</Button>
		</div>
	</div>
{/if}
