import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Nostr from 'nostr-typedef';
import { Reaction } from 'nostr-tools/kinds';

const { isMuteEvent, isVisibleNotification } = vi.hoisted(() => ({
	isMuteEvent: vi.fn(),
	isVisibleNotification: vi.fn()
}));
vi.mock('$lib/stores/Author', () => ({ isMuteEvent }));
vi.mock('$lib/preferences/NotificationVisibility.svelte', () => ({ isVisibleNotification }));

import { isTimelineEventVisible } from './timeline-event-visibility';

const event = { id: 'event', pubkey: 'author', kind: 1 } as Nostr.Event;
const noDeletions = new Map<string, Set<string>>();

beforeEach(() => {
	isMuteEvent.mockReturnValue(false);
	isVisibleNotification.mockReturnValue(true);
});

describe('timeline event visibility', () => {
	it('hides muted and deleted events in every timeline', () => {
		isMuteEvent.mockReturnValue(true);
		expect(isTimelineEventVisible(event, noDeletions, false, [], 'self')).toBe(false);
		isMuteEvent.mockReturnValue(false);
		const deleted = new Map([['author', new Set(['event'])]]);
		expect(isTimelineEventVisible(event, deleted, true, [], 'self')).toBe(false);
		expect(isTimelineEventVisible(event, deleted, false, [], 'self')).toBe(false);
	});

	it('applies category and notification filters only to the home timeline', () => {
		expect(isTimelineEventVisible(event, noDeletions, true, ['notes'], 'self')).toBe(false);
		expect(isTimelineEventVisible(event, noDeletions, false, ['notes'], 'self')).toBe(true);
		isVisibleNotification.mockReturnValue(false);
		expect(isTimelineEventVisible(event, noDeletions, true, [], 'self')).toBe(false);
		expect(isTimelineEventVisible(event, noDeletions, false, [], 'self')).toBe(true);
		isVisibleNotification.mockReturnValue(true);
		expect(isTimelineEventVisible(event, noDeletions, true, [], 'self')).toBe(true);
	});
	it.each([
		{ exclude: [], own: true, other: true },
		{ exclude: ['own_reactions'], own: false, other: true },
		{ exclude: ['other_reactions'], own: true, other: false },
		{ exclude: ['own_reactions', 'other_reactions'], own: false, other: false }
	])('filters reactions independently by sender: $exclude', ({ exclude, own, other }) => {
		const ownReaction = { ...event, kind: Reaction, pubkey: 'self' };
		const otherReaction = { ...event, kind: Reaction };
		expect(isTimelineEventVisible(ownReaction, noDeletions, true, exclude, 'self')).toBe(own);
		expect(isTimelineEventVisible(otherReaction, noDeletions, true, exclude, 'self')).toBe(
			other
		);
		expect(isTimelineEventVisible(event, noDeletions, true, exclude, 'self')).toBe(true);
		expect(isTimelineEventVisible(ownReaction, noDeletions, false, exclude, 'self')).toBe(true);
		expect(isTimelineEventVisible(otherReaction, noDeletions, false, exclude, 'self')).toBe(
			true
		);
	});
});
