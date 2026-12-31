import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	applyTimelieFilter,
	excludedCategories,
	getTimelineFilter,
	setTimelineFilter
} from './TimelineFilter';
import { get } from 'svelte/store';

const storageKey = 'nostter:preference:timeline-filter:home';
const values = new Map<string, string>();

beforeEach(() => {
	values.clear();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value)
	});
});

afterEach(() => vi.unstubAllGlobals());

describe('home timeline filter preferences', () => {
	it('migrates hidden reactions to both new categories without changing the other exclusions', () => {
		values.set(
			storageKey,
			JSON.stringify({ excludeCategories: ['notes', 'reactions', 'zaps'] })
		);
		applyTimelieFilter();
		expect(get(excludedCategories)).toEqual([
			'notes',
			'own_reactions',
			'other_reactions',
			'zaps'
		]);
		expect(JSON.parse(values.get(storageKey)!)).toEqual({
			excludeCategories: ['notes', 'own_reactions', 'other_reactions', 'zaps']
		});
	});

	it('preserves visible reactions and saves each new setting independently', () => {
		values.set(storageKey, JSON.stringify({ excludeCategories: ['channels'] }));
		applyTimelieFilter();
		expect(get(excludedCategories)).toEqual(['channels']);
		setTimelineFilter(['channels', 'own_reactions']);
		expect(getTimelineFilter().excludeCategories).toEqual(['channels', 'own_reactions']);
	});
});
