import type { EventItem } from '$lib/Items';
import { classifyReaction, type Reaction } from '$lib/nostr/protocol/nip25';

export function groupReactions(
	items: EventItem[]
): { key: string; reaction: Reaction; items: EventItem[] }[] {
	const groups = new Map<string, { key: string; reaction: Reaction; items: EventItem[] }>();
	for (const item of items) {
		const reaction = classifyReaction(item.event.content, item.event.tags);
		const key =
			reaction.type === 'text'
				? `text:${reaction.content}`
				: reaction.type === 'emoji'
					? `emoji:${reaction.url}`
					: reaction.type;
		const group = groups.get(key);
		if (group) {
			group.items.push(item);
		} else {
			groups.set(key, { key, reaction, items: [item] });
		}
	}
	return [...groups.values()];
}
