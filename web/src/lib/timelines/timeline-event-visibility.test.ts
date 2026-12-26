import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Nostr from 'nostr-typedef';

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
		expect(isTimelineEventVisible(event, noDeletions, false, [])).toBe(false);
		isMuteEvent.mockReturnValue(false);
		const deleted = new Map([['author', new Set(['event'])]]);
		expect(isTimelineEventVisible(event, deleted, true, [])).toBe(false);
		expect(isTimelineEventVisible(event, deleted, false, [])).toBe(false);
	});

	it('applies kind and notification filters only to the home timeline', () => {
		expect(isTimelineEventVisible(event, noDeletions, true, [1])).toBe(false);
		expect(isTimelineEventVisible(event, noDeletions, false, [1])).toBe(true);
		isVisibleNotification.mockReturnValue(false);
		expect(isTimelineEventVisible(event, noDeletions, true, [])).toBe(false);
		expect(isTimelineEventVisible(event, noDeletions, false, [])).toBe(true);
		isVisibleNotification.mockReturnValue(true);
		expect(isTimelineEventVisible(event, noDeletions, true, [])).toBe(true);
	});
});
