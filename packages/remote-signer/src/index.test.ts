import { RxNostr, RxRelays } from 'rx-nostr';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RemoteSigner } from './index.js';

const pubkey = 'a'.repeat(64);
const relays = ['wss://relay.example.com'];

function createSigner() {
	return {
		getPublicKey: vi.fn(async () => pubkey),
		signEvent: vi.fn(),
		nip44: { encrypt: vi.fn(), decrypt: vi.fn() }
	};
}

afterEach(() => vi.restoreAllMocks());

describe('RemoteSigner', () => {
	it('starts one subscription without waiting for a relay connection', async () => {
		const connect = vi.fn();
		const rxNostr = new RxNostr({
			skipFetchNip11: true,
			WebSocket: class {
				readonly readyState = 0;
				onopen = null;
				onmessage = null;
				onerror = null;
				onclose = null;
				send = vi.fn();
				close = vi.fn();

				constructor(url: string) {
					connect(url);
				}
			}
		});
		const forward = vi.spyOn(rxNostr, 'forward');
		const signer = createSigner();
		const server = new RemoteSigner({ signer, relays, rxNostr });

		expect(signer.getPublicKey).not.toHaveBeenCalled();
		expect(forward).not.toHaveBeenCalled();
		expect(connect).not.toHaveBeenCalled();

		await Promise.all([server.start(), server.start()]);
		await server.start();

		expect(signer.getPublicKey).toHaveBeenCalledTimes(1);
		expect(forward).toHaveBeenCalledExactlyOnceWith(
			expect.any(RxRelays),
			{ kinds: [24133], '#p': [pubkey] },
			expect.objectContaining({ skipValidateFilterMatching: false })
		);
		await vi.waitFor(() => expect(connect).toHaveBeenCalledWith(relays[0]));
		server.dispose();
		rxNostr.dispose();
	});

	it('subscribes using the separate communication signer', async () => {
		const signer = createSigner();
		const communicationSigner = createSigner();
		const communicationKey = 'b'.repeat(64);
		communicationSigner.getPublicKey.mockResolvedValue(communicationKey);
		const rxNostr = new RxNostr();
		const packets = new Subject<never>();
		const forward = vi.spyOn(rxNostr, 'forward').mockReturnValue(packets);
		const server = new RemoteSigner({ signer, communicationSigner, relays, rxNostr });

		await server.start();

		expect(communicationSigner.getPublicKey).toHaveBeenCalledOnce();
		expect(signer.getPublicKey).not.toHaveBeenCalled();
		expect(forward).toHaveBeenCalledExactlyOnceWith(
			expect.any(RxRelays),
			{ kinds: [24133], '#p': [communicationKey] },
			expect.objectContaining({ skipValidateFilterMatching: false })
		);
		server.dispose();
		rxNostr.dispose();
	});

	it('requires a nonempty relay list', () => {
		expect(() => new RemoteSigner({ signer: createSigner(), relays: [] })).toThrow(
			'at least one relay'
		);
	});

	it('disposes its client after a startup failure and rejects subsequent starts', async () => {
		const forward = vi.spyOn(RxNostr.prototype, 'forward').mockImplementation(function (
			this: RxNostr
		) {
			vi.spyOn(this, 'dispose');
			throw new Error('private relay details');
		});
		const onError = vi.fn();
		const server = new RemoteSigner({ signer: createSigner(), relays, onError });

		await expect(server.start()).rejects.toThrow(/^Remote signer failed to start\.$/);
		expect(forward.mock.contexts[0].dispose).toHaveBeenCalledTimes(1);
		await expect(server.start()).rejects.toThrow('disposed');
		server.dispose();
		expect(forward.mock.contexts[0].dispose).toHaveBeenCalledTimes(1);
		expect(onError).not.toHaveBeenCalled();
	});

	it('reports synchronous subscription failures through start()', async () => {
		const rxNostr = new RxNostr();
		rxNostr.dispose();
		const onError = vi.fn();
		const server = new RemoteSigner({ signer: createSigner(), relays, rxNostr, onError });

		await expect(server.start()).rejects.toThrow('failed to start');
		await expect(server.start()).rejects.toThrow('disposed');
		expect(onError).not.toHaveBeenCalled();
	});

	it('does not subscribe after disposal during public key lookup', async () => {
		const rxNostr = new RxNostr();
		const forward = vi.spyOn(rxNostr, 'forward');
		const signer = createSigner();
		const key = Promise.withResolvers<string>();
		signer.getPublicKey.mockReturnValue(key.promise);
		const onError = vi.fn();
		const server = new RemoteSigner({ signer, relays, rxNostr, onError });

		const started = server.start();
		await Promise.resolve();
		expect(signer.getPublicKey).toHaveBeenCalledOnce();
		server.dispose();
		key.resolve(pubkey);

		await expect(started).rejects.toThrow('disposed during startup');
		expect(forward).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		rxNostr.dispose();
	});

	it('releases only its subscription on normal disposal', async () => {
		const rxNostr = new RxNostr();
		const dispose = vi.spyOn(rxNostr, 'dispose');
		const packets = new Subject<never>();
		vi.spyOn(rxNostr, 'forward').mockReturnValue(packets);
		const unrelated = packets.subscribe();
		const onError = vi.fn();
		const server = new RemoteSigner({ signer: createSigner(), relays, rxNostr, onError });

		await server.start();
		server.dispose();
		server.dispose();

		expect(dispose).not.toHaveBeenCalled();
		expect(unrelated.closed).toBe(false);
		unrelated.unsubscribe();
		expect(packets.observed).toBe(false);
		expect(onError).not.toHaveBeenCalled();
		await expect(server.start()).rejects.toThrow('disposed');
		rxNostr.dispose();
	});

	it.each(['error', 'complete'] as const)(
		'disposes and reports unexpected subscription %s after startup',
		async (termination) => {
			const packets = new Subject<never>();
			const forward = vi.spyOn(RxNostr.prototype, 'forward').mockImplementation(function (
				this: RxNostr
			) {
				vi.spyOn(this, 'dispose');
				return packets;
			});
			const onError = vi.fn();
			const server = new RemoteSigner({ signer: createSigner(), relays, onError });

			await server.start();
			if (termination === 'error') {
				packets.error(new Error('private relay details'));
			} else {
				packets.complete();
			}

			expect(onError).toHaveBeenCalledExactlyOnceWith(
				new Error('Remote signer subscription terminated.')
			);
			expect(forward.mock.contexts[0].dispose).toHaveBeenCalledTimes(1);
			await expect(server.start()).rejects.toThrow('disposed');
		}
	);
});
