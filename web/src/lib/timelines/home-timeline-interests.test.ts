import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { get } from 'svelte/store';
import { kinds as Kind } from 'nostr-tools';
import type * as Nostr from 'nostr-typedef';

const mocks = vi.hoisted(() => ({
	emit: vi.fn(),
	use: vi.fn(),
	cacheAccountEvent: vi.fn(),
	ingestRemoteMute: vi.fn(),
	ingestRemoteKindMute: vi.fn()
}));
vi.mock('rx-nostr', async (importOriginal) => ({
	...(await importOriginal<typeof import('rx-nostr')>()),
	createRxForwardReq: () => ({ emit: mocks.emit })
}));
vi.mock('./MainTimeline', () => ({
	rxNostr: { use: mocks.use },
	tie: <T>(source: T): T => source,
	referencesReqEmit: vi.fn(),
	storeSeenOn: vi.fn()
}));
vi.mock('$lib/UserStatus', () => ({ updateUserStatus: vi.fn(), userStatusReqEmit: vi.fn() }));
vi.mock('$lib/author/Action', () => ({
	authorActionReqEmit: vi.fn(),
	updateReactionedEvents: vi.fn(),
	updateRepostedEvents: vi.fn()
}));
vi.mock('$lib/cache/Events', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/cache/Events')>()),
	cacheAccountEvent: mocks.cacheAccountEvent,
	storeMetadata: vi.fn()
}));
vi.mock('$lib/features/mute/application/regular-mute-runtime.svelte', async (importOriginal) => ({
	...(await importOriginal<
		typeof import('$lib/features/mute/application/regular-mute-runtime.svelte')
	>()),
	ingestRemoteMute: mocks.ingestRemoteMute
}));
vi.mock('$lib/features/mute/application/kind-mute-runtime.svelte', async (importOriginal) => ({
	...(await importOriginal<
		typeof import('$lib/features/mute/application/kind-mute-runtime.svelte')
	>()),
	ingestRemoteKindMute: mocks.ingestRemoteKindMute
}));
vi.mock('$lib/auth.svelte', () => ({
	auth: { pubkey: 'a'.repeat(64), followees: ['a'.repeat(64)], signer: undefined }
}));

import { HomeTimeline } from './HomeTimeline';
import { followingHashtags } from '$lib/Interest';
import { profileState } from '$lib/features/profile/application/profile.svelte';

function interests(tags: string[][]): Nostr.Event {
	return {
		id: 'interest-list',
		pubkey: 'a'.repeat(64),
		kind: Kind.InterestsList,
		created_at: 1,
		tags,
		content: '',
		sig: 'sig'
	};
}

describe('HomeTimeline InterestsList refresh', () => {
	it('waits for cache acceptance, then uses live tags in the next subscription filter', async () => {
		const packets = new Subject<{ event: Nostr.Event; from: string }>();
		mocks.use.mockReturnValue(packets);
		mocks.emit.mockClear();
		followingHashtags.set([]);
		const write = Promise.withResolvers<boolean>();
		mocks.cacheAccountEvent.mockReset().mockReturnValue(write.promise);
		const timeline = new HomeTimeline();
		timeline.subscribe();
		expect(mocks.emit).toHaveBeenCalledTimes(1);
		const event = interests([
			['t', 'nostr'],
			['t', 'bitcoin']
		]);
		packets.next({ event, from: 'relay.example' });
		expect(get(followingHashtags)).toEqual([]);
		const updated = Promise.withResolvers<void>();
		mocks.emit.mockImplementationOnce(() => updated.resolve());
		write.resolve(true);
		await updated.promise;
		expect(get(followingHashtags)).toEqual(['nostr', 'bitcoin']);
		const filters = mocks.emit.mock.calls[1]?.[0] as Array<{ '#t'?: string[] }>;
		expect(filters).toContainEqual(expect.objectContaining({ '#t': ['nostr', 'bitcoin'] }));
	});
});

describe('HomeTimeline regular mute refresh', () => {
	it('forwards a cache accepted kind 10000 event to the mute runtime', async () => {
		const packets = new Subject<{ event: Nostr.Event; from: string }>();
		mocks.use.mockReturnValue(packets);
		const write = Promise.withResolvers<boolean>();
		mocks.cacheAccountEvent.mockReset().mockReturnValue(write.promise);
		const forwarded = Promise.withResolvers<void>();
		mocks.ingestRemoteMute.mockReset().mockImplementationOnce(() => forwarded.resolve());
		const timeline = new HomeTimeline();
		timeline.subscribe();
		const event = { ...interests([['p', 'muted']]), id: 'mute', kind: Kind.Mutelist };
		packets.next({ event, from: 'relay.example' });
		expect(mocks.ingestRemoteMute).not.toHaveBeenCalled();
		write.resolve(true);
		await forwarded.promise;
		expect(mocks.ingestRemoteMute).toHaveBeenCalledWith('a'.repeat(64), event, undefined);
	});
});

describe('HomeTimeline kind mute refresh', () => {
	it('forwards a kind 30007 event only after cache acceptance', async () => {
		const packets = new Subject<{ event: Nostr.Event; from: string }>();
		mocks.use.mockReturnValue(packets);
		const write = Promise.withResolvers<boolean>();
		mocks.cacheAccountEvent.mockReset().mockReturnValue(write.promise);
		const forwarded = Promise.withResolvers<void>();
		mocks.ingestRemoteKindMute.mockReset().mockImplementationOnce(() => forwarded.resolve());
		const timeline = new HomeTimeline();
		timeline.subscribe();
		const event = { ...interests([['d', '6']]), id: 'kind-mute', kind: 30007 };
		packets.next({ event, from: 'relay.example' });
		expect(mocks.ingestRemoteKindMute).not.toHaveBeenCalled();
		write.resolve(true);
		await forwarded.promise;
		expect(mocks.ingestRemoteKindMute).toHaveBeenCalledWith('a'.repeat(64), event, undefined);
	});
});

describe('HomeTimeline profile refresh', () => {
	it('applies a newer account metadata event after it is accepted by the cache', async () => {
		const packets = new Subject<{ event: Nostr.Event; from: string }>();
		mocks.use.mockReturnValue(packets);
		const write = Promise.withResolvers<boolean>();
		mocks.cacheAccountEvent.mockReset().mockReturnValue(write.promise);
		const original = {
			...interests([]),
			id: 'a'.repeat(64),
			kind: Kind.Metadata,
			content: '{"name":"old"}'
		};
		const latest = {
			...original,
			id: 'b'.repeat(64),
			created_at: 2,
			content: '{"name":"new"}'
		};
		profileState.profile = { name: 'old' };
		profileState.event = original;
		const timeline = new HomeTimeline();
		timeline.subscribe();
		packets.next({ event: latest, from: 'relay.example' });
		expect(profileState.profile).toEqual({ name: 'old' });
		write.resolve(true);
		await vi.waitFor(() => expect(profileState.profile).toEqual({ name: 'new' }));
		expect(profileState.event).toBe(latest);

		const another = { ...latest, id: 'c'.repeat(64), pubkey: 'b'.repeat(64), created_at: 3 };
		packets.next({ event: another, from: 'relay.example' });
		expect(profileState.event).toBe(latest);
	});
});
