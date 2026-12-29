import { expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { Metadata, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';

const mocks = vi.hoisted(() => ({ use: vi.fn(), storeRemoteMetadata: vi.fn() }));
vi.mock('./MainTimeline', () => ({
	rxNostr: { use: mocks.use },
	tie: <T>(source: T): T => source,
	referencesReqEmit: vi.fn()
}));
vi.mock('$lib/author/Action', () => ({ authorActionReqEmit: vi.fn() }));
vi.mock('$lib/features/profile/application/profile.svelte', () => ({
	storeRemoteMetadata: mocks.storeRemoteMetadata
}));

import { UserFollowingTimeline } from './UserFollowingTimeline.svelte';

it('releases the shared live request when the following timeline is unsubscribed', () => {
	const pubkey = 'a'.repeat(64);
	const followee = 'b'.repeat(64);
	const packets = new Subject<{ event: Nostr.Event; from: string }>();
	mocks.use.mockReturnValue(packets);
	const timeline = new UserFollowingTimeline(pubkey, [followee]);
	const metadata: Nostr.Event = {
		id: '1'.repeat(64),
		pubkey: followee,
		kind: Metadata,
		created_at: 1,
		tags: [],
		content: '{}',
		sig: 'f'.repeat(128)
	};
	const note: Nostr.Event = { ...metadata, id: '2'.repeat(64), kind: ShortTextNote };
	const send = (event: Nostr.Event) => packets.next({ event, from: 'wss://relay.example/' });

	timeline.subscribe();
	send(metadata);
	send(note);
	expect(mocks.storeRemoteMetadata).toHaveBeenCalledWith(metadata);
	expect(timeline.items.map(({ event }) => event.id)).toEqual([note.id]);

	timeline.unsubscribe();
	expect(packets.observed).toBe(false);
});
