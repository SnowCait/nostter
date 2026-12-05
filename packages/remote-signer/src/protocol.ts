import type { ClientMetadata, ClientSession } from './index.js';

export function parseClientInvitation(input: string): { session: ClientSession; secret: string } {
	const url = URL.parse(input);
	const secret = url?.searchParams.get('secret');
	const relays = url?.searchParams.getAll('relay');
	if (
		url?.protocol !== 'nostrconnect:' ||
		!/^[0-9a-f]{64}$/.test(url.host) ||
		url.username ||
		url.password ||
		(url.pathname && url.pathname !== '/') ||
		url.hash ||
		!secret ||
		!relays?.length ||
		relays.some((relay) => {
			const parsed = URL.parse(relay);
			return (
				(parsed?.protocol !== 'ws:' && parsed?.protocol !== 'wss:') ||
				parsed.username ||
				parsed.password ||
				parsed.hash
			);
		})
	) {
		throw new Error('Invalid nostrconnect URL.');
	}

	const metadata = clientMetadata(Object.fromEntries(url.searchParams));
	return { session: { pubkey: url.hostname, relays, ...(metadata && { metadata }) }, secret };
}

export function parseJson(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

export function clientMetadata(value: unknown): ClientMetadata | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return;
	}
	const metadata: ClientMetadata = {};
	for (const key of ['name', 'url', 'image'] as const) {
		if (key in value) {
			const field: unknown = (value as Record<string, unknown>)[key];
			if (typeof field === 'string') {
				metadata[key] = field;
			}
		}
	}
	return Object.keys(metadata).length ? metadata : undefined;
}
