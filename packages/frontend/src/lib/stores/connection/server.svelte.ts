import { ServerRole } from '$lib/enums';
import { ApiError } from '$lib/utils/api-fetch';
import { checkHealth, fetchProps } from '$lib/api/connections.api';
import { poolStatusStore } from './pool-status.svelte';

class ServerStore {
	props = $state<ApiLlamaCppServerProps | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	role = $state<ServerRole | null>(null);
	retryAttempt = $state(0);
	private fetchPromise: Promise<void> | null = null;

	private static readonly MAX_RETRIES = 2;
	private static readonly RETRY_BASE_DELAY_MS = 1000;

	private static readonly MAX_RECOVERY_RETRIES = 5;
	private static readonly RECOVERY_BASE_DELAY_MS = 10_000;
	private static readonly RECOVERY_MAX_DELAY_MS = 120_000;

	private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
	private recoveryAttempt = 0;

	get defaultParams(): ApiLlamaCppServerProps['default_generation_settings']['params'] | null {
		return this.props?.default_generation_settings?.params || null;
	}

	get contextSize(): number | null {
		const nCtx = this.props?.default_generation_settings?.n_ctx;

		return typeof nCtx === 'number' ? nCtx : null;
	}

	get webuiSettings(): Record<string, string | number | boolean> | undefined {
		return this.props?.webui_settings;
	}

	get isRouterMode(): boolean {
		return this.role === ServerRole.ROUTER;
	}

	get isModelMode(): boolean {
		return this.role === ServerRole.MODEL;
	}

	get isCompatibilityMode(): boolean {
		return this.error?.includes('does not support model metadata endpoint') ?? false;
	}

	/**
	 * Fetch server properties and health.
	 *
	 * @param silent - When true, skips loading state management so the UI
	 *   doesn't flash a loading splash. Error state is still updated so
	 *   connection loss is reflected. Intended for background polling.
	 */
	async fetch(silent = false): Promise<void> {
		if (!silent) {
			this.cancelRecovery();
			this.loading = true;
			this.error = null;
			this.retryAttempt = 0;
		}

		if (this.fetchPromise) return this.fetchPromise;

		const fetchPromise = (async () => {
			try {
				const result = await this.executeFetch();
				this.applyResult(result);
			} catch (error) {
				this.error = this.getErrorMessage(error);
				console.error('Error fetching server properties:', error);
				if (!silent) {
					this.startRecovery();
				}
			} finally {
				if (!silent) {
					this.loading = false;
				}
				this.fetchPromise = null;
			}
		})();

		this.fetchPromise = fetchPromise;
		await fetchPromise;
	}

	/**
	 * Execute the core fetch sequence without touching loading/error state.
	 */
	private async executeFetch(): Promise<
		{ type: 'compat' } | { type: 'props'; props: ApiLlamaCppServerProps }
	> {
		const isOpenAIOnly = await this.quickHealthCheck();

		if (isOpenAIOnly) {
			return { type: 'compat' };
		}

		const props = await this.fetchWithRetry();
		return { type: 'props', props };
	}

	/**
	 * Apply a successful fetch result to store state and cancel any pending recovery.
	 */
	private applyResult(
		result: { type: 'compat' } | { type: 'props'; props: ApiLlamaCppServerProps }
	): void {
		if (result.type === 'compat') {
			this.props = null;
			this.error =
				'Server does not support model metadata endpoint (/props) — running in compatibility mode';
			this.role = ServerRole.MODEL;
		} else {
			this.props = result.props;
			this.error = null;
			this.detectRole(result.props);
		}
		this.cancelRecovery();
	}

	// ─── Silent background recovery ────────────────────────────────────────

	private startRecovery(): void {
		this.cancelRecovery();
		this.recoveryAttempt = 0;
		this.scheduleRecovery();
	}

	private cancelRecovery(): void {
		if (this.recoveryTimer) {
			clearTimeout(this.recoveryTimer);
			this.recoveryTimer = null;
		}
		this.recoveryAttempt = 0;
	}

	private scheduleRecovery(): void {
		if (this.recoveryAttempt >= ServerStore.MAX_RECOVERY_RETRIES) return;

		const baseDelay = Math.min(
			ServerStore.RECOVERY_BASE_DELAY_MS * 2 ** this.recoveryAttempt,
			ServerStore.RECOVERY_MAX_DELAY_MS
		);
		const jitter = Math.random() * 0.5 * baseDelay;
		const delay = baseDelay + jitter;

		this.recoveryTimer = setTimeout(async () => {
			this.recoveryTimer = null;
			this.recoveryAttempt++;

			if (this.fetchPromise) {
				this.scheduleRecovery();
				return;
			}

			try {
				const result = await this.executeFetch();
				this.applyResult(result);
			} catch {
				this.scheduleRecovery();
			} finally {
				this.fetchPromise = null;
			}
		}, delay);
	}

