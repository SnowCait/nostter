import { describe, expect, it } from 'vitest';
import { applyNotificationRecipients, notificationRecipients } from './notification-recipients';

const reply = 'a'.repeat(64);
const inherited = 'b'.repeat(64);
const mention = 'c'.repeat(64);
const quote = 'd'.repeat(64);
const tags = [
	['e', 'root', '', 'root'],
	['e', 'reply', '', 'reply'],
	['p', reply],
	['p', inherited, 'wss://example.invalid/'],
	['q', 'quote'],
	['p', mention]
];

describe('notification recipients', () => {
	it('keeps reply authors required and deduplicates overlapping recipients', () => {
		const recipients = notificationRecipients(
			tags,
			reply,
			[reply, inherited, quote],
			false,
			new Map([[reply, false]])
		);
		expect(recipients).toEqual([
			{ pubkey: reply, selected: true, required: true },
			{ pubkey: inherited, selected: true, required: false },
			{ pubkey: mention, selected: true, required: false },
			{ pubkey: quote, selected: false, required: false }
		]);
	});

	it('uses quote preference unless explicitly selected or deselected during the draft', () => {
		const choices = new Map([
			[inherited, false],
			[quote, true]
		]);
		const recipients = notificationRecipients(tags, reply, [quote], false, choices);
		expect(recipients.filter(({ selected }) => selected).map(({ pubkey }) => pubkey)).toEqual([
			reply,
			mention,
			quote
		]);
		expect(
			notificationRecipients(tags, reply, [quote], true, new Map([[quote, false]])).at(-1)
				?.selected
		).toBe(false);
		expect(notificationRecipients(tags, reply, [quote], true, new Map()).at(-1)?.selected).toBe(
			true
		);
	});

	it('only changes selected p tags while retaining thread and quote references and inherited hints', () => {
		const recipients = notificationRecipients(
			tags,
			reply,
			[quote],
			false,
			new Map([
				[mention, false],
				[quote, true]
			])
		);
		expect(applyNotificationRecipients(tags, recipients)).toEqual([
			['e', 'root', '', 'root'],
			['e', 'reply', '', 'reply'],
			['p', reply],
			['p', inherited, 'wss://example.invalid/'],
			['q', 'quote'],
			['p', quote]
		]);
	});
});
