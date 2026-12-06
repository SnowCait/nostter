import { createNostrConnectURI } from 'nostr-tools/nip46';
import { expect, it } from 'vitest';
import { parseNostrConnectURI } from '../index.js';

const params = {
	clientPubkey: 'a'.repeat(64),
	relays: ['wss://relay.example'],
	secret: 'pairing secret'
};

it('parses a generated URI with relay order, duplicates, metadata, and opaque permissions', () => {
	const invitation = {
		...params,
		relays: ['wss://Relay.example', 'ws://localhost:8080/path', 'wss://Relay.example'],
		name: 'Example Client',
		url: 'https://client.example',
		image: 'https://client.example/icon.png',
		perms: ['sign_event:1', 'unknown_permission']
	};
	expect(parseNostrConnectURI(createNostrConnectURI(invitation) + '&unknown=ignored')).toEqual(
		invitation
	);
});

it('accepts an invitation with only required parameters and a trailing slash', () => {
	const uri = createNostrConnectURI(params).replace('?', '/?');
	expect(parseNostrConnectURI(uri)).toEqual(params);
});

it.each([
	['missing relay', { relays: [] }],
	['empty secret', { secret: '' }],
	['short public key', { clientPubkey: 'a'.repeat(63) }],
	['non-hex public key', { clientPubkey: 'g'.repeat(64) }],
	['public key with port', { clientPubkey: params.clientPubkey + ':80' }],
	['relay URL without a scheme', { relays: ['relay.example'] }],
	['non-WebSocket relay', { relays: ['https://relay.example'] }],
	['relay credentials', { relays: ['wss://user:password@relay.example'] }],
	['relay fragment', { relays: ['wss://relay.example/#fragment'] }],
	['invalid second relay', { relays: [...params.relays, 'wss://[invalid]'] }]
])('rejects an invitation with %s', (_label, overrides) => {
	expect(
		parseNostrConnectURI(createNostrConnectURI({ ...params, ...overrides }))
	).toBeUndefined();
});

it.each([
	'not a URL',
	createNostrConnectURI(params).replace('nostrconnect:', 'https:'),
	createNostrConnectURI(params).replace('://', '://user:password@'),
	createNostrConnectURI(params).replace('?', '/path?'),
	createNostrConnectURI(params) + '#fragment',
	createNostrConnectURI(params).split('&secret=')[0]
])('rejects invalid invitation %s', (uri) => {
	expect(parseNostrConnectURI(uri)).toBeUndefined();
});
