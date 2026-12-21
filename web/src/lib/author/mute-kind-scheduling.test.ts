import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of, type Observable } from 'rxjs';
import type * as Nostr from 'nostr-typedef';

const account = 'a'.repeat(64);
const targetA = 'b'.repeat(64);
const targetB = 'c'.repeat(64);

const mocks = vi.hoisted(() => ({
	cached: new Map<string, Nostr.Event>(),
	validations: new Map<string, () => Promise<Nostr.Event | undefined>>(),
	cacheAccountEvent: async (event: Nostr.Event) => {
		mocks.cached.set(event.tags[0][1], event);
		return true;
	},
	send: vi.fn<(event: Nostr.Event) => Observable<{ ok: boolean }>>(() => of({ ok: true })),
	completeLocalKindMute: vi.fn()
}));
vi.mock('$lib/cache/Events', () => ({
	accountAddressableEventCache: {
		get: async (_pubkey: string, _kind: number, identifier: string) =>
			mocks.cached.get(identifier)
	},
	cacheAccountEvent: mocks.cacheAccountEvent
}));
vi.mock('$lib/timelines/MainTimeline', () => ({ rxNostr: { send: mocks.send } }));
vi.mock('$lib/RxNostrHelper', () => ({
	fetchLastEvent: async (filter: { '#d': string[] }) =>
		mocks.validations.get(filter['#d'][0])?.() ?? mocks.cached.get(filter['#d'][0])
}));
vi.mock('$lib/features/mute/application/kind-mute-runtime.svelte', () => ({
	completeLocalKindMute: mocks.completeLocalKindMute
}));
vi.mock('$lib/auth.svelte', () => ({ auth: { pubkey: 'a'.repeat(64) } }));

let muteByKind: typeof import('./MuteKind').muteByKind;
let unmuteByKind: typeof import('./MuteKind').unmuteByKind;

function capabilities() {
	return {
		signEvent: vi.fn(async (unsigned: Nostr.UnsignedEvent): Promise<Nostr.Event> => ({
			...unsigned,
			id: `signed-${unsigned.tags[0][1]}`,
			pubkey: account,
			sig: 'sig'
		})),
		nip44: {
			encrypt: vi.fn(async (_pubkey: string, plaintext: string) => plaintext),
			decrypt: async (_pubkey: string, ciphertext: string) => ciphertext
		}
	};
}

function blockValidation(muteKind: number) {
	const entered = Promise.withResolvers<void>();
	const result = Promise.withResolvers<Nostr.Event | undefined>();
	mocks.validations.set(`${muteKind}`, () => {
		mocks.validations.delete(`${muteKind}`);
		entered.resolve();
		return result.promise;
	});
	return { entered: entered.promise, release: () => result.resolve(undefined) };
}

function signedIdentifiers(caps: ReturnType<typeof capabilities>): string[] {
	return caps.signEvent.mock.calls.map(([unsigned]) => unsigned.tags[0][1]);
}

beforeEach(async () => {
	vi.clearAllMocks();
	mocks.cached.clear();
	mocks.validations.clear();
	// Fresh module state per test so a stuck queue cannot leak into the next test.
	vi.resetModules();
	({ muteByKind, unmuteByKind } = await import('./MuteKind'));
});

describe('kind mute scheduling', () => {
	it('starts another mute kind while one kind is still publishing', async () => {
		const caps = capabilities();
		const kind6 = blockValidation(6);
		const pending6 = muteByKind(caps, 6, targetA);
		await kind6.entered;

		await muteByKind(caps, 16, targetA);
		expect(signedIdentifiers(caps)).toEqual(['16']);
		expect(mocks.completeLocalKindMute).toHaveBeenCalledWith(account, 16, expect.anything(), [
			['p', targetA]
		]);

		kind6.release();
		await pending6;
		expect(signedIdentifiers(caps)).toEqual(['16', '6']);
		expect(mocks.send).toHaveBeenCalledTimes(2);
	});

	it('completes concurrent kind 6 and kind 16 mutes', async () => {
		const caps = capabilities();
		const results = await Promise.allSettled([
			muteByKind(caps, 6, targetA),
			muteByKind(caps, 16, targetA)
		]);
		expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
		expect(mocks.send.mock.calls.map(([event]) => event.tags[0][1]).sort()).toEqual([
			'16',
			'6'
		]);
		expect(mocks.completeLocalKindMute).toHaveBeenCalledTimes(2);
		expect(mocks.completeLocalKindMute).toHaveBeenCalledWith(account, 6, expect.anything(), [
			['p', targetA]
		]);
		expect(mocks.completeLocalKindMute).toHaveBeenCalledWith(account, 16, expect.anything(), [
			['p', targetA]
		]);
	});

	it('completes concurrent kind 6 and kind 16 unmutes', async () => {
		for (const identifier of ['6', '16']) {
			mocks.cached.set(identifier, {
				id: `cached-${identifier}`,
				pubkey: account,
				kind: 30007,
				created_at: 1,
				tags: [
					['d', identifier],
					['p', targetA]
				],
				content: '',
				sig: 'sig'
			});
		}
		const caps = capabilities();
		const results = await Promise.allSettled([
			unmuteByKind(caps, 6, targetA),
			unmuteByKind(caps, 16, targetA)
		]);
		expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
		expect(caps.signEvent).toHaveBeenCalledTimes(2);
		for (const [unsigned] of caps.signEvent.mock.calls) {
			expect(unsigned.tags).toEqual([['d', unsigned.tags[0][1]]]);
		}
		expect(mocks.send.mock.calls.map(([event]) => event.tags[0][1]).sort()).toEqual([
			'16',
			'6'
		]);
	});

	it('keeps operations for the same mute kind serialized and ordered', async () => {
		const caps = capabilities();
		const kind6 = blockValidation(6);
		const first = muteByKind(caps, 6, targetA);
		await kind6.entered;

		await muteByKind(caps, 6, targetB);
		expect(caps.signEvent).not.toHaveBeenCalled();

		kind6.release();
		await first;
		expect(signedIdentifiers(caps)).toEqual(['6', '6']);
		expect(caps.nip44.encrypt.mock.calls.map(([, plaintext]) => JSON.parse(plaintext))).toEqual(
			[
				[['p', targetA]],
				[
					['p', targetA],
					['p', targetB]
				]
			]
		);
	});
});
