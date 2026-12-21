<script lang="ts">
	import { _ } from 'svelte-i18n';
	import type * as Nostr from 'nostr-typedef';
	import { createRxBackwardReq, uniq } from 'rx-nostr';
	import { tap } from 'rxjs';
	import { referencesReqEmit, rxNostr, tie } from '$lib/timelines/MainTimeline';
	import { parseEventAddress } from '$lib/nostr/protocol/event-address';
	import { EventItem } from '$lib/Items';
	import EventComponent from '../items/EventComponent.svelte';

	interface Props {
		address?: string;
		collapsible?: boolean;
	}

	let { address, collapsible = false }: Props = $props();
	let emojisetEvent = $state<Nostr.Event>();

	$effect(() => {
		emojisetEvent = undefined;
		if (address === undefined) {
			return;
		}
		const parsed = parseEventAddress(address);
		if (!parsed) {
			return;
		}
		const { kind, pubkey, identifier } = parsed;
		const req = createRxBackwardReq();
		const subscription = rxNostr
			.use(req)
			.pipe(
				tie,
				uniq(),
				tap(({ event }) => referencesReqEmit(event))
			)
			.subscribe(({ event }) => {
				emojisetEvent = event;
			});
		req.emit([{ kinds: [kind], authors: [pubkey], '#d': [identifier] }]);
		req.over();
		return () => subscription.unsubscribe();
	});
</script>

{#if emojisetEvent}
	{#if collapsible}
		<details class="emoji-set" open>
			<summary>{$_('thread.activity.emoji-details')}</summary>
			<EventComponent item={new EventItem(emojisetEvent)} readonly={false} />
		</details>
	{:else}
		<blockquote>
			<EventComponent item={new EventItem(emojisetEvent)} readonly={false} />
		</blockquote>
	{/if}
{/if}

<style>
	.emoji-set {
		margin-bottom: 0.75rem;
		color: var(--accent-gray);
		font-size: 0.875rem;
	}
	.emoji-set summary {
		cursor: pointer;
	}
	.emoji-set :global(article) {
		margin-top: 0.5rem;
	}
	blockquote {
		margin: 0 auto;
		max-width: 600px;
	}
</style>
