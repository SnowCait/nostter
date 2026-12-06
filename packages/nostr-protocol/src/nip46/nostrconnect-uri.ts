import type { NostrConnectParams } from 'nostr-tools/nip46';
import { isHex32 } from 'nostr-tools/utils';

export type { NostrConnectParams } from 'nostr-tools/nip46';

export function parseNostrConnectURI(uri: string): NostrConnectParams | undefined {
	try {
		const url = new URL(uri);
		const secret = url.searchParams.get('secret');
		const relays = url.searchParams.getAll('relay');
		if (
			url.protocol !== 'nostrconnect:' ||
			!isHex32(url.host) ||
			url.username ||
			url.password ||
			(url.pathname && url.pathname !== '/') ||
			url.hash ||
			!secret ||
			!relays.length ||
			relays.some((relay) => {
				const parsed = new URL(relay);
				return (
					(parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') ||
					parsed.username ||
					parsed.password ||
					parsed.hash
				);
			})
		) {
			return undefined;
		}

		const { name, url: website, image } = Object.fromEntries(url.searchParams);
		const perms = url.searchParams.get('perms');
		return {
			clientPubkey: url.hostname,
			relays,
			secret,
			...(name !== undefined && { name }),
			...(website !== undefined && { url: website }),
			...(image !== undefined && { image }),
			...(perms !== null && { perms: perms.split(',') })
		};
	} catch {
		return undefined;
	}
}
