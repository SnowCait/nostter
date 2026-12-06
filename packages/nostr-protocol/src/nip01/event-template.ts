import type { EventTemplate } from 'nostr-tools/pure';

export function validateEventTemplate(event: unknown): event is EventTemplate {
	if (!event || typeof event !== 'object') {
		return false;
	}
	const { kind, content, created_at, tags } = event as Partial<EventTemplate>;
	if (
		typeof kind !== 'number' ||
		typeof content !== 'string' ||
		typeof created_at !== 'number' ||
		!Array.isArray(tags)
	) {
		return false;
	}
	for (const tag of tags) {
		if (!Array.isArray(tag)) {
			return false;
		}
		for (const value of tag) {
			if (typeof value !== 'string') {
				return false;
			}
		}
	}
	return true;
}
