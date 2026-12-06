import { validateEventTemplate } from '@nostter/nostr-protocol';
import { isHex32 } from 'nostr-tools/utils';
import { parseJson } from './parse-json.js';
import type { Signer } from './signer.js';

export async function executeSignerMethod(signer: Signer, method: string, params: string[]) {
	try {
		switch (method) {
			case 'ping':
			case 'get_public_key':
				if (params.length !== 0) {
					return { error: 'Invalid params.' };
				}
				return { result: method === 'ping' ? 'pong' : await signer.getPublicKey() };
			case 'sign_event': {
				const template = params.length === 1 ? parseJson(params[0]) : undefined;
				if (!validateEventTemplate(template)) {
					return { error: 'Invalid params.' };
				}
				const { kind, content, tags, created_at } = template;
				const event = await signer.signEvent({ kind, content, tags, created_at });
				return { result: JSON.stringify(event) };
			}
			case 'nip04_encrypt':
			case 'nip04_decrypt':
			case 'nip44_encrypt':
			case 'nip44_decrypt': {
				const encryption = method.startsWith('nip04_') ? signer.nip04 : signer.nip44;
				if (!encryption) {
					return { error: 'Unsupported method.' };
				}
				const [peer, payload] = params;
				if (params.length !== 2 || !isHex32(peer)) {
					return { error: 'Invalid params.' };
				}
				const result = method.endsWith('_encrypt')
					? await encryption.encrypt(peer, payload)
					: await encryption.decrypt(peer, payload);
				return { result };
			}
			default:
				return { error: 'Unsupported method.' };
		}
	} catch {
		return { error: 'Signer operation failed.' };
	}
}
