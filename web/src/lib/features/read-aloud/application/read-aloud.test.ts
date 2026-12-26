import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Nostr from 'nostr-typedef';
import { metadataStore } from '$lib/cache/Events';
import { Metadata } from '$lib/Items';

const { nickname } = vi.hoisted(() => ({
	nickname: vi.fn<(pubkey: string) => string | undefined>()
}));
vi.mock('$lib/features/private-nicknames/application/private-nicknames.svelte', () => ({
	getPrivateNickname: nickname
}));

import { readAloud } from './read-aloud.svelte';

const pubkey = 'a'.repeat(64);
const event = (content: string): Nostr.Event => ({
	id: 'b'.repeat(64),
	pubkey,
	kind: 1,
	created_at: 1,
	tags: [],
	content,
	sig: 'c'.repeat(128)
});
const speak = vi.fn();
const cancel = vi.fn();
class Utterance {
	constructor(public text: string) {}
}

beforeEach(() => {
	vi.stubGlobal('window', {
		speechSynthesis: { speak, cancel },
		SpeechSynthesisUtterance: Utterance
	});
	vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
	speak.mockClear();
	cancel.mockClear();
	nickname.mockReset();
	metadataStore.set(
		new Map([[pubkey, new Metadata({ ...event('{"display_name":"Public name"}'), kind: 0 })]])
	);
});

afterEach(() => {
	readAloud.setEnabled(false);
	metadataStore.set(new Map());
	vi.unstubAllGlobals();
});

describe('read aloud', () => {
	it('reads new events only when enabled, using private nicknames and preserving content order', () => {
		readAloud.speak(event('ignored'));
		expect(speak).not.toHaveBeenCalled();
		readAloud.setEnabled(true);
		nickname.mockReturnValue('Private name');
		readAloud.speak(event('First https://example.com'));
		nickname.mockReturnValue(undefined);
		readAloud.speak(event('Second\nline'));
		expect(speak.mock.calls.map(([utterance]) => utterance.text)).toEqual([
			'Private name。First https://example.com',
			'Public name。Second\nline'
		]);
		readAloud.setEnabled(false);
		expect(cancel).toHaveBeenCalledOnce();
		readAloud.speak(event('ignored after stopping'));
		expect(speak).toHaveBeenCalledTimes(2);
	});

	it('does not enable when speech synthesis is unavailable', () => {
		vi.stubGlobal('window', {});
		expect(readAloud.supported).toBe(false);
		readAloud.setEnabled(true);
		expect(readAloud.enabled).toBe(false);
	});
});
