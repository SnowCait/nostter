import { describe, expect, it } from 'vitest';
import { finalizeEvent } from 'nostr-tools';
import { Poll, PollResponse, ShortTextNote } from 'nostr-tools/kinds';
import { createPollResultCounter, pollResponseFilter, pollTags } from './nip88';

const secret = (value: number) => new Uint8Array(32).fill(value);
const poll = (omitTags: string[] = [], type: 'singlechoice' | 'multiplechoice' = 'singlechoice') =>
	finalizeEvent(
		{
			kind: Poll,
			content: 'Lunch?',
			created_at: 100,
			tags: pollTags(['Pizza', 'Pasta', 'Curry'], ['wss://poll.example/'], type, 200).filter(
				([name]) => !omitTags.includes(name)
			)
		},
		secret(1)
	);
const response = (pollId: string, key: number, time: number, choices: string[]) =>
	finalizeEvent(
		{
			kind: PollResponse,
			content: '',
			created_at: time,
			tags: [['e', pollId], ...choices.map((id) => ['response', id])]
		},
		secret(key)
	);

describe('pollResponseFilter', () => {
	it('requests responses for the poll, including its deadline', () => {
		const event = poll();
		expect(pollResponseFilter(event)).toEqual({
			kinds: [PollResponse],
			'#e': [event.id],
			until: 200
		});
	});

	it('does not set an upper bound when the poll has no deadline', () => {
		const event = poll(['endsAt']);
		expect(pollResponseFilter(event)).toEqual({
			kinds: [PollResponse],
			'#e': [event.id]
		});
	});
});

describe('createPollResultCounter', () => {
	it('counts only the latest in-deadline response per pubkey and only the first choice by default', () => {
		const event = poll(['polltype']);
		const old = response(event.id, 2, 120, ['1']);
		const latest = response(event.id, 2, 200, ['2', '1']);
		const late = response(event.id, 2, 201, ['3']);
		const duplicate = response(event.id, 3, 140, ['1', '2']);
		const otherPoll = response('a'.repeat(64), 4, 150, ['1']);
		const otherKind = finalizeEvent(
			{
				kind: ShortTextNote,
				content: '',
				created_at: 150,
				tags: [
					['e', event.id],
					['response', '3']
				]
			},
			secret(5)
		);
		const invalidFirstChoice = response(event.id, 6, 150, ['unknown', '3']);
		const counter = createPollResultCounter(event);
		counter.add(old);
		expect(counter.counts).toEqual(
			new Map([
				['1', 1],
				['2', 0],
				['3', 0]
			])
		);
		counter.add(latest);
		expect(counter.counts).toEqual(
			new Map([
				['1', 0],
				['2', 1],
				['3', 0]
			])
		);
		for (const response of [
			late,
			old,
			duplicate,
			duplicate,
			otherPoll,
			otherKind,
			invalidFirstChoice
		]) {
			counter.add(response);
		}
		expect(counter.counts).toEqual(
			new Map([
				['1', 1],
				['2', 1],
				['3', 0]
			])
		);
	});

	it('counts each selected option at most once per latest multiple-choice response', () => {
		const event = poll([], 'multiplechoice');
		const counter = createPollResultCounter(event);
		counter.add(response(event.id, 2, 120, ['2']));
		counter.add(response(event.id, 2, 160, ['1', '3', '3', 'unknown']));
		counter.add(response(event.id, 2, 120, ['2']));
		counter.add(response(event.id, 3, 150, ['3', '2']));
		expect(counter.counts).toEqual(
			new Map([
				['1', 1],
				['2', 1],
				['3', 2]
			])
		);
	});

	it('returns zero for every option when no responses exist', () => {
		expect(createPollResultCounter(poll()).counts).toEqual(
			new Map([
				['1', 0],
				['2', 0],
				['3', 0]
			])
		);
	});
});
