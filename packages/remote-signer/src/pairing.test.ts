import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { type EventPacket, NoopSigner, RxNostr, RxRelays, type Publication } from 'rx-nostr';
import { Subject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { type ClientSession, RemoteSigner } from './index.js';

const preferred = 'wss://preferred.example';
const extra = 'wss://extra.example';
const alice = 'a'.repeat(64);
const bob = 'b'.repeat(64);

function setup(sessions?: ClientSession[]) {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const rxNostr = new RxNostr();
	const requests = new Subject<EventPacket>();
	const forward = vi.spyOn(rxNostr, 'forward').mockReturnValue(requests);
	const publication = {
		waitFor: vi.fn(async () => {}),
		cancel: vi.fn(),
		subscribe: vi.fn()
	};
	const publish = vi
		.spyOn(rxNostr, 'publish')
		.mockReturnValue(publication as unknown as Publication);
	const communicationSigner = {
		getPublicKey: vi.fn(async () => pubkey),
		signEvent: vi.fn(async (template: Parameters<typeof finalizeEvent>[0]) =>
			finalizeEvent(template, key)
		),
		nip44: {
			encrypt: vi.fn(async (_pubkey: string, plaintext: string) => plaintext),
			decrypt: vi.fn(async (_pubkey: string, ciphertext: string) => ciphertext)
		}
	};
	const signer = { ...communicationSigner, getPublicKey: vi.fn(async () => bob) };
	const onSessionsChange = vi.fn<(snapshot: ClientSession[]) => void>();
	const onError = vi.fn();
	const server = new RemoteSigner({
		relays: [preferred],
		signer,
		communicationSigner,
		rxNostr,
		sessions,
		onSessionsChange,
		onError
	});
	const emit = (client: string, body: unknown, eventId = crypto.randomUUID()) => {
		requests.next({
			type: 'EVENT',
			from: preferred,
			event: {
				id: eventId,
				pubkey: client,
				kind: 24133,
				created_at: 0,
				tags: [['p', pubkey]],
				content: JSON.stringify(body),
				sig: ''
			}
		});
	};
	const response = async (id: string) => {
		await vi.waitFor(() =>
			expect(
				publish.mock.calls.some(([, event]) => JSON.parse(event.content ?? '').id === id)
			).toBe(true)
		);
		const call = publish.mock.calls.find(
			([, event]) => JSON.parse(event.content ?? '').id === id
		);
		return JSON.parse(call![1].content!);
	};
	const relayUrls = () => (forward.mock.calls[0][0] as RxRelays).toArray();
	cleanup.push(() => {
		server.dispose();
		rxNostr.dispose();
	});
	return {
		server,
		forward,
		publish,
		publication,
		pubkey,
		communicationSigner,
		onSessionsChange,
		onError,
		emit,
		response,
		relayUrls
	};
}

const cleanup: (() => void)[] = [];
afterEach(() => {
	for (const dispose of cleanup.splice(0)) {
		dispose();
	}
});

function invitation(pubkey: string, relay = extra) {
	return `nostrconnect://${pubkey}?${new URLSearchParams({ relay, secret: 'challenge', name: 'Client' })}`;
}

it('pairs clients independently and consumes each bunker secret at most once', async () => {
	const { server, pubkey, emit, response, onSessionsChange } = setup();
	expect(() => server.createBunkerUrl()).toThrow('not running');
	await server.start();

	const first = new URL(server.createBunkerUrl());
	const second = new URL(server.createBunkerUrl());
	const third = new URL(server.createBunkerUrl());
	const secret = first.searchParams.get('secret');
	expect(first.hostname).toBe(pubkey);
	expect(first.searchParams.getAll('relay')).toEqual([preferred]);
	expect(second.searchParams.get('secret')).not.toBe(secret);
	expect(server.revokeBunkerUrl(second.href)).toBe(true);
	expect(server.revokeBunkerUrl(second.href)).toBe(false);

	emit(alice, {
		id: 'first',
		method: 'connect',
		params: [pubkey, secret, 'ignored', '{"name":"Alice"}']
	});
	emit(bob, { id: 'race', method: 'connect', params: [pubkey, secret] });
	expect(await response('first')).toEqual({ id: 'first', result: 'ack' });
	expect(await response('race')).toMatchObject({ error: 'Unauthorized.' });
	emit(bob, {
		id: 'revoked-secret',
		method: 'connect',
		params: [pubkey, second.searchParams.get('secret')]
	});
	expect(await response('revoked-secret')).toMatchObject({ error: 'Unauthorized.' });

	const unused = third.searchParams.get('secret');
	emit(alice, { id: 'reconnect', method: 'connect', params: [pubkey, unused] });
	expect(await response('reconnect')).toEqual({ id: 'reconnect', result: 'ack' });
	expect(onSessionsChange).toHaveBeenCalledOnce();
	emit(bob, { id: 'second', method: 'connect', params: [pubkey, unused] });
	expect(await response('second')).toEqual({ id: 'second', result: 'ack' });
	expect(server.getSessions()).toEqual([
		{ pubkey: alice, relays: [preferred], metadata: { name: 'Alice' } },
		{ pubkey: bob, relays: [preferred] }
	]);

	expect(server.revoke(alice)).toBe(true);
	expect(server.revoke(alice)).toBe(false);
	emit(alice, { id: 'revoked-client', method: 'connect', params: [pubkey, secret] });
	expect(await response('revoked-client')).toMatchObject({ error: 'Unauthorized.' });
	emit(alice, {
		id: 'new-pairing',
		method: 'connect',
		params: [pubkey, new URL(server.createBunkerUrl()).searchParams.get('secret')]
	});
	expect(await response('new-pairing')).toMatchObject({ result: 'ack' });
	expect(server.getSessions().map((session) => session.pubkey)).toEqual([bob, alice]);
});

it('restores detached sessions and updates the same subscription for client invitations', async () => {
	const restored = { pubkey: alice, relays: [extra], metadata: { name: 'Alice' } };
	const { server, relayUrls, forward, publish, publication, pubkey, onSessionsChange } = setup([
		restored
	]);
	restored.relays.length = 0;
	restored.metadata.name = 'external mutation';
	await server.start();
	expect(relayUrls()).toEqual([preferred, extra]);
	expect(server.getSessions()[0].metadata?.name).toBe('Alice');
	expect(onSessionsChange).not.toHaveBeenCalled();

	await expect(server.connect(invitation(bob, 'https://invalid.example'))).rejects.toThrow(
		'Invalid nostrconnect URL'
	);
	expect(publish).not.toHaveBeenCalled();
	await server.connect(invitation(bob));
	const [destinations, event, options] = publish.mock.calls[0];
	expect(destinations).toEqual([extra]);
	expect(event).toMatchObject({ pubkey, kind: 24133, tags: [['p', bob]] });
	expect(JSON.parse(event.content!)).toMatchObject({ result: 'challenge' });
	expect(options?.signer).toBeInstanceOf(NoopSigner);
	expect(publication.waitFor).toHaveBeenCalledWith('any');

	const snapshot = onSessionsChange.mock.calls[0][0];
	snapshot[1].relays.length = 0;
	snapshot[1].metadata!.name = 'external mutation';
	expect(server.getSessions()[1]).toMatchObject({
		relays: [extra],
		metadata: { name: 'Client' }
	});
	server.revoke(alice);
	expect(relayUrls()).toEqual([preferred, extra]);
	server.revoke(bob);
	expect(relayUrls()).toEqual([preferred]);
	expect(forward).toHaveBeenCalledOnce();
	server.dispose();
	expect(publication.cancel).toHaveBeenCalledOnce();
	expect((forward.mock.calls[0][0] as RxRelays).disposed).toBe(true);
});

it('deduplicates across relay changes and responds only to identifiable requests', async () => {
	const { server, pubkey, communicationSigner, emit, response, publish } = setup();
	await server.start();
	const secret = new URL(server.createBunkerUrl()).searchParams.get('secret');
	emit(alice, { id: 'wrong', method: 'connect', params: [bob, secret] });
	expect(await response('wrong')).toMatchObject({ error: 'Invalid connect destination.' });
	const connect = { id: 'accepted', method: 'connect', params: [pubkey, secret] };
	emit(alice, connect, 'duplicate');
	expect(await response('accepted')).toMatchObject({ result: 'ack' });
	await server.connect(invitation(bob));
	emit(alice, connect, 'duplicate');
	emit(alice, { method: 'connect' });
	emit(alice, { id: 'invalid', method: 'connect', params: [123] });
	emit(alice, { id: 'unsupported', method: 'ping', params: [] });
	expect(await response('invalid')).toMatchObject({ error: 'Invalid request.' });
	expect(await response('unsupported')).toMatchObject({ error: 'Unsupported method.' });
	expect(communicationSigner.nip44.decrypt).toHaveBeenCalledTimes(5);
	expect(publish).toHaveBeenCalledTimes(5);
});

it('keeps sessions when notification and publication fail', async () => {
	const { server, publication, onError, onSessionsChange } = setup();
	onSessionsChange.mockImplementation(() => {
		throw new Error('private persistence error');
	});
	publication.waitFor.mockRejectedValue(new Error('private relay error'));
	await server.start();
	await expect(server.connect(invitation(alice))).rejects.toThrow(
		/^Remote signer failed to send the connection response\.$/
	);
	expect(server.getSessions()).toHaveLength(1);
	expect(onError).toHaveBeenCalledExactlyOnceWith(
		new Error('Remote signer session notification failed.')
	);
});

it('keeps a bunker session and its consumed secret when the response fails', async () => {
	const { server, pubkey, emit, response, publication, onError } = setup();
	publication.waitFor.mockRejectedValueOnce(new Error('private relay error'));
	await server.start();
	const secret = new URL(server.createBunkerUrl()).searchParams.get('secret');
	emit(alice, { id: 'failed', method: 'connect', params: [pubkey, secret] });

	await vi.waitFor(() =>
		expect(onError).toHaveBeenCalledExactlyOnceWith(
			new Error('Remote signer request processing failed.')
		)
	);
	expect(server.getSessions().map((session) => session.pubkey)).toEqual([alice]);

	emit(bob, { id: 'consumed', method: 'connect', params: [pubkey, secret] });
	expect(await response('consumed')).toMatchObject({ error: 'Unauthorized.' });
});

it('suppresses session changes and sending after disposal during decryption', async () => {
	const { server, pubkey, communicationSigner, emit, publish, onSessionsChange, onError } =
		setup();
	const pending = Promise.withResolvers<string>();
	communicationSigner.nip44.decrypt.mockReturnValueOnce(pending.promise);
	await server.start();
	const secret = new URL(server.createBunkerUrl()).searchParams.get('secret');
	const request = { id: 'late', method: 'connect', params: [pubkey, secret] };
	emit(alice, request);
	server.dispose();
	pending.resolve(JSON.stringify(request));
	await pending.promise;
	expect(onSessionsChange).not.toHaveBeenCalled();
	expect(publish).not.toHaveBeenCalled();
	expect(onError).not.toHaveBeenCalled();
});

it('passes only verified events addressed to the communication key to the signer', async () => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const connected = Promise.withResolvers<RelaySocket>();
	class RelaySocket {
		readyState = 0;
		onopen: (() => void) | null = null;
		onmessage: ((event: { data: string }) => void) | null = null;
		onerror = null;
		onclose: ((event: { code: number; reason: string; wasClean: boolean }) => void) | null =
			null;
		send = vi.fn<(message: string) => void>();

		constructor() {
			connected.resolve(this);
		}

		close() {
			this.readyState = 3;
			this.onclose?.({ code: 1000, reason: '', wasClean: true });
		}
	}
	const rxNostr = new RxNostr({
		WebSocket: RelaySocket,
		skipFetchNip11: true,
		verifier: { verifyEvent: async (event) => verifyEvent(event) },
		defaultOptions: { req: { skipValidateFilterMatching: true } }
	});
	const decrypt = vi.fn(async () => '{}');
	const communicationSigner = {
		getPublicKey: async () => pubkey,
		signEvent: vi.fn(),
		nip44: { encrypt: vi.fn(), decrypt }
	};
	const signer = {
		...communicationSigner,
		nip44: { ...communicationSigner.nip44, decrypt: vi.fn() }
	};
	const server = new RemoteSigner({ relays: [preferred], rxNostr, signer, communicationSigner });
	cleanup.push(() => {
		server.dispose();
		rxNostr.dispose();
	});
	await server.start();
	const socket = await connected.promise;
	socket.readyState = 1;
	socket.onopen?.();
	await vi.waitFor(() => expect(socket.send).toHaveBeenCalled());
	const [type, subId] = JSON.parse(socket.send.mock.calls[0][0]);
	expect(type).toBe('REQ');

	const clientKey = generateSecretKey();
	const template = {
		kind: 24133,
		created_at: Math.floor(Date.now() / 1000),
		tags: [['p', pubkey]],
		content: 'valid'
	};
	const valid = finalizeEvent(template, clientKey);
	const wrongDestination = finalizeEvent({ ...template, tags: [['p', bob]] }, clientKey);
	for (const event of [{ ...valid, sig: '0'.repeat(128) }, wrongDestination, valid]) {
		socket.onmessage?.({ data: JSON.stringify(['EVENT', subId, event]) });
	}
	await vi.waitFor(() => expect(decrypt).toHaveBeenCalledExactlyOnceWith(valid.pubkey, 'valid'));
	expect(signer.nip44.decrypt).not.toHaveBeenCalled();
});
