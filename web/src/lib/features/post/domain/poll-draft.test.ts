import { describe, expect, it } from 'vitest';
import { getValidPollDraft, type PollDraft } from './poll-draft';

const now = 1800000000;
const draft: PollDraft = {
	options: [' First ', 'Second', 'Second'],
	type: 'multiplechoice',
	days: 1,
	hours: 2,
	minutes: 3
};

describe('poll draft', () => {
	it('calculates the end timestamp from the posting time and preserves distinct options', () => {
		expect(getValidPollDraft(draft, now)).toEqual({
			options: ['First', 'Second', 'Second'],
			type: 'multiplechoice',
			endsAt: 1800093780
		});
		expect(getValidPollDraft(draft, now + 60)?.endsAt).toBe(1800093840);
	});

	it.each<Partial<PollDraft>>([
		{ options: ['one'] },
		{ options: ['one', ' '] },
		{ days: 0, hours: 0, minutes: 0 },
		{ days: -1 },
		{ hours: 0.5 }
	])('rejects incomplete or unusable poll drafts: %j', (patch) => {
		expect(getValidPollDraft({ ...draft, ...patch }, now)).toBeUndefined();
	});
});
