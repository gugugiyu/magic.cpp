import { SvelteMap } from 'svelte/reactivity';
import type { DatabaseMessageExtra } from '$lib/types';

interface QueueItem {
	content: string;
	extras?: DatabaseMessageExtra[];
	mode: 'followup' | 'steering';
}

export class ChatQueueManager {
	private messageQueues = new SvelteMap<string, QueueItem[]>();
	private steeringRequests = new SvelteMap<
		string,
		{ content: string; extras?: DatabaseMessageExtra[] }
	>();

	enqueue(
		convId: string,
		content: string,
		extras?: DatabaseMessageExtra[],
		mode: 'followup' | 'steering' = 'followup'
	): void {
		const q = this.messageQueues.get(convId) || [];
		q.push({ content, extras, mode });
		this.messageQueues.set(convId, q);
	}

	dequeue(convId: string): QueueItem | undefined {
		const q = this.messageQueues.get(convId);
		if (!q || q.length === 0) return undefined;
		const item = q.shift()!;
		if (q.length === 0) this.messageQueues.delete(convId);
		return item;
	}

	peek(convId: string): QueueItem | undefined {
		const q = this.messageQueues.get(convId);
		return q?.[0];
	}

	hasItems(convId: string): boolean {
		return (this.messageQueues.get(convId)?.length || 0) > 0;
	}

	getLength(convId: string): number {
		return this.messageQueues.get(convId)?.length || 0;
	}

	hasSteeringRequest(convId: string): boolean {
		return this.steeringRequests.has(convId);
	}

	getSteeringRequest(
		convId: string
	): { content: string; extras?: DatabaseMessageExtra[] } | undefined {
		return this.steeringRequests.get(convId);
	}

	setSteeringRequest(convId: string, content: string, extras?: DatabaseMessageExtra[]): void {
		this.steeringRequests.set(convId, { content, extras });
	}

	clearSteeringRequest(convId: string): void {
		this.steeringRequests.delete(convId);
	}

	cleanupConversationState(convId: string): void {
		this.messageQueues.delete(convId);
		this.steeringRequests.delete(convId);
	}
}
