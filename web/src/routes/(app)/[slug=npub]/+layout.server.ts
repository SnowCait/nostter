import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';
import type * as Nostr from 'nostr-typedef';
import type { LayoutServerLoad } from './$types';
import { metadataStore, storeMetadata } from '$lib/cache/Events';
import { checkRestriction } from '$lib/server/Restriction';
import { fetchMetadata } from '$lib/Api';
import { appName } from '$lib/app';
import { defaultRelays } from '$lib/Constants';
import { User } from '$lib/User';
import { robohash } from '$lib/Items';

type Data = {
	pubkey: string;
	relays: string[];
	metadataEvent: Nostr.Event | undefined;
	title: string;
	description: string;
	image?: string;
};

export const load: LayoutServerLoad<Data> = async ({ params, platform, isDataRequest }) => {
	const { pubkey, relays } = await User.decode(params.slug);
	if (pubkey === undefined) {
		error(404, 'Not Found');
	}

	await checkRestriction(pubkey, platform);

	if (isDataRequest) {
		return {
			pubkey,
			relays,
			metadataEvent: undefined,
			title: `${appName} - ghost`,
			description: ''
		};
	}

	const metadataEvent = await fetchMetadata(
		pubkey,
		relays.length > 0 ? relays : defaultRelays.filter(({ read }) => read).map(({ url }) => url)
	);

	if (metadataEvent !== undefined) {
		storeMetadata(metadataEvent);
	}

	const $metadataStore = get(metadataStore);
	const metadata = $metadataStore.get(pubkey);

	const data: Data = {
		pubkey,
		relays,
		metadataEvent,
		title: `${appName} - ${metadata?.displayName ?? 'ghost'}`,
		description: metadata?.about.replaceAll('\n', ' ') ?? ''
	};
	if (metadata !== undefined) {
		data.image = metadata.picture ?? robohash(pubkey);
	}
	return data;
};
