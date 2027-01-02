<script lang="ts">
	import { _ } from 'svelte-i18n';
	import type * as Nostr from 'nostr-typedef';
	import { nip19 } from 'nostr-tools';
	import { acceptBadge, profileBadgesEvent } from '$lib/author/ProfileBadges';
	import { replaceableEventsStore, metadataStore } from '$lib/cache/Events';
	import { filterTags } from '$lib/EventHelper';
	import { getEventAddress } from '$lib/nostr/protocol/event-address';
	import { type Item } from '$lib/Items';
	import { developerMode } from '$lib/stores/Preference';
	import IconCodeDots from '@tabler/icons-svelte-runes/icons/code-dots';
	import IconAward from '@tabler/icons-svelte-runes/icons/award';
	import IconCheck from '@tabler/icons-svelte-runes/icons/check';
	import BadgeDefinition from './BadgeDefinition.svelte';
	import CreatedAt from '../CreatedAt.svelte';
	import OnelineProfile from '../profile/OnelineProfile.svelte';
	import { getSeenOnRelays } from '$lib/timelines/MainTimeline';
	import SeenOnRelays from '../SeenOnRelays.svelte';
	import { auth } from '$lib/auth.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		item: Item;
		readonly: boolean;
		createdAtFormat?: 'auto' | 'time';
	}

	let { item, readonly, createdAtFormat = 'auto' }: Props = $props();

	let { event } = $derived(item);
	let aTagContents = $derived(filterTags('a', event.tags));

	let metadata = $derived($metadataStore.get(event.pubkey));
	let nevent = $derived(
		nip19.neventEncode({
			id: event.id,
			relays: getSeenOnRelays(event.id),
			author: event.pubkey,
			kind: event.kind
		})
	);
	let badgeDefinitions = $derived(
		aTagContents
			.map((a) => $replaceableEventsStore.get(a))
			.filter((event): event is Nostr.Event => event !== undefined)
	);
	let myBadgeDefinitionsA = $derived(filterTags('a', $profileBadgesEvent?.tags ?? []));

	let jsonDisplay = $state(false);

	const toggleJsonDisplay = () => {
		jsonDisplay = !jsonDisplay;
	};

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}

	function accept(badgeDefinitionEvent: Nostr.Event): void {
		console.log('[badge accept]', badgeDefinitionEvent, event);

		const a = getEventAddress(badgeDefinitionEvent);
		acceptBadge(signEvent, a, event.id);
	}
</script>

<article class="timeline-item">
	<header>
		<div>
			<IconAward size={18} color="var(--orange)" />
		</div>
		<div>by</div>
		<div class="profile">
			<a href="/{nip19.npubEncode(event.pubkey)}">
				<OnelineProfile pubkey={event.pubkey} />
			</a>
		</div>
		{#if $developerMode}
			<div class="json-button right">
				<button onclick={toggleJsonDisplay} class="clear">
					<IconCodeDots size={18} />
				</button>
			</div>
		{/if}
		<div class="created-at" class:right={!$developerMode}>
			<CreatedAt createdAt={event.created_at} format={createdAtFormat} />
		</div>
	</header>
	<main>
		{#each badgeDefinitions as event}
			<BadgeDefinition {event}>
				{#if !readonly && auth.signer !== undefined}
					{@const own = myBadgeDefinitionsA.includes(getEventAddress(event))}
					{#if own}
						<span class="accepted">
							<IconCheck size={16} aria-hidden="true" />
							{$_('badge.accepted')}
						</span>
					{:else}
						<button class="round" onclick={() => accept(event)}>
							{$_('badge.accept')}
						</button>
					{/if}
				{/if}
			</BadgeDefinition>
		{/each}
	</main>
</article>
{#if jsonDisplay}
	<div class="develop">
		<h5>Event ID</h5>
		<div>{nip19.noteEncode(event.id)}</div>
		<div>{nevent}</div>
		<h5>Event JSON</h5>
		<code>{JSON.stringify(event, null, 2)}</code>
		<h5>User ID</h5>
		<div>{nip19.npubEncode(event.pubkey)}</div>
		<h5>User JSON</h5>
		<code>{JSON.stringify(metadata?.content, null, 2)}</code>
		<SeenOnRelays id={event.id} />
		<div>
			Open in <a
				href="https://koteitan.github.io/nostr-post-checker/?hideform&eid={nevent}&kind={event.kind}"
				target="_blank"
				rel="noopener noreferrer"
			>
				nostr-post-checker
			</a>
		</div>
	</div>
{/if}

<style>
	/* Only the date is content, and CreatedAt applies the scale by itself */
	article {
		font-size: calc(1em / var(--applied-content-font-scale, 1));
	}

	header {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.2rem;
	}

	main {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		margin-top: 0.5rem;
	}

	.accepted {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		color: var(--accent-gray);
		font-size: 0.875em;
	}

	.json-button {
		margin: auto 0;
	}

	.json-button button {
		color: var(--accent-gray);
		display: flex;
	}

	.profile {
		overflow: hidden;
		text-overflow: ellipsis;
		text-wrap: nowrap;
	}

	.profile a {
		text-decoration: none;
	}

	.right {
		margin-left: auto;
	}
</style>