	// ─── Health & Props fetching ────────────────────────────────────────────

	/**
	 * Lightweight health check to determine whether /props is needed.
	 * Always updates poolStatusStore when a response is received (even non-ok),
	 * so the pool badge reflects the latest known state.
	 */
	private async quickHealthCheck(): Promise<boolean> {
		try {
			const data = await checkHealth();
			poolStatusStore.updateFromHealth(data);

			if (data.upstreams?.length > 0 && data.upstreams.every((u) => u.type === 'openai')) {
				return true;
			}
			return false;
		} catch {
			poolStatusStore.clear();
			return false;
		}
	}

	/**
	 * Fetch /props with exponential backoff retry for transient errors.
	 * Skips retry for 404/401/403 (permanent errors).
	 */
	private async fetchWithRetry(): Promise<ApiLlamaCppServerProps> {
		let lastError: unknown;

		for (let attempt = 0; attempt <= ServerStore.MAX_RETRIES; attempt++) {
			this.retryAttempt = attempt;
			try {
				const props = await fetchProps();

				if (!this.isValidPropsShape(props)) {
					throw new Error('Server response is not a recognized llama.cpp /props shape');
				}

				return props;
			} catch (error) {
				lastError = error;

				const isRetryable = !this.isPermanentError(error);
				if (!isRetryable || attempt === ServerStore.MAX_RETRIES) {
					throw error;
				}

				const baseDelay = ServerStore.RETRY_BASE_DELAY_MS * 2 ** attempt;
				const jitter = Math.random() * 0.5 * baseDelay;
				await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
			}
		}

		throw lastError;
	}

	private isValidPropsShape(props: unknown): props is ApiLlamaCppServerProps {
		if (!props || typeof props !== 'object') return false;
		const obj = props as Record<string, unknown>;
		if (!('model_path' in obj) && !('default_generation_settings' in obj)) return false;
		if ('default_generation_settings' in obj) {
			const dgs = obj.default_generation_settings;
			if (!dgs || typeof dgs !== 'object') return false;
			if (
				!('params' in (dgs as Record<string, unknown>)) &&
				!('temperature' in (dgs as Record<string, unknown>))
			)
				return false;
		}
		return true;
	}

	private isPermanentError(error: unknown): boolean {
		if (error instanceof ApiError) {
			return error.status === 404 || error.status === 401 || error.status === 403;
		}
		if (error instanceof Error) {
			const message = error.message || '';
			if (message.includes('404')) return true;
			if (message.includes('401') || message.includes('403')) return true;
		}
		return false;
	}

	private getErrorMessage(error: unknown): string {
		if (error instanceof ApiError) {
			switch (error.status) {
				case 404:
					return 'Server not found: Upstream not found';
				case 403:
				case 401:
					return 'Access denied — check API key and permissions';
				case 503:
					return 'Server temporarily unavailable';
				case 500:
					return 'Server error — check server logs for details';
			}
		}

		if (error instanceof Error) {
			const message = error.message || '';

			if (error.name === 'TypeError' && message.includes('fetch')) {
				return 'Cannot reach server — check that llama.cpp is running and the URL is correct';
			} else if (message.includes('ECONNREFUSED')) {
				return 'Connection refused — server may be offline or on a different port';
			} else if (message.includes('ENOTFOUND')) {
				return 'Server address not found — check the server URL configuration';
			} else if (message.includes('ETIMEDOUT') || message.includes('Request timed out')) {
				return 'Request timed out — server may be overloaded or unreachable';
			} else if (message.includes('not a recognized llama.cpp /props shape')) {
				return 'Server returned unexpected response — expected llama.cpp format';
			}
		}

		return 'Failed to connect to server';
	}

	clear(): void {
		this.cancelRecovery();
		this.props = null;
		this.error = null;
		this.loading = false;
		this.role = null;
		this.retryAttempt = 0;
		this.fetchPromise = null;
	}

	private detectRole(props: ApiLlamaCppServerProps): void {
		const newRole = props?.role === ServerRole.ROUTER ? ServerRole.ROUTER : ServerRole.MODEL;
		if (this.role !== newRole) {
			this.role = newRole;
			console.info(`Server running in ${newRole === ServerRole.ROUTER ? 'ROUTER' : 'MODEL'} mode`);
		}
	}
}

export const serverStore = new ServerStore();

export const serverProps = () => serverStore.props;
export const serverLoading = () => serverStore.loading;
export const serverError = () => serverStore.error;
export const serverRole = () => serverStore.role;
export const serverRetryAttempt = () => serverStore.retryAttempt;
export const isCompatibilityMode = () => serverStore.isCompatibilityMode;
export const defaultParams = () => serverStore.defaultParams;
export const contextSize = () => serverStore.contextSize;
export const isRouterMode = () => serverStore.isRouterMode;
export const isModelMode = () => serverStore.isModelMode;
