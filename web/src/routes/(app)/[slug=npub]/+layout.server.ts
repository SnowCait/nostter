import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';
import type * as Nostr from 'nostr-typedef';
import type { LayoutServerLoad } from './$types';
import { metadataStore, storeMetadata } from '$lib/cache/Events';
import { checkRestriction } from '$lib/server/Restriction';
import { fetchMetadata } from '$lib/Api';
import { defaultRelays } from '$lib/Constants';
import { User } from '$lib/User';
import { profilePageHead } from '$lib/features/profile/presentation/profile-page-head';

type Data = {
	pubkey: string;
	profilePubkey: string;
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
			profilePubkey: pubkey,
			relays,
			metadataEvent: undefined,
			...profilePageHead()
		};
	}

	const metadataEvent = await fetchMetadata(
		pubkey,
		relays.length > 0 ? relays : defaultRelays.filter(({ read }) => read).map(({ url }) => url)
	);

	if (metadataEvent !== undefined) {
		storeMetadata(metadataEvent);
	}

	return {
		pubkey,
		profilePubkey: pubkey,
		relays,
		metadataEvent,
		...profilePageHead(get(metadataStore).get(pubkey))
	};
};
