<script lang="ts">
	import { _ } from 'svelte-i18n';
	import CustomEmoji from './CustomEmoji.svelte';
	import CustomEmojiSet from './CustomEmojiSet.svelte';
	import { Popover } from 'melt/builders';
	import { sendReaction } from '$lib/author/Reaction';
	import type * as Nostr from 'nostr-typedef';
	import { developerMode } from '$lib/stores/Preference';
	import { auth } from '$lib/auth.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		text: string;
		url?: string;
		address?: string; // kind 30030 address
		event?: Nostr.Event;
	}

	let { text, url, address, event }: Props = $props();

	// Workaround for inconsistent shortcodes
	let content = $derived(url === undefined || text.startsWith(':') ? text : `:${text}:`);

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
		await sendReaction(signEvent, event!, content, url);
		popover.open = false;
	}

	//#endregion
</script>

<button class="clear" class:native-emoji={url === undefined} {...popover.trigger}>
	{#if url !== undefined}<CustomEmoji {text} {url} />{:else}{text}{/if}
</button><!-- Workaround to eliminate extra whitespace -->{#if popover.open}
	<div {...popover.content} class="popover">
		<div {...popover.arrow}></div>
		{#if url !== undefined}
			<img src={url} alt={text} title={text} decoding="async" />
			{#if $developerMode}<div>{content}</div>{/if}
		{:else}
			<span class="native-emoji-preview">{text}</span>
		{/if}
		{#if event && auth.signer !== undefined}
			<button onclick={reaction}>{$_('actions.reaction.same')}</button>
		{/if}
		{#if url !== undefined}<CustomEmojiSet {address} />{/if}
	</div>
{/if}

<style>
	button {
		display: inline;
	}

	.native-emoji {
		color: inherit;
		font-weight: inherit;
	}
	.native-emoji:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
	.native-emoji-preview {
		font-size: 3rem;
		line-height: 1;
	}

	.popover {
		font-size: calc(1em / var(--applied-content-font-scale, 1));
		color: var(--surface-foreground);
		background-color: var(--surface);
		border: var(--default-border);
		border-radius: var(--radius);
		max-height: var(--melt-popover-available-height);
		overflow-y: auto;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.popover > * {
		margin: 0 auto;
	}

	img {
		max-height: 3rem;
	}
</style>
