import type { ModelModalities } from '$lib/types/models';

function hasModality(modalities: unknown[], name: string): boolean {
	return Array.isArray(modalities) && modalities.includes(name);
}

function tryArchitectureObject(data: Record<string, unknown>): ModelModalities | undefined {
	const arch = data.architecture as Record<string, unknown> | undefined;
	if (!arch || typeof arch !== 'object') return undefined;

	const inputMods = arch.input_modalities;
	if (Array.isArray(inputMods)) {
		return {
			vision: hasModality(inputMods, 'image'),
			audio: hasModality(inputMods, 'audio'),
			video: hasModality(inputMods, 'video')
		};
	}

	if (typeof arch.modality === 'string') {
		const inputPart = arch.modality.split('->')[0] ?? '';
		const parts = inputPart.split('+');
		return {
			vision: parts.includes('image'),
			audio: parts.includes('audio'),
			video: parts.includes('video')
		};
	}

	return undefined;
}

function tryCapabilitiesObject(data: Record<string, unknown>): ModelModalities | undefined {
	const caps = data.capabilities as Record<string, unknown> | undefined;
	if (!caps || typeof caps !== 'object') return undefined;

	const input = caps.input;
	if (input && typeof input === 'object' && !Array.isArray(input)) {
		const inputObj = input as Record<string, unknown>;
		return {
			vision: inputObj.image === true,
			audio: inputObj.audio === true,
			video: inputObj.video === true
		};
	}

	if (Array.isArray(input)) {
		return {
			vision: hasModality(input, 'image'),
			audio: hasModality(input, 'audio'),
			video: hasModality(input, 'video')
		};
	}

	return undefined;
}

function tryTopLevelModalitiesArray(data: Record<string, unknown>): ModelModalities | undefined {
	const modalities = data.modalities;
	if (!Array.isArray(modalities)) return undefined;
	return {
		vision: hasModality(modalities, 'image'),
		audio: hasModality(modalities, 'audio'),
		video: hasModality(modalities, 'video')
	};
}

function tryLegacyCapabilitiesArray(data: Record<string, unknown>): ModelModalities | undefined {
	const caps = data.capabilities;
	if (!Array.isArray(caps)) return undefined;
	return {
		vision: hasModality(caps, 'image'),
		audio: hasModality(caps, 'audio'),
		video: hasModality(caps, 'video')
	};
}

export function parseModelModalities(data: unknown): ModelModalities | undefined {
	if (!data || typeof data !== 'object') return undefined;

	const d = data as Record<string, unknown>;
	const handlers = [
		tryArchitectureObject,
		tryCapabilitiesObject,
		tryTopLevelModalitiesArray,
		tryLegacyCapabilitiesArray
	];

	for (const handler of handlers) {
		const result = handler(d);
		if (result) return result;
	}

	return undefined;
}
