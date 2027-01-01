import { writable } from 'svelte/store';
import type * as Nostr from 'nostr-typedef';
import { kinds as Kind } from 'nostr-tools';
import { WebStorage } from './WebStorage';

type CategoryMatcher = (event: Nostr.Event, accountPubkey: string | undefined) => boolean;

const categoryMatchers: Record<string, CategoryMatcher> = {
	notes: (event) => event.kind === Kind.ShortTextNote,
	reposts: (event) => event.kind === Kind.Repost || event.kind === Kind.GenericRepost,
	own_reactions: (event, accountPubkey) =>
		event.kind === Kind.Reaction && event.pubkey === accountPubkey,
	other_reactions: (event, accountPubkey) =>
		event.kind === Kind.Reaction && event.pubkey !== accountPubkey,
	channels: (event) =>
		event.kind === Kind.ChannelCreation ||
		event.kind === Kind.ChannelMetadata ||
		event.kind === Kind.ChannelMessage,
	zaps: (event) => event.kind === Kind.Zap
};
const categoryEntries = Object.entries(categoryMatchers);
export const categories = Object.keys(categoryMatchers);

export const excludedCategories = writable<string[]>([]);

export function isHomeTimelineCategoryVisible(
	event: Nostr.Event,
	excludeCategories: readonly string[],
	accountPubkey: string | undefined
): boolean {
	return !categoryEntries.some(
		([category, matches]) =>
			excludeCategories.includes(category) && matches(event, accountPubkey)
	);
}

export function applyTimelieFilter(): void {
	excludedCategories.set(getTimelineFilter().excludeCategories);
}

export interface TimelineFilter {
	excludeCategories: string[];
}

export const defaultTimelineFilter: TimelineFilter = {
	excludeCategories: []
};

const storageKey = 'preference:timeline-filter:home';

export function getTimelineFilter(): TimelineFilter {
	const storage = new WebStorage(localStorage);
	const json = storage.get(storageKey);
	const filter: TimelineFilter =
		json !== null ? { ...defaultTimelineFilter, ...JSON.parse(json) } : defaultTimelineFilter;
	// Migrate the legacy reaction exclusion to keep both new categories hidden.
	if (filter.excludeCategories.includes('reactions')) {
		filter.excludeCategories = filter.excludeCategories.flatMap((category) =>
			category === 'reactions' ? ['own_reactions', 'other_reactions'] : [category]
		);
		storage.set(storageKey, JSON.stringify(filter));
	}
	return filter;
}

export function setTimelineFilter(excludeCategories: string[]): void {
	excludedCategories.set(excludeCategories);
	const filter = getTimelineFilter();
	filter.excludeCategories = excludeCategories;
	const storage = new WebStorage(localStorage);
	storage.set(storageKey, JSON.stringify(filter));
}
