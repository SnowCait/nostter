<script lang="ts">
	import { _ } from 'svelte-i18n';
	import CustomEmoji from './CustomEmoji.svelte';
	import { Popover } from 'melt/builders';
	import { sendReaction } from '$lib/author/Reaction';
	import type * as Nostr from 'nostr-typedef';
	import { developerMode } from '$lib/stores/Preference';
	import { createRxBackwardReq, uniq } from 'rx-nostr';
	import { referencesReqEmit, rxNostr, tie } from '$lib/timelines/MainTimeline';
	import EventComponent from '../items/EventComponent.svelte';
	import { EventItem } from '$lib/Items';
	import { tap } from 'rxjs';
	import { parseEventAddress } from '$lib/nostr/protocol/event-address';
	import { auth } from '$lib/auth.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		text?: string;
		url: string;
		address?: string; // kind 30030 address
		event?: Nostr.Event;
		inline?: boolean;
	}

	let { text = '', url, address, event, inline = false }: Props = $props();

	// Workaround for inconsistent shortcodes
	let shortcode = $derived(text.startsWith(':') ? text : `:${text}:`);

	//#region Emoji set

	let emojisetEvent = $state<Nostr.Event>();

	$effect(() => {
		if (address === undefined) {
			return;
		}

		const parsed = parseEventAddress(address);
		if (!parsed) {
			return;
		}
		const { kind, pubkey, identifier } = parsed;
		const req = createRxBackwardReq();
		rxNostr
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
	});

	//#endregion

	//#region UI

	const popover = new Popover({
		closeOnOutsideClick: (element): boolean => {
			if (element instanceof HTMLElement && element.role === 'menu') {
				return false;
			}
			return true;
		}
	});

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}

	async function reaction(): Promise<void> {
		await sendReaction(signEvent, event!, shortcode, url);
		popover.open = false;
	}

	//#endregion
</script>

{#if inline}
	{#if emojisetEvent}
		<details class="emoji-set" open>
			<summary>{$_('thread.activity.emoji-details')}</summary>
			<EventComponent item={new EventItem(emojisetEvent)} readonly={false} />
		</details>
	{/if}
{:else}
	<button class="clear" {...popover.trigger}>
		<CustomEmoji {text} {url} />
	</button><!-- Workaround to eliminate extra whitespace -->{#if popover.open}
		<div {...popover.content} class="popover">
			<div {...popover.arrow}></div>
			<img src={url} alt={text} title={text} decoding="async" />
			{#if $developerMode}<div>{shortcode}</div>{/if}
			{#if event && auth.signer !== undefined}
				<button onclick={reaction}>{$_('actions.reaction.same')}</button>
			{/if}
			{#if emojisetEvent}
				<blockquote>
					<EventComponent item={new EventItem(emojisetEvent)} readonly={false} />
				</blockquote>
			{/if}
		</div>
	{/if}
{/if}

<style>
	button {
		display: inline;
	}

	.popover {
		font-size: calc(1em / var(--applied-content-font-scale, 1));
		color: var(--surface-foreground);
		background-color: var(--surface);
		border: var(--default-border);
		border-radius: var(--radius);
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.popover > * {
		margin: 0 auto;
	}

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

	img {
		max-height: 3rem;
	}

	blockquote {
		max-width: 600px;
	}
</style>
