import { describe, expect, it } from 'vitest';
import { classifyReaction, getReactionTargetEventId } from './nip25';

const targetId1 = 'a'.repeat(64);
const targetId2 = 'b'.repeat(64);

describe('getReactionTargetEventId', () => {
	it('returns a single valid event ID', () => {
		expect(getReactionTargetEventId([['e', targetId1]])).toBe(targetId1);
	});

	it('returns the last valid event ID of multiple e tags', () => {
		expect(
			getReactionTargetEventId([
				['e', targetId1],
				['e', targetId2]
			])
		).toBe(targetId2);
	});

	it('ignores an empty value', () => {
		expect(
			getReactionTargetEventId([
				['e', ''],
				['e', targetId1]
			])
		).toBe(targetId1);
	});

	it('ignores a missing value', () => {
		expect(getReactionTargetEventId([['e'], ['e', targetId1]])).toBe(targetId1);
	});

	it('ignores a non-hex value', () => {
		expect(
			getReactionTargetEventId([
				['e', 'g'.repeat(64)],
				['e', targetId1]
			])
		).toBe(targetId1);
	});

	it('ignores 63-character and 65-character values', () => {
		expect(
			getReactionTargetEventId([
				['e', 'a'.repeat(63)],
				['e', targetId1]
			])
		).toBe(targetId1);
		expect(
			getReactionTargetEventId([
				['e', 'a'.repeat(65)],
				['e', targetId1]
			])
		).toBe(targetId1);
	});

	it('ignores an uppercase hex value', () => {
		expect(
			getReactionTargetEventId([
				['e', 'A'.repeat(64)],
				['e', targetId1]
			])
		).toBe(targetId1);
	});

	it('returns an earlier valid event ID when the last e tag is invalid', () => {
		expect(
			getReactionTargetEventId([
				['e', targetId1],
				['e', 'invalid']
			])
		).toBe(targetId1);
	});

	it('returns undefined when there is no valid event ID', () => {
		expect(getReactionTargetEventId([])).toBe(undefined);
		expect(getReactionTargetEventId([['e', '']])).toBe(undefined);
		expect(getReactionTargetEventId([['e']])).toBe(undefined);
		expect(getReactionTargetEventId([['e', 'g'.repeat(64)]])).toBe(undefined);
		expect(getReactionTargetEventId([['e', 'A'.repeat(64)]])).toBe(undefined);
	});

	it('ignores non-e tags', () => {
		expect(
			getReactionTargetEventId([
				['p', targetId1],
				['t', targetId1]
			])
		).toBe(undefined);
	});
});

describe('classifyReaction', () => {
	const url = 'https://example.com/smile.png';
	const address = `30030:${'a'.repeat(64)}:set`;

	it('classifies likes, dislikes, and ordinary text', () => {
		for (const content of ['', '+']) {
			expect(classifyReaction(content, [])).toEqual({ type: 'like' });
		}
		expect(classifyReaction('-', [])).toEqual({ type: 'dislike' });
		for (const content of ['👍', url]) {
			expect(classifyReaction(content, [])).toEqual({ type: 'text', content });
		}
	});

	it('uses the first valid matching emoji tag and preserves its valid address', () => {
		expect(
			classifyReaction(':smile:', [
				['emoji', 'smile', 'invalid'],
				['emoji', 'other', url],
				['emoji', 'smile', url, address],
				['emoji', 'smile', 'https://example.com/other.png']
			])
		).toEqual({ type: 'emoji', shortcode: 'smile', url, address });
	});

	it('falls back to text when no valid emoji tag matches', () => {
		const cases: [string, string[][]][] = [
			[':bad!:', [['emoji', 'bad!', url]]],
			[':smile:', [['emoji', 'smile', 'not a url']]],
			[':smile:', [['emoji', 'other', url]]]
		];
		for (const [content, tags] of cases) {
			expect(classifyReaction(content, tags)).toEqual({ type: 'text', content });
		}
	});

	it('omits missing or invalid emoji set addresses', () => {
		for (const address of [
			undefined,
			`30030:${'A'.repeat(64)}:set`,
			`1:${'a'.repeat(64)}:set`
		]) {
			const tag = ['emoji', 'smile', url];
			if (address !== undefined) {
				tag.push(address);
			}
			expect(classifyReaction(':smile:', [tag])).toEqual({
				type: 'emoji',
				shortcode: 'smile',
				url,
				address: undefined
			});
		}
	});
});
