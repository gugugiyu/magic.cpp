import { SERVER_ENDPOINT_LOCALSTORAGE_KEY } from '$lib/constants';
import { persisted } from '$lib/stores/persisted.svelte';

export interface ServerEndpointConfig {
	baseUrl: string;
	isDefault: boolean;
}

const DEFAULT_BASE_URL = 'http://localhost:8080';

const DEFAULT_CONFIG: ServerEndpointConfig = {
	baseUrl: DEFAULT_BASE_URL,
	isDefault: true
};

const endpointPersisted = persisted<ServerEndpointConfig>(
	SERVER_ENDPOINT_LOCALSTORAGE_KEY,
	DEFAULT_CONFIG
);

class ServerEndpointStore {
	get config(): ServerEndpointConfig {
		const stored = endpointPersisted.value;
		if (stored.baseUrl && typeof stored.isDefault === 'boolean') {
			return stored;
		}
		return DEFAULT_CONFIG;
	}

	getBaseUrl(): string {
		return this.config.baseUrl;
	}

	isDefault(): boolean {
		return this.config.isDefault;
	}

	setBaseUrl(url: string): void {
		if (!url || url.trim().length === 0) {
			return;
		}

		endpointPersisted.value = {
			baseUrl: url.trim(),
			isDefault: false
		};
	}

	setDefault(): void {
		endpointPersisted.value = DEFAULT_CONFIG;
	}

	reset(): void {
		endpointPersisted.value = DEFAULT_CONFIG;
	}
}

export const serverEndpointStore = new ServerEndpointStore();

export const serverEndpointConfig = () => serverEndpointStore.config;
export const isUsingDefaultEndpoint = () => serverEndpointStore.isDefault();
export const getServerBaseUrl = () => serverEndpointStore.getBaseUrl();
