<script lang="ts">
	import { getListTitle } from '$lib/List';
	import type * as Nostr from 'nostr-typedef';
	import CustomEmojiMenuButton from '../actions/CustomEmojiMenuButton.svelte';
	import CustomEmojiStarButton from '../actions/CustomEmojiStarButton.svelte';
	import CustomEmoji from '../content/CustomEmoji.svelte';
	import IconMoodSmile from '@tabler/icons-svelte-runes/icons/mood-smile';
	import OnelineProfile from '../profile/OnelineProfile.svelte';

	interface Props {
		event: Nostr.Event;
	}

	let { event }: Props = $props();

	let title = $derived(getListTitle(event.tags));
</script>

<article class="timeline-item">
	<h1>
		<IconMoodSmile />
		<div>{title}</div>
		<div class="actions">
			<CustomEmojiStarButton {event} />
			<CustomEmojiMenuButton {event} />
		</div>
	</h1>

	<div>
		<span>by</span>
		<span><OnelineProfile pubkey={event.pubkey} /></span>
	</div>

	<ul>
		{#each event.tags.filter(([tagName, shortcode, imageUrl]) => tagName === 'emoji' && shortcode !== undefined && imageUrl !== undefined) as tag}
			<CustomEmoji text={tag[1]} url={tag[2]} />
		{/each}
	</ul>
</article>

<style>
	h1 {
		font-size: 1.5rem;
		color: var(--foreground);
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}

	h1 > div:not(.actions) {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.actions {
		margin-left: auto;
		display: flex;
		flex-shrink: 0;
		align-items: center;
		gap: 0.5rem;
	}

	ul {
		list-style: none;
		margin: 1rem auto;
		display: flex;
		flex-wrap: wrap;
	}
</style>
