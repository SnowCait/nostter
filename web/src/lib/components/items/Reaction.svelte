<script lang="ts">
	import type { EventItem, Item } from '$lib/Items';
	import { eventItemStore, metadataStore } from '$lib/cache/Events';
	import IconCodeDots from '@tabler/icons-svelte-runes/icons/code-dots';
	import IconHeart from '@tabler/icons-svelte-runes/icons/heart';
	import IconHeartBroken from '@tabler/icons-svelte-runes/icons/heart-broken';
	import { nip19 } from 'nostr-tools';
	import { deletedEventIdsByPubkey } from '$lib/features/event-deletion/application/deletion-state';
	import { isMuteEvent } from '$lib/stores/Author';
	import { developerMode } from '$lib/stores/Preference';
	import CreatedAt from '$lib/components/CreatedAt.svelte';
	import NoteLink from './NoteLink.svelte';
	import EventComponent from './EventComponent.svelte';
	import Content from '$lib/components/Content.svelte';
	import OnelineProfile from '../profile/OnelineProfile.svelte';
	import DeletedContent from './DeletedContent.svelte';
	import MutedContent from './MutedContent.svelte';
	import SeenOnRelays from '../SeenOnRelays.svelte';
	import { getSeenOnRelays } from '$lib/timelines/MainTimeline';

	interface Props {
		item: Item;
		readonly: boolean;
		createdAtFormat?: 'auto' | 'time';
	}

	let { item, readonly, createdAtFormat = 'auto' }: Props = $props();

	let { event } = $derived(item);

	let metadata = $derived($metadataStore.get(event.pubkey));
	let nevent = $derived(
		nip19.neventEncode({
			id: event.id,
			relays: getSeenOnRelays(event.id),
			author: event.pubkey,
			kind: event.kind
		})
	);

	let originalEvent: EventItem | undefined = $state();
	let jsonDisplay = $state(false);

	let eTags = $derived(
		event.tags.filter(([tagName, tagContent]) => tagName === 'e' && tagContent !== undefined)
	);
	let originalTag = $derived(eTags.at(eTags.length - 1));

	$effect(() => {
		if (originalTag !== undefined) {
			originalEvent = $eventItemStore.get(originalTag[1]);
		}
	});

	const toggleJsonDisplay = () => {
		jsonDisplay = !jsonDisplay;
	};
</script>

<article class="timeline-item">
	<div
		class="content"
		class:heart={event.content === '+' || event.content === '' || event.content === '-'}
	>
		{#if event.content === '+' || event.content === ''}
			<IconHeart size={18} />
		{:else if event.content === '-'}
			<IconHeartBroken size={18} />
		{:else}
			<Content
				content={event.content}
				tags={event.tags}
				event={originalEvent?.event}
				isReaction={true}
			/>
		{/if}
	</div>
	<div>by</div>
	<div class="profile">
		<a href="/{nip19.npubEncode(event.pubkey)}">
			<OnelineProfile pubkey={event.pubkey} />
		</a>
	</div>
	{#if $developerMode}
		<div class="json-button right">
			<button class="clear" onclick={toggleJsonDisplay}>
				<IconCodeDots size={18} />
			</button>
		</div>
	{/if}
	<div class="created-at" class:right={!$developerMode}>
		<CreatedAt createdAt={event.created_at} format={createdAtFormat} />
	</div>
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
{#if originalEvent !== undefined}
	{#if $deletedEventIdsByPubkey.get(item.event.pubkey)?.has(originalEvent.id)}
		<DeletedContent />
	{:else if isMuteEvent(originalEvent.event)}
		<MutedContent />
	{:else}
		<EventComponent item={originalEvent} {readonly} {createdAtFormat} />
	{/if}
{:else if originalTag !== undefined}
	<NoteLink eventId={originalTag[1]} />
{/if}

<style>
	article {
		display: flex;
		flex-direction: row;
		gap: 0.2rem;
		font-size: calc(1em * var(--content-font-scale) / var(--applied-content-font-scale, 1));
	}

	.content {
		--applied-content-font-scale: var(--content-font-scale);
	}

	.json-button {
		margin: auto 0;
	}

	button {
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

	.heart {
		color: var(--pink);
	}
</style>
