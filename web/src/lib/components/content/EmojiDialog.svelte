<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { _ } from 'svelte-i18n';
	import type * as Nostr from 'nostr-typedef';
	import type { Reaction } from '$lib/nostr/protocol/nip25';
	import ReactionDialog from '$lib/features/reactions/presentation/ReactionDialog.svelte';
	import CustomEmoji from './CustomEmoji.svelte';

	interface Props {
		text: string;
		url?: string;
		address?: string;
		event?: Nostr.Event;
		isReaction: boolean;
	}

	let { text, url, address, event, isReaction }: Props = $props();
	let open = $state(false);
	let reaction: Reaction = $derived(
		url === undefined
			? { type: 'text', content: text }
			: { type: 'emoji', shortcode: text.slice(1, -1), url, address }
	);
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger
		class={url === undefined ? 'clear inline-emoji native-emoji' : 'clear inline-emoji'}
	>
		{#if url !== undefined}<CustomEmoji {text} {url} />{:else}{text}{/if}
	</Dialog.Trigger><!-- Keep adjacent emojis from gaining whitespace. --><ReactionDialog
		title={$_(isReaction ? 'thread.activity.reactions' : 'emoji.title')}
		{reaction}
		{event}
		onSent={() => (open = false)}
	/>
</Dialog.Root>

<style>
	:global(.inline-emoji) {
		display: inline;
	}
	:global(.inline-emoji.native-emoji) {
		color: inherit;
		font-weight: inherit;
	}
	:global(.inline-emoji.native-emoji:focus-visible) {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
</style>
