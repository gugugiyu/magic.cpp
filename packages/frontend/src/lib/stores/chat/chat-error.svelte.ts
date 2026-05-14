import type { ErrorDialogState } from '$lib/types/chat';
import { ErrorDialogType } from '$lib/enums';
import { ApiError } from '$lib/utils';

export class ChatErrorHandler {
	errorDialogState = $state<ErrorDialogState | null>(null);

	showErrorDialog(state: ErrorDialogState | null): void {
		this.errorDialogState = state;
	}

	dismissErrorDialog(): void {
		this.errorDialogState = null;
	}

	resolveErrorDialogState(error: unknown): ErrorDialogState {
		if (error instanceof ApiError) {
			switch (error.status) {
				case 401:
					return {
						type: ErrorDialogType.UNAUTHORIZED,
						message: error.message,
						contextInfo: error.contextInfo
					};
				case 429:
					return {
						type: ErrorDialogType.RATE_LIMIT,
						message: error.message,
						retryAfter: error.retryAfter,
						contextInfo: error.contextInfo
					};
				case 413:
					return {
						type: ErrorDialogType.PAYLOAD_TOO_LARGE,
						message: error.message,
						contextInfo: error.contextInfo
					};
				default:
					return {
						type: ErrorDialogType.SERVER,
						message: `${error.status}: ${error.message}`,
						contextInfo: error.contextInfo
					};
			}
		}

		if (error instanceof Error) {
			if (error.name === 'TimeoutError') {
				return {
					type: ErrorDialogType.TIMEOUT,
					message: error.message
				};
			}
			const contextInfo = (
				error as Error & {
					contextInfo?: { n_prompt_tokens: number; n_ctx: number };
				}
			).contextInfo;
			return {
				type: ErrorDialogType.SERVER,
				message: error.message,
				contextInfo
			};
		}

		return {
			type: ErrorDialogType.SERVER,
			message: 'Unknown error'
		};
	}
}
