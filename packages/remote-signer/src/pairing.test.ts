import { createNostrConnectURI } from 'nostr-tools/nip46';
import {
	type Event,
	finalizeEvent,
	generateSecretKey,
	getPublicKey,
	verifyEvent
} from 'nostr-tools/pure';
import {
	type EventPacket,
	NoopSigner,
	type OkPacket,
	RxNostr,
	RxRelays,
	type Publication
} from 'rx-nostr';
import { Subject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { type ClientSession, RemoteSigner, type Signer } from './index.js';

const preferred = 'wss://preferred.example';
const extra = 'wss://extra.example';
const backup = 'wss://backup.example';
const alice = 'a'.repeat(64);
const bob = 'b'.repeat(64);

function setup(sessions?: ClientSession[], relays = [preferred], nip04?: Signer['nip04']) {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const userKey = generateSecretKey();
	const userPubkey = getPublicKey(userKey);
	const rxNostr = new RxNostr({ defaultOptions: { publish: { weak: true } } });
	const requests = new Subject<EventPacket>();
	const forward = vi.spyOn(rxNostr, 'forward').mockReturnValue(requests);
	const publicationOutcome = vi.fn<
		() => 'all-accepted' | 'all-failed' | 'partially-accepted' | 'operation-error'
	>(() => 'all-accepted');
	const publicationDelay = vi.fn<() => Promise<void> | undefined>();
	const publications: ReturnType<typeof createPublication>[] = [];
	function createPublication(event: Event) {
		const packets = new Subject<OkPacket>();
		const outcome = publicationOutcome();
		const cancellation = Promise.withResolvers<void>();
		return {
			event: Promise.resolve(event),
			waitFor: vi.fn<Publication['waitFor']>(async () => {
				const delay = publicationDelay();
				if (delay) {
					await Promise.race([
						delay,
						cancellation.promise.then(() => {
							throw new Error('Publication cancelled');
						})
					]);
				}
				if (outcome === 'operation-error') {
					const error = new Error('Publication failed');
					packets.error(error);
					throw error;
				}
				if (outcome !== 'partially-accepted') {
					packets.complete();
				}
				if (outcome === 'all-failed') {
					throw new Error('All relay sends failed');
				}
			}),
			cancel: vi.fn(() => {
				cancellation.resolve();
				packets.complete();
			}),
			subscribe: packets.subscribe.bind(packets)
		};
	}
	const publish = vi.spyOn(rxNostr, 'publish').mockImplementation((_relays, event) => {
		const publication = createPublication(event as Event);
		publications.push(publication);
		return publication;
	});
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
	const signer = {
		getPublicKey: vi.fn(async () => userPubkey),
		signEvent: vi.fn<Signer['signEvent']>(async (event) =>
			finalizeEvent({ ...event }, userKey)
		),
		nip04,
		nip44: { encrypt: vi.fn(), decrypt: vi.fn() }
	};
	const onSessionsChange = vi.fn<(snapshot: ClientSession[]) => void>();
	const onError = vi.fn();
	const onRequestReceived = vi.fn();
	const onResponseAccepted = vi.fn();
	const server = new RemoteSigner({
		relays,
		signer,
		communicationSigner,
		rxNostr,
		sessions,
		onSessionsChange,
		onRequestReceived,
		onResponseAccepted,
		onError
	});
	const emit = (
		client: string,
		body: unknown,
		eventId = crypto.randomUUID(),
		from: EventPacket['from'] = preferred
	) => {
		requests.next({
			type: 'EVENT',
			from,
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
	const responseCall = async (id: string) => {
		await vi.waitFor(() =>
			expect(
				publish.mock.calls.some(([, event]) => JSON.parse(event.content ?? '').id === id)
			).toBe(true)
		);
		const call = publish.mock.calls.find(
			([, event]) => JSON.parse(event.content ?? '').id === id
		);
		return call!;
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
		publications,
		publicationOutcome,
		publicationDelay,
		pubkey,
		userPubkey,
		communicationSigner,
		signer,
		onSessionsChange,
		onRequestReceived,
		onResponseAccepted,
		onError,
		emit,
		response: async (id: string) => JSON.parse((await responseCall(id))[1].content!),
		responseCall,
		relayUrls
	};
}

const cleanup: (() => void)[] = [];
afterEach(() => {
	for (const dispose of cleanup.splice(0)) {
		dispose();
	}
});

function invitation(pubkey: string, ...relays: string[]) {
	return createNostrConnectURI({
		clientPubkey: pubkey,
		relays: relays.length ? relays : [extra],
		secret: 'challenge',
		name: 'Client'
	});
}

it('pairs clients independently and consumes each bunker secret at most once', async () => {
	const relays = [preferred, extra];
	const { server, pubkey, emit, response, responseCall, onSessionsChange } = setup(
		undefined,
		relays
	);
	expect(() => server.createBunkerUrl()).toThrow('not running');
	await server.start();

	const first = new URL(server.createBunkerUrl());
	const second = new URL(server.createBunkerUrl());
	const third = new URL(server.createBunkerUrl());
	const secret = first.searchParams.get('secret');
	expect(first.hostname).toBe(pubkey);
	expect(first.searchParams.getAll('relay')).toEqual(relays);
	expect(second.searchParams.get('secret')).not.toBe(secret);
	expect(server.revokeBunkerUrl('not a URL')).toBe(false);
	expect(server.revokeBunkerUrl(second.href)).toBe(true);
	expect(server.revokeBunkerUrl(second.href)).toBe(false);

	emit(alice, {
		id: 'first',
		method: 'connect',
		params: [pubkey, secret, 'ignored', '{"name":"Alice"}']
	});
	emit(bob, { id: 'race', method: 'connect', params: [pubkey, secret] }, undefined, extra);
	expect(await response('first')).toEqual({ id: 'first', result: 'ack' });
	expect((await responseCall('first'))[0]).toEqual(relays);
	expect(await response('race')).toMatchObject({ error: 'Unauthorized.' });
	expect((await responseCall('race'))[0]).toEqual([extra]);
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
		{ pubkey: alice, relays, metadata: { name: 'Alice' } },
		{ pubkey: bob, relays }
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
	const {
		server,
		relayUrls,
		forward,
		publish,
		publications,
		pubkey,
		onSessionsChange,
		onResponseAccepted,
		onRequestReceived
	} = setup([restored]);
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
	await server.connect(invitation(bob, extra, backup));
	const [destinations, event, options] = publish.mock.calls[0];
	expect(destinations).toEqual([extra, backup]);
	expect(event).toMatchObject({ pubkey, kind: 24133, tags: [['p', bob]] });
	expect(JSON.parse(event.content!)).toMatchObject({ result: 'challenge' });
	expect(options?.signer).toBeInstanceOf(NoopSigner);
	expect(options).toMatchObject({ weak: false, linger: 0 });
	expect(publications[0].waitFor).toHaveBeenCalledWith('any');
	expect(onResponseAccepted).toHaveBeenCalledExactlyOnceWith(event.id, bob, undefined);
	expect(onRequestReceived).not.toHaveBeenCalled();

	const snapshot = onSessionsChange.mock.calls[0][0];
	snapshot[1].relays.length = 0;
	snapshot[1].metadata!.name = 'external mutation';
	expect(server.getSessions()[1]).toMatchObject({
		relays: [extra, backup],
		metadata: { name: 'Client' }
	});
	server.revoke(alice);
	expect(relayUrls()).toEqual([preferred, extra, backup]);
	server.revoke(bob);
	expect(relayUrls()).toEqual([preferred]);
	expect(forward).toHaveBeenCalledOnce();
	server.dispose();
	expect((forward.mock.calls[0][0] as RxRelays).disposed).toBe(true);
});

it('deduplicates across relay changes and responds only to identifiable requests', async () => {
	const { server, pubkey, communicationSigner, emit, response, publish, onRequestReceived } =
		setup();
	await server.start();
	const secret = new URL(server.createBunkerUrl()).searchParams.get('secret');
	emit(alice, { id: 'wrong', method: 'connect', params: [bob, secret] });
	expect(await response('wrong')).toMatchObject({ error: 'Invalid connect destination.' });
	const connect = { id: 'accepted', method: 'connect', params: [pubkey, secret] };
	emit(alice, connect, 'duplicate');
	expect(await response('accepted')).toMatchObject({ result: 'ack' });
	await server.connect(invitation(bob));
	emit(alice, connect, 'duplicate');
	emit(alice, { method: 'connect' }, 'missing-id');
	emit(alice, { id: 'invalid', method: 'connect', params: [123] });
	emit(alice, { id: 'unsupported', method: 'unsupported', params: [] });
	expect(await response('invalid')).toMatchObject({ error: 'Invalid request.' });
	expect(await response('unsupported')).toMatchObject({ error: 'Unsupported method.' });
	expect(communicationSigner.nip44.decrypt).toHaveBeenCalledTimes(5);
	expect(onRequestReceived.mock.calls.some(([eventId]) => eventId === 'missing-id')).toBe(false);
	expect(publish).toHaveBeenCalledTimes(5);
});

it('reports diagnostic observer exceptions without interrupting request handling', async () => {
	const {
		server,
		emit,
		response,
		communicationSigner,
		onRequestReceived,
		onResponseAccepted,
		onError
	} = setup([{ pubkey: alice, relays: [extra] }]);
	onRequestReceived.mockImplementationOnce(() => {
		throw new Error('private request observer error');
	});
	onResponseAccepted.mockImplementationOnce(() => {
		throw new Error('private response observer error');
	});
	await server.start();
	emit(alice, { id: 'invalid', method: 123 }, 'invalid-event-id');
	expect(await response('invalid')).toEqual({ id: 'invalid', error: 'Invalid request.' });
	expect(onRequestReceived).toHaveBeenCalledExactlyOnceWith('invalid-event-id', alice, undefined);
	await vi.waitFor(() =>
		expect(onError.mock.calls).toEqual([
			[new Error('Remote signer request notification failed.')],
			[new Error('Remote signer response notification failed.')]
		])
	);

	communicationSigner.nip44.decrypt.mockRejectedValueOnce(new Error('private decryption error'));
	emit(alice, { id: 'encrypted' });
	await vi.waitFor(() =>
		expect(onError).toHaveBeenLastCalledWith(
			new Error('Remote signer request processing failed.')
		)
	);
	expect(onRequestReceived).toHaveBeenCalledOnce();
	expect(onResponseAccepted).toHaveBeenCalledOnce();
});

it('stops processing when the request notification disposes the server', async () => {
	const { server, signer, communicationSigner, emit, publish, onRequestReceived, onError } =
		setup([{ pubkey: alice, relays: [extra] }]);
	onRequestReceived.mockImplementation(() => server.dispose());
	await server.start();
	emit(alice, { id: 'sign', method: 'sign_event', params: [JSON.stringify(template)] });
	await vi.waitFor(() => expect(onRequestReceived).toHaveBeenCalledOnce());
	expect(signer.signEvent).not.toHaveBeenCalled();
	expect(communicationSigner.nip44.encrypt).not.toHaveBeenCalled();
	expect(publish).not.toHaveBeenCalled();
	expect(onError).not.toHaveBeenCalled();
});

it('keeps sessions when notification and publication fail', async () => {
	const { server, publicationOutcome, onError, onSessionsChange } = setup();
	onSessionsChange.mockImplementation(() => {
		throw new Error('private persistence error');
	});
	publicationOutcome.mockReturnValueOnce('all-failed');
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
	const { server, pubkey, emit, response, publicationOutcome, onError, onResponseAccepted } =
		setup();
	publicationOutcome.mockReturnValueOnce('all-failed');
	await server.start();
	const secret = new URL(server.createBunkerUrl()).searchParams.get('secret');
	emit(alice, { id: 'failed', method: 'connect', params: [pubkey, secret] });

	await vi.waitFor(() =>
		expect(onError).toHaveBeenCalledExactlyOnceWith(
			new Error('Remote signer request processing failed.')
		)
	);
	expect(server.getSessions().map((session) => session.pubkey)).toEqual([alice]);
	expect(onResponseAccepted).not.toHaveBeenCalled();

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
		getPublicKey: vi.fn(),
		signEvent: vi.fn(),
		nip44: { encrypt: vi.fn(), decrypt: vi.fn() }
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

it('replies through the communication signer and the authorized relays after revocation', async () => {
	const relays = [extra, backup];
	const { server, pubkey, emit, responseCall, communicationSigner, signer } = setup([
		{ pubkey: alice, relays }
	]);
	const encrypted = Promise.withResolvers<string>();
	communicationSigner.nip44.encrypt.mockReturnValueOnce(encrypted.promise);
	await server.start();

	const request = { id: 'in-flight', method: 'connect', params: [pubkey] };
	emit(alice, request);
	await vi.waitFor(() =>
		expect(communicationSigner.nip44.encrypt).toHaveBeenCalledExactlyOnceWith(
			alice,
			JSON.stringify({ id: request.id, result: 'ack' })
		)
	);
	expect(server.revoke(alice)).toBe(true);
	encrypted.resolve(JSON.stringify({ id: request.id, result: 'ack' }));

	const [destinations, event] = await responseCall(request.id);
	expect(destinations).toEqual(relays);
	expect(event.pubkey).toBe(pubkey);
	expect(communicationSigner.nip44.decrypt).toHaveBeenCalledExactlyOnceWith(
		alice,
		JSON.stringify(request)
	);
	expect(communicationSigner.signEvent).toHaveBeenCalledOnce();
	expect(signer.nip44.decrypt).not.toHaveBeenCalled();
	expect(signer.nip44.encrypt).not.toHaveBeenCalled();
	expect(signer.signEvent).not.toHaveBeenCalled();
});

it('cancels only publications whose relay sends are still active on disposal', async () => {
	const { server, publications, publicationOutcome } = setup();
	await server.start();

	publicationOutcome
		.mockReturnValueOnce('partially-accepted')
		.mockReturnValueOnce('partially-accepted');
	await server.connect(invitation(alice, extra, backup));
	await server.connect(invitation(bob, extra, backup));

	await server.connect(invitation(alice));

	publicationOutcome.mockReturnValueOnce('operation-error');
	await expect(server.connect(invitation(bob))).rejects.toThrow(
		'failed to send the connection response'
	);

	const [activeAlice, activeBob, completed, failed] = publications;
	server.dispose();
	expect(activeAlice.cancel).toHaveBeenCalledOnce();
	expect(activeBob.cancel).toHaveBeenCalledOnce();
	expect(completed.cancel).not.toHaveBeenCalled();
	expect(failed.cancel).not.toHaveBeenCalled();
});

it('handles authorized ping and public key requests using the user identity', async () => {
	const { server, signer, userPubkey, emit, response } = setup([
		{ pubkey: alice, relays: [extra] }
	]);
	await server.start();
	emit(alice, { id: 'ping', method: 'ping', params: [] });
	expect(await response('ping')).toEqual({ id: 'ping', result: 'pong' });
	expect(signer.getPublicKey).not.toHaveBeenCalled();

	emit(alice, { id: 'key', method: 'get_public_key', params: [] });
	expect(await response('key')).toEqual({ id: 'key', result: userPubkey });
	expect(signer.getPublicKey).toHaveBeenCalledOnce();
});

const template = { kind: 1, content: 'message', tags: [['t', 'example']], created_at: 0 };

it('passes only event template fields to the user signer and signs the reply with the communication key', async () => {
	const { server, signer, pubkey, userPubkey, emit, responseCall, onRequestReceived } = setup([
		{ pubkey: alice, relays: [extra] }
	]);
	await server.start();
	emit(
		alice,
		{
			id: 'sign',
			method: 'sign_event',
			params: [JSON.stringify({ ...template, pubkey: alice, id: 'ignored', sig: 'ignored' })]
		},
		'sign-event-id'
	);
	const [relays, reply] = await responseCall('sign');
	expect(signer.signEvent).toHaveBeenCalledExactlyOnceWith(template);
	expect(onRequestReceived).toHaveBeenCalledExactlyOnceWith('sign-event-id', alice, 'sign_event');
	expect(onRequestReceived).toHaveBeenCalledBefore(signer.signEvent);
	expect(relays).toEqual([extra]);
	expect(reply.pubkey).toBe(pubkey);
	const response = JSON.parse(reply.content!);
	expect(response.id).toBe('sign');
	const signed = JSON.parse(response.result);
	expect(signed.pubkey).toBe(userPubkey);
	expect(verifyEvent(signed)).toBe(true);
});

it.each([
	['nip04_encrypt', 'nip04', 'encrypt', ''],
	['nip04_decrypt', 'nip04', 'decrypt', 'ciphertext'],
	['nip44_encrypt', 'nip44', 'encrypt', ''],
	['nip44_decrypt', 'nip44', 'decrypt', 'ciphertext']
] as const)('delegates %s to the user signer', async (method, nip, operation, payload) => {
	const nip04 = { encrypt: vi.fn(), decrypt: vi.fn() };
	const { server, signer, emit, response } = setup(
		[{ pubkey: alice, relays: [extra] }],
		undefined,
		nip04
	);
	const backend = nip === 'nip04' ? nip04 : signer.nip44;
	backend[operation].mockResolvedValueOnce('backend result');
	await server.start();
	emit(alice, { id: 'crypto', method, params: [bob, payload] });
	expect(await response('crypto')).toEqual({ id: 'crypto', result: 'backend result' });
	expect(backend[operation]).toHaveBeenCalledExactlyOnceWith(bob, payload);
});

it.each([
	['ping', ['extra']],
	['get_public_key', ['extra']],
	['sign_event', []],
	['sign_event', ['{']],
	['sign_event', ['{"kind":1}']],
	['sign_event', [JSON.stringify(template), 'extra']],
	['nip44_encrypt', [bob]],
	['nip44_decrypt', [bob, 'ciphertext', 'extra']],
	['nip44_decrypt', ['invalid key', 'ciphertext']],
	['nip44_encrypt', [bob, 123]]
])('rejects invalid params for %s (%j)', async (method, params) => {
	const { server, signer, emit, response } = setup([{ pubkey: alice, relays: [extra] }]);
	await server.start();
	emit(alice, { id: 'invalid', method, params });
	expect(await response('invalid')).toEqual({ id: 'invalid', error: 'Invalid params.' });
	expect(signer.getPublicKey).not.toHaveBeenCalled();
	expect(signer.signEvent).not.toHaveBeenCalled();
	expect(signer.nip44.encrypt).not.toHaveBeenCalled();
	expect(signer.nip44.decrypt).not.toHaveBeenCalled();
});

it('rejects unauthorized signing and encryption requests on the incoming relay', async () => {
	const { server, signer, emit, response, responseCall } = setup();
	await server.start();
	emit(
		alice,
		{ id: 'sign', method: 'sign_event', params: [JSON.stringify(template)] },
		undefined,
		extra
	);
	emit(
		alice,
		{ id: 'encrypt', method: 'nip44_encrypt', params: [bob, 'secret'] },
		undefined,
		extra
	);
	expect(await response('sign')).toEqual({ id: 'sign', error: 'Unauthorized.' });
	expect(await response('encrypt')).toEqual({ id: 'encrypt', error: 'Unauthorized.' });
	expect((await responseCall('sign'))[0]).toEqual([extra]);
	expect(signer.signEvent).not.toHaveBeenCalled();
	expect(signer.nip44.encrypt).not.toHaveBeenCalled();
});

it.each(['nip04_encrypt', 'nip04_decrypt'])(
	'rejects %s when the user signer lacks NIP-04',
	async (method) => {
		const { server, emit, response } = setup([{ pubkey: alice, relays: [extra] }]);
		await server.start();
		emit(alice, { id: 'nip04', method, params: [bob, 'message'] });
		expect(await response('nip04')).toEqual({ id: 'nip04', error: 'Unsupported method.' });
	}
);

it('returns a sanitized signer failure without reporting a background error', async () => {
	const { server, signer, emit, response, onError } = setup([{ pubkey: alice, relays: [extra] }]);
	signer.nip44.encrypt.mockRejectedValueOnce(new Error('sensitive plaintext'));
	await server.start();
	emit(alice, { id: 'failed', method: 'nip44_encrypt', params: [bob, 'sensitive plaintext'] });
	expect(await response('failed')).toEqual({ id: 'failed', error: 'Signer operation failed.' });
	expect(onError).not.toHaveBeenCalled();
});

it.each(['revoke', 'dispose'] as const)(
	'handles %s while a user signer operation is pending',
	async (action) => {
		const { server, signer, emit, responseCall, publish, communicationSigner, onError } = setup(
			[{ pubkey: alice, relays: [extra, backup] }]
		);
		const pending = Promise.withResolvers<string>();
		signer.nip44.decrypt.mockReturnValueOnce(pending.promise);
		await server.start();
		emit(alice, { id: 'pending', method: 'nip44_decrypt', params: [bob, 'ciphertext'] });
		await vi.waitFor(() =>
			expect(signer.nip44.decrypt).toHaveBeenCalledWith(bob, 'ciphertext')
		);

		if (action === 'revoke') {
			expect(server.revoke(alice)).toBe(true);
			pending.resolve('plaintext');
			const [destinations, reply] = await responseCall('pending');
			expect(destinations).toEqual([extra, backup]);
			expect(JSON.parse(reply.content!)).toEqual({ id: 'pending', result: 'plaintext' });
		} else {
			server.dispose();
			pending.resolve('plaintext');
			await new Promise<void>((resolve) => setImmediate(resolve));
			expect(communicationSigner.nip44.encrypt).not.toHaveBeenCalled();
			expect(publish).not.toHaveBeenCalled();
			expect(onError).not.toHaveBeenCalled();
		}
	}
);

it('switches after relay acceptance and retains relays needed by other sessions', async () => {
	const destination = 'wss://Preferred.example/';
	const metadata = { name: 'Alice' };
	const {
		server,
		emit,
		responseCall,
		relayUrls,
		onSessionsChange,
		publicationDelay,
		publications,
		onResponseAccepted
	} = setup(
		[
			{ pubkey: alice, relays: [extra, backup], metadata },
			{ pubkey: bob, relays: [backup] }
		],
		[destination]
	);
	const acceptance = Promise.withResolvers<void>();
	publicationDelay.mockReturnValueOnce(acceptance.promise);
	await server.start();
	emit(alice, { id: 'switch', method: 'switch_relays', params: [] }, 'switch-event-id');
	const [relays, event] = await responseCall('switch');
	expect(relays).toEqual([extra, backup]);
	expect(JSON.parse(event.content!)).toEqual({
		id: 'switch',
		result: JSON.stringify([destination])
	});
	expect(publications[0].waitFor).toHaveBeenCalledExactlyOnceWith('any');
	expect(server.getSessions()[0].relays).toEqual([extra, backup]);
	expect(relayUrls()).toEqual([preferred, extra, backup]);
	expect(onSessionsChange).not.toHaveBeenCalled();
	expect(onResponseAccepted).not.toHaveBeenCalled();

	acceptance.resolve();
	await vi.waitFor(() =>
		expect(onSessionsChange).toHaveBeenCalledExactlyOnceWith([
			{ pubkey: alice, relays: [destination], metadata },
			{ pubkey: bob, relays: [backup] }
		])
	);
	expect(relayUrls()).toEqual([preferred, backup]);
	expect(onResponseAccepted).toHaveBeenCalledExactlyOnceWith(event.id, alice, 'switch-event-id');
});

it.each([
	[preferred, backup],
	[backup, 'wss://Preferred.example/', backup]
])('leaves equivalent relay sets unchanged (%s, %s)', async (...relays) => {
	const session = { pubkey: alice, relays };
	const { server, emit, response, onSessionsChange } = setup([session], [preferred, backup]);
	await server.start();
	emit(alice, { id: 'same', method: 'switch_relays', params: [] });
	expect(await response('same')).toEqual({ id: 'same', result: 'null' });
	expect(server.getSessions()).toEqual([session]);
	expect(onSessionsChange).not.toHaveBeenCalled();
});

it('keeps the old session when the switch response fails', async () => {
	const session = { pubkey: alice, relays: [extra] };
	const { server, emit, publicationOutcome, onError, onSessionsChange, relayUrls } = setup([
		session
	]);
	publicationOutcome.mockReturnValueOnce('all-failed');
	await server.start();
	emit(alice, { id: 'failed-switch', method: 'switch_relays', params: [] });
	await vi.waitFor(() =>
		expect(onError).toHaveBeenCalledExactlyOnceWith(
			new Error('Remote signer request processing failed.')
		)
	);
	expect(server.getSessions()).toEqual([session]);
	expect(relayUrls()).toEqual([preferred, extra]);
	expect(onSessionsChange).not.toHaveBeenCalled();
});

it('rejects unauthorized clients and nonempty switch parameters', async () => {
	const session = { pubkey: alice, relays: [extra] };
	const { server, emit, response, onSessionsChange } = setup([session]);
	await server.start();
	emit(bob, { id: 'unauthorized-switch', method: 'switch_relays', params: [] });
	expect(await response('unauthorized-switch')).toEqual({
		id: 'unauthorized-switch',
		error: 'Unauthorized.'
	});
	emit(alice, { id: 'invalid-switch', method: 'switch_relays', params: [preferred] });
	expect(await response('invalid-switch')).toEqual({
		id: 'invalid-switch',
		error: 'Invalid params.'
	});
	expect(server.getSessions()).toEqual([session]);
	expect(onSessionsChange).not.toHaveBeenCalled();
});

it.each(
	(['switch_relays', 'logout'] as const).flatMap((method) =>
		(['revoke', 're-pair', 'dispose'] as const).map((action) => [method, action] as const)
	)
)('does not apply a pending %s after %s', async (method, action) => {
	const {
		server,
		emit,
		responseCall,
		publicationDelay,
		publications,
		onSessionsChange,
		onError
	} = setup([{ pubkey: alice, relays: [extra] }]);
	const acceptance = Promise.withResolvers<void>();
	publicationDelay.mockReturnValueOnce(acceptance.promise);
	await server.start();
	emit(alice, { id: 'pending', method, params: [] });
	await responseCall('pending');

	if (action === 'dispose') {
		const publication = publications[0];
		const pending = publication.waitFor.mock.results[0].value;
		server.dispose();
		expect(publication.cancel).toHaveBeenCalledOnce();
		await expect(pending).rejects.toThrow('Publication cancelled');
	} else if (action === 'revoke') {
		expect(server.revoke(alice)).toBe(true);
	} else {
		await server.connect(invitation(alice, backup));
	}

	if (action !== 'dispose') {
		onSessionsChange.mockClear();
		acceptance.resolve();
	}
	await new Promise<void>((resolve) => setImmediate(resolve));

	if (action !== 'dispose') {
		expect(server.getSessions()).toEqual(
			action === 'revoke'
				? []
				: [{ pubkey: alice, relays: [backup], metadata: { name: 'Client' } }]
		);
	}
	expect(onSessionsChange).not.toHaveBeenCalled();
	expect(onError).not.toHaveBeenCalled();
});

it('logs out after the ack is accepted and keeps other sessions and unused invitations', async () => {
	const session = { pubkey: alice, relays: [extra, backup] };
	const other = { pubkey: bob, relays: [backup] };
	const {
		server,
		pubkey,
		emit,
		response,
		responseCall,
		relayUrls,
		publicationDelay,
		onSessionsChange
	} = setup([session, other]);
	const acceptance = Promise.withResolvers<void>();
	publicationDelay.mockReturnValueOnce(acceptance.promise);
	await server.start();
	const secret = new URL(server.createBunkerUrl()).searchParams.get('secret');
	emit(alice, { id: 'logout', method: 'logout', params: [] });
	const [relays, event] = await responseCall('logout');
	expect(relays).toEqual(session.relays);
	expect(JSON.parse(event.content!)).toEqual({ id: 'logout', result: 'ack' });
	expect(server.getSessions()).toEqual([session, other]);
	expect(onSessionsChange).not.toHaveBeenCalled();

	acceptance.resolve();
	await vi.waitFor(() => expect(onSessionsChange).toHaveBeenCalledExactlyOnceWith([other]));
	expect(server.getSessions()).toEqual([other]);
	expect(relayUrls()).toEqual([preferred, backup]);
	emit(alice, { id: 'ping', method: 'ping', params: [] });
	expect(await response('ping')).toEqual({ id: 'ping', error: 'Unauthorized.' });

	emit(alice, { id: 'reconnect', method: 'connect', params: [pubkey, secret] });
	expect(await response('reconnect')).toEqual({ id: 'reconnect', result: 'ack' });
});

it('revokes the session and reports the error when logout delivery fails', async () => {
	const { server, emit, publicationOutcome, onError, onSessionsChange, relayUrls } = setup([
		{ pubkey: alice, relays: [extra] }
	]);
	publicationOutcome.mockReturnValueOnce('all-failed');
	await server.start();
	emit(alice, { id: 'logout', method: 'logout', params: [] });
	await vi.waitFor(() =>
		expect(onError).toHaveBeenCalledExactlyOnceWith(
			new Error('Remote signer request processing failed.')
		)
	);
	expect(server.getSessions()).toEqual([]);
	expect(relayUrls()).toEqual([preferred]);
	expect(onSessionsChange).toHaveBeenCalledExactlyOnceWith([]);
});

it('rejects unauthorized logout and logout with parameters', async () => {
	const session = { pubkey: alice, relays: [extra] };
	const { server, emit, response, onSessionsChange } = setup([session]);
	await server.start();
	emit(bob, { id: 'unauthorized', method: 'logout', params: [] });
	expect(await response('unauthorized')).toEqual({ id: 'unauthorized', error: 'Unauthorized.' });
	emit(alice, { id: 'invalid', method: 'logout', params: ['extra'] });
	expect(await response('invalid')).toEqual({ id: 'invalid', error: 'Invalid params.' });
	expect(server.getSessions()).toEqual([session]);
	expect(onSessionsChange).not.toHaveBeenCalled();
});

it.each(['logout', 'switch_relays'] as const)(
	'removes the session when %s finishes first',
	async (first) => {
		const session = { pubkey: alice, relays: [extra] };
		const switched = { pubkey: alice, relays: [preferred] };
		const { server, emit, responseCall, publicationDelay, onSessionsChange } = setup([session]);
		const logout = Promise.withResolvers<void>();
		const relaySwitch = Promise.withResolvers<void>();
		publicationDelay
			.mockReturnValueOnce(logout.promise)
			.mockReturnValueOnce(relaySwitch.promise);
		await server.start();
		emit(alice, { id: 'logout', method: 'logout', params: [] });
		expect((await responseCall('logout'))[0]).toEqual(session.relays);
		emit(alice, { id: 'switch', method: 'switch_relays', params: [] });
		expect((await responseCall('switch'))[0]).toEqual(session.relays);

		if (first === 'logout') {
			logout.resolve();
			await vi.waitFor(() => expect(server.getSessions()).toEqual([]));
			relaySwitch.resolve();
		} else {
			relaySwitch.resolve();
			await vi.waitFor(() => expect(server.getSessions()).toEqual([switched]));
			logout.resolve();
		}
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(server.getSessions()).toEqual([]);
		expect(onSessionsChange.mock.calls).toEqual(
			first === 'logout' ? [[[]]] : [[[switched]], [[]]]
		);
	}
);

it('notifies only once when concurrent requests switch the same relay list', async () => {
	const { server, emit, responseCall, publicationDelay, onSessionsChange } = setup([
		{ pubkey: alice, relays: [extra] }
	]);
	const acceptance = Promise.withResolvers<void>();
	publicationDelay.mockReturnValue(acceptance.promise);
	await server.start();
	for (const id of ['first', 'second']) {
		emit(alice, { id, method: 'switch_relays', params: [] });
		expect((await responseCall(id))[0]).toEqual([extra]);
	}
	acceptance.resolve();
	await new Promise<void>((resolve) => setImmediate(resolve));
	expect(onSessionsChange).toHaveBeenCalledExactlyOnceWith([
		{ pubkey: alice, relays: [preferred] }
	]);
});
