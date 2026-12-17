import { isValidEventId } from './event-id';
import { filterEmojiTags } from './nip30';
import { emojisetAddressRegexp } from '$lib/Constants';

export type Reaction =
	| { type: 'like' }
	| { type: 'dislike' }
	| { type: 'text'; content: string }
	| { type: 'emoji'; shortcode: string; url: string; address?: string };

export function classifyReaction(content: string, tags: string[][]): Reaction {
	if (content === '' || content === '+') {
		return { type: 'like' };
	}
	if (content === '-') {
		return { type: 'dislike' };
	}
	const emojiTag = filterEmojiTags(tags).find(([, shortcode]) => `:${shortcode}:` === content);
	if (emojiTag !== undefined) {
		const [, shortcode, url, address] = emojiTag;
		return {
			type: 'emoji',
			shortcode,
			url,
			address:
				address !== undefined && emojisetAddressRegexp.test(address) ? address : undefined
		};
	}
	return { type: 'text', content };
}

export function getReactionTargetEventId(tags: string[][]): string | undefined {
	return tags.findLast(([name, value]) => name === 'e' && isValidEventId(value))?.[1];
}
