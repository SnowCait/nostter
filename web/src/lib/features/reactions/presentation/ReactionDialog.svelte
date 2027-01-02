<script lang="ts">
	import { _ } from 'svelte-i18n';
	import type * as Nostr from 'nostr-typedef';
	import type { Snippet } from 'svelte';
	import { IconHeart, IconHeartBroken } from '@tabler/icons-svelte-runes';
	import { auth } from '$lib/auth.svelte';
	import { sendReaction } from '$lib/author/Reaction';
	import type { Reaction } from '$lib/nostr/protocol/nip25';
	import ActivityDialog from '$lib/components/shared/ActivityDialog.svelte';
	import CustomEmoji from '$lib/components/content/CustomEmoji.svelte';
	import CustomEmojiSet from '$lib/components/content/CustomEmojiSet.svelte';

	interface Props {
		title: string;
		reaction: Reaction;
		event?: Nostr.Event;
		userCount?: number;
		onSent?: () => void;
		children?: Snippet;
	}

	let { title, reaction, event, userCount, onSent, children }: Props = $props();
	let nativeEmoji = $derived(
		reaction.type === 'text' && /^\p{RGI_Emoji}$/v.test(reaction.content)
	);

	async function react() {
		const signer = auth.signer;
		if (!event || !signer) {
			return;
		}
		const content =
			reaction.type === 'like'
				? '+'
				: reaction.type === 'dislike'
					? '-'
					: reaction.type === 'emoji'
						? `:${reaction.shortcode}:`
						: reaction.content;
		await sendReaction(
			(template) => signer.signEvent(template),
			event,
			content,
			reaction.type === 'emoji' ? reaction.url : undefined
		);
		onSent?.();
	}
</script>

<ActivityDialog {title}>
	<div class="reaction-summary">
		<div class="reaction-detail" class:text-reaction={reaction.type === 'text' && !nativeEmoji}>
			{#if reaction.type === 'like'}<span
					class="reaction-heart"
					role="img"
					aria-label={$_('thread.activity.like')}
				>
					<IconHeart size={48} />
				</span>
			{:else if reaction.type === 'dislike'}<span
					class="reaction-heart"
					role="img"
					aria-label={$_('thread.activity.dislike')}
				>
					<IconHeartBroken size={48} />
				</span>
			{:else if reaction.type === 'emoji'}<span class="reaction-image">
					<CustomEmoji url={reaction.url} text={reaction.shortcode} />
				</span>
			{:else if nativeEmoji}<span class="reaction-native">{reaction.content}</span>
			{:else}{reaction.content}{/if}
		</div>
		{#if reaction.type === 'emoji' || userCount !== undefined}
			<div class="reaction-meta">
				{#if reaction.type === 'emoji'}
					<div class="reaction-shortcode">:{reaction.shortcode}:</div>
				{/if}
				{#if userCount !== undefined}
					<span class="reaction-people">
						{$_('thread.activity.people', {
							values: { count: userCount }
						})}
					</span>
				{/if}
			</div>
		{/if}
		{#if event && auth.signer}
			<button
				class="react-button button-outlined"
				onclick={react}
				aria-label={reaction.type === 'text' && !nativeEmoji
					? $_('thread.activity.react-same')
					: $_('thread.activity.react-label', {
							values: {
								reaction:
									reaction.type === 'like'
										? $_('thread.activity.like')
										: reaction.type === 'dislike'
											? $_('thread.activity.dislike')
											: reaction.type === 'emoji'
												? `:${reaction.shortcode}:`
												: reaction.content
							}
						})}
			>
				{#if reaction.type === 'text' && !nativeEmoji}
					{$_('thread.activity.react-same')}
				{:else}
					{@const label = $_('thread.activity.react-label', {
						values: { reaction: '\uFFFC' }
					}).split('\uFFFC')}
					{label[0]}
					{#if reaction.type === 'like'}<IconHeart size={16} />
					{:else if reaction.type === 'dislike'}<IconHeartBroken size={16} />
					{:else if reaction.type === 'emoji'}<CustomEmoji
							url={reaction.url}
							text={reaction.shortcode}
						/>
					{:else}{reaction.content}{/if}
					{label[1]}
				{/if}
			</button>
		{/if}
	</div>
	{#if reaction.type === 'emoji' && reaction.address}
		<CustomEmojiSet address={reaction.address} collapsible />
	{/if}
	{@render children?.()}
</ActivityDialog>

<style>
	.reaction-summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 0;
	}
	.reaction-detail {
		min-width: 0;
	}
	.reaction-detail.text-reaction {
		max-height: min(5.25rem, 16dvh);
		overflow-y: auto;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.reaction-heart {
		display: flex;
		color: var(--pink);
	}
	.reaction-native {
		font-size: 3rem;
		line-height: 1;
	}
	.reaction-image :global(img) {
		max-width: 3rem;
		max-height: 3rem;
		object-fit: contain;
	}
	.reaction-meta {
		flex-shrink: 0;
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.reaction-people {
		color: var(--accent-gray);
		font-size: 0.875rem;
	}
	.react-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		max-width: 100%;
		padding: 0.35rem 0.75rem;
		margin-left: auto;
	}
	.react-button :global(img) {
		width: 1em;
		height: 1em;
		object-fit: contain;
	}
</style>
