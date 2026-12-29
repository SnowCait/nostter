import { describe, expect, it } from 'vitest';
import { Reaction, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import { isNotificationEvent } from './is-notification-event';

const accountPubkey = 'account-pubkey';

function event(pubkey: string, tags: string[][], kind: number = ShortTextNote): Nostr.Event {
	return {
		id: 'event-id',
		pubkey,
		created_at: 1,
		kind,
		tags,
		content: '',
		sig: ''
	};
}

describe('isNotificationEvent', () => {
	it('matches another author event that mentions the account', () => {
		expect(
			isNotificationEvent(event('another-pubkey', [['p', accountPubkey]]), accountPubkey)
		).toBe(true);
	});

	it('does not match an event authored by the account', () => {
		expect(
			isNotificationEvent(event(accountPubkey, [['p', accountPubkey]]), accountPubkey)
		).toBe(false);
	});

	it('does not match an event without an account p tag', () => {
		expect(
			isNotificationEvent(event('another-pubkey', [['e', accountPubkey]]), accountPubkey)
		).toBe(false);
	});

	it('does not match an event that only mentions another pubkey', () => {
		expect(
			isNotificationEvent(event('another-pubkey', [['p', 'different-pubkey']]), accountPubkey)
		).toBe(false);
	});

	it('matches a reaction whose last p tag is the account', () => {
		expect(
			isNotificationEvent(
				event(
					'another-pubkey',
					[
						['p', 'different-pubkey'],
						['p', accountPubkey]
					],
					Reaction
				),
				accountPubkey
			)
		).toBe(true);
	});

	it('does not match a reaction that only has the account in an earlier p tag', () => {
		expect(
			isNotificationEvent(
				event(
					'another-pubkey',
					[
						['p', accountPubkey],
						['p', 'different-pubkey']
					],
					Reaction
				),
				accountPubkey
			)
		).toBe(false);
	});

	it('does not match a reaction without a p tag', () => {
		expect(
			isNotificationEvent(
				event('another-pubkey', [['e', 'event-id']], Reaction),
				accountPubkey
			)
		).toBe(false);
	});

	it('does not match a reaction authored by the account', () => {
		expect(
			isNotificationEvent(
				event(accountPubkey, [['p', accountPubkey]], Reaction),
				accountPubkey
			)
		).toBe(false);
	});

	it('still matches another kind with the account in an earlier p tag', () => {
		expect(
			isNotificationEvent(
				event('another-pubkey', [
					['p', accountPubkey],
					['p', 'different-pubkey']
				]),
				accountPubkey
			)
		).toBe(true);
	});
});
