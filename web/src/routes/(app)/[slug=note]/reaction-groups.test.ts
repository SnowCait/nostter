import { describe, expect, it } from 'vitest';
import { EventItem } from '$lib/Items';
import { groupReactions } from './reaction-groups';

function item(id: string, content: string, tags: string[][] = []): EventItem {
	return new EventItem({ id, pubkey: '', sig: '', kind: 7, created_at: 0, content, tags });
}

describe('groupReactions', () => {
	it('groups by reaction type and content while preserving input order and first emoji metadata', () => {
		const url = 'https://example.com/emoji.png';
		const address = `30030:${'a'.repeat(64)}:set`;
		const textUrl = item('1', url);
		const firstEmoji = item('2', ':one:', [['emoji', 'one', url, address]]);
		const like = item('3', '');
		const text = item('4', '👍');
		const secondEmoji = item('5', ':two:', [['emoji', 'two', url]]);
		const secondText = item('6', '👍');
		const secondLike = item('7', '+');
		const dislike = item('8', '-');
		const groups = groupReactions([
			textUrl,
			firstEmoji,
			like,
			text,
			secondEmoji,
			secondText,
			secondLike,
			dislike
		]);
		expect(groups).toEqual([
			{ reaction: { type: 'text', content: url }, items: [textUrl] },
			{
				reaction: { type: 'emoji', shortcode: 'one', url, address },
				items: [firstEmoji, secondEmoji]
			},
			{ reaction: { type: 'like' }, items: [like, secondLike] },
			{ reaction: { type: 'text', content: '👍' }, items: [text, secondText] },
			{ reaction: { type: 'dislike' }, items: [dislike] }
		]);
	});
});
