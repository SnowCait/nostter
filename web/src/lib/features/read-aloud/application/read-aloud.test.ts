import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Nostr from 'nostr-typedef';
import { nip19 } from 'nostr-tools';
import { addMessages, locale } from 'svelte-i18n';
import { metadataStore } from '$lib/cache/Events';
import { Metadata, alternativeName } from '$lib/Items';
import en from '$lib/i18n/locales/en.json';
import ja from '$lib/i18n/locales/ja.json';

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

beforeAll(() => {
	addMessages('en', en);
	addMessages('ja', ja);
});

beforeEach(() => {
	locale.set('en');
	vi.stubGlobal('window', {
		speechSynthesis: { speak, cancel },
		SpeechSynthesisUtterance: Utterance
	});
	vi.stubGlobal('document', { documentElement: { setAttribute: vi.fn() } });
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
			'Private name。First Link',
			'Public name。Second\nline'
		]);
		readAloud.setEnabled(false);
		expect(cancel).toHaveBeenCalledOnce();
		readAloud.speak(event('ignored after stopping'));
		expect(speak).toHaveBeenCalledTimes(2);
	});

	it.each([
		['#nostr', [['t', 'nostr']], 'nostr'],
		['#猫', [['t', '猫']], '猫'],
		['今日は晴れ #日記', [['t', '日記']], '今日は晴れ 日記'],
		[
			'#猫 #犬',
			[
				['t', '猫'],
				['t', '犬']
			],
			'猫 犬'
		],
		['#猫 #犬 #[0] #', [['t', '猫']], '猫 #犬 #[0] #'],
		['#nostr', [], '#nostr']
	])('removes the marker only from recognized hashtags in %s', (content, tags, expected) => {
		readAloud.setEnabled(true);
		readAloud.speak({ ...event(content), tags });
		expect(speak.mock.calls[0][0].text).toBe(`Public name。${expected}`);
	});

	it.each([
		['en', 'Link', 'Quote', 'User'],
		['ja', 'リンク', '引用', 'ユーザー']
	])(
		'replaces supported references using names available in %s',
		(language, link, quote, user) => {
			locale.set(language);
			readAloud.setEnabled(true);
			const named = 'd'.repeat(64);
			const unknown = 'e'.repeat(64);
			const nicknameOnly = 'f'.repeat(64);
			metadataStore.update((store) => {
				store.set(
					named,
					new Metadata({
						...event('{"display_name":"Mentioned"}'),
						pubkey: named,
						kind: 0
					})
				);
				store.set(unknown, new Metadata({ ...event('{}'), pubkey: unknown, kind: 0 }));
				return store;
			});
			nickname.mockImplementation((key) =>
				key === named || key === nicknameOnly ? 'Nickname' : undefined
			);
			const npub = `nostr:${nip19.npubEncode(named)}`;
			const nprofile = `nostr:${nip19.nprofileEncode({ pubkey: named })}`;
			const unknownProfile = `nostr:${nip19.npubEncode(unknown)}`;
			const missingProfile = `nostr:${nip19.npubEncode('1'.repeat(64))}`;
			const nicknameProfile = `nostr:${nip19.npubEncode(nicknameOnly)}`;
			const quotes = [
				`nostr:${nip19.noteEncode('2'.repeat(64))}`,
				`nostr:${nip19.neventEncode({ id: '3'.repeat(64) })}`,
				`nostr:${nip19.naddrEncode({ identifier: 'article', pubkey: named, kind: 30023 })}`
			];
			const invalid = 'nostr:npub1invalid123';
			readAloud.speak(
				event(
					`See https://example.com/a, ${npub} ${nprofile} ${unknownProfile} ${missingProfile} ${nicknameProfile} ${quotes.join(' ')} ${invalid} http://example.com #[0]`
				)
			);
			expect(speak.mock.calls[0][0].text).toBe(
				`Public name。See ${link}, Nickname Nickname ${user} ${user} Nickname ${quote} ${quote} ${quote} ${invalid} http://example.com #[0]`
			);

			nickname.mockReturnValue(undefined);
			readAloud.speak(event(nprofile));
			expect(speak.mock.calls[1][0].text).toBe('Public name。Mentioned');
		}
	);

	it.each([
		['{"display_name":"Display","name":"Name","nip05":"_@example.com"}', 'Display'],
		['{"name":"Name","nip05":"_@example.com"}', 'Name'],
		['{"nip05":"_@example.com"}', 'example.com'],
		['{}', 'User']
	])('uses the existing profile name priority for references', (content, expected) => {
		const referencedPubkey = 'd'.repeat(64);
		const profile = new Metadata({ ...event(content), pubkey: referencedPubkey, kind: 0 });
		metadataStore.update((store) => new Map(store).set(referencedPubkey, profile));
		readAloud.setEnabled(true);
		readAloud.speak(event(`nostr:${nip19.npubEncode(referencedPubkey)}`));
		expect(speak.mock.calls[0][0].text).toBe(`Public name。${expected}`);
		expect(profile.displayName).toBe(
			expected === 'User' ? alternativeName(referencedPubkey) : expected
		);
	});

	it('keeps the existing author fallback when no profile name is available', () => {
		metadataStore.set(new Map([[pubkey, new Metadata({ ...event('{}'), kind: 0 })]]));
		readAloud.setEnabled(true);
		readAloud.speak(event('Post'));
		expect(speak.mock.calls[0][0].text).toBe(`${alternativeName(pubkey)}。Post`);
	});

	it('reads the first nonempty line of author and referenced user names', () => {
		const referencedPubkey = 'd'.repeat(64);
		metadataStore.set(
			new Map([
				[
					pubkey,
					new Metadata({ ...event('{"display_name":"\\nAuthor\\nExtra"}'), kind: 0 })
				],
				[
					referencedPubkey,
					new Metadata({
						...event('{"display_name":"\\nReferenced\\nExtra"}'),
						pubkey: referencedPubkey,
						kind: 0
					})
				]
			])
		);
		const mention = `nostr:${nip19.npubEncode(referencedPubkey)}`;
		readAloud.setEnabled(true);
		readAloud.speak(event(mention));
		expect(speak.mock.calls[0][0].text).toBe('Author。Referenced');

		nickname.mockImplementation((key) =>
			key === pubkey ? '\nPrivate author\nExtra' : '\nPrivate reference\nExtra'
		);
		readAloud.speak(event(mention));
		expect(speak.mock.calls[1][0].text).toBe('Private author。Private reference');
	});

	it('does not enable when speech synthesis is unavailable', () => {
		vi.stubGlobal('window', {});
		expect(readAloud.supported).toBe(false);
		readAloud.setEnabled(true);
		expect(readAloud.enabled).toBe(false);
	});
});
