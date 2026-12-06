import type { ClientMetadata } from 'nostr-tools/nip46';

export type { ClientMetadata } from 'nostr-tools/nip46';

export function parseNip46ClientMetadata(json: string): ClientMetadata | undefined {
	let value: unknown;
	try {
		value = JSON.parse(json);
	} catch {
		return undefined;
	}

	if (!value || typeof value !== 'object') {
		return;
	}
	const metadata: ClientMetadata = {};
	for (const key of ['name', 'url', 'image'] as const) {
		const field: unknown = (value as Record<string, unknown>)[key];
		if (typeof field === 'string') {
			metadata[key] = field;
		}
	}
	return Object.keys(metadata).length ? metadata : undefined;
}
