import { hexRegexp } from '$lib/Constants';

export type NotificationRecipient = {
	pubkey: string;
	selected: boolean;
	required: boolean;
};

export function notificationRecipients(
	tags: string[][],
	replyAuthor: string | undefined,
	quoteAuthors: string[],
	notifyQuoteAuthors: boolean,
	selections: ReadonlyMap<string, boolean>
): NotificationRecipient[] {
	const ordinary = new Set([
		...(replyAuthor === undefined ? [] : [replyAuthor]),
		...tags.filter(([name]) => name === 'p').map(([, pubkey]) => pubkey)
	]);
	return [...new Set([...ordinary, ...quoteAuthors])]
		.filter((pubkey) => hexRegexp.test(pubkey))
		.map((pubkey) => ({
			pubkey,
			required: pubkey === replyAuthor,
			selected:
				pubkey === replyAuthor ||
				(selections.get(pubkey) ?? (ordinary.has(pubkey) || notifyQuoteAuthors))
		}));
}

export function applyNotificationRecipients(
	tags: string[][],
	recipients: readonly NotificationRecipient[]
): string[][] {
	const unchecked = new Set(
		recipients
			.filter(({ selected, required }) => !selected && !required)
			.map(({ pubkey }) => pubkey)
	);
	const result = tags.filter(([name, pubkey]) => name !== 'p' || !unchecked.has(pubkey));
	const included = new Set(result.filter(([name]) => name === 'p').map(([, pubkey]) => pubkey));
	for (const { pubkey, selected, required } of recipients) {
		if ((selected || required) && !included.has(pubkey)) {
			result.push(['p', pubkey]);
		}
	}
	return result;
}
