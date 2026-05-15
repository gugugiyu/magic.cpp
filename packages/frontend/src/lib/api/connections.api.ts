import { apiFetch } from '$lib/utils/api-fetch';
import { routeUrl, RouteHandlers } from '$lib/utils/api-routes';

export interface HealthResponse {
	status: string;
	upstreams: Array<{
		id: string;
		label: string;
		type: string;
		health: string;
		models: number;
	}>;
}

export async function checkHealth(): Promise<HealthResponse> {
	return apiFetch<HealthResponse>(routeUrl(RouteHandlers.handleHealth));
}

export async function fetchProps(autoload = false): Promise<ApiLlamaCppServerProps> {
	const params: Record<string, string> = {};
	if (!autoload) {
		params.autoload = 'false';
	}
	return apiFetch<ApiLlamaCppServerProps>(routeUrl(RouteHandlers.handleProps, undefined, params));
}

export async function fetchPropsForModel(
	modelId: string,
	autoload = false
): Promise<ApiLlamaCppServerProps> {
	const params: Record<string, string> = { model: modelId };
	if (!autoload) {
		params.autoload = 'false';
	}
	return apiFetch<ApiLlamaCppServerProps>(routeUrl(RouteHandlers.handleProps, undefined, params));
}
