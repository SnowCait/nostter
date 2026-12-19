<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { _ } from 'svelte-i18n';
	import * as nip19 from 'nostr-tools/nip19';
	import type * as Nostr from 'nostr-typedef';
	import { IconBolt, IconHeart, IconHeartBroken, IconRepeat } from '@tabler/icons-svelte-runes';
	import { ZapEventItem, type EventItem } from '$lib/Items';
	import type { Reaction } from '$lib/nostr/protocol/nip25';
	import { isValidPubkey } from '$lib/nostr/protocol/pubkey';
	import { metadataStore } from '$lib/cache/Events';
	import { getSeenOnRelays } from '$lib/timelines/MainTimeline';
	import ProfileIcon from '$lib/components/profile/ProfileIcon.svelte';
	import ProfileName from '$lib/components/profile/ProfileName.svelte';
	import CustomEmoji from '$lib/components/content/CustomEmoji.svelte';
	import CustomEmojiPopup from '$lib/components/content/CustomEmojiPopup.svelte';

	interface Props {
		reposts: EventItem[];
		reactions: { key: string; reaction: Reaction; items: EventItem[] }[];
		zaps: ZapEventItem[];
		event?: Nostr.Event;
	}

	let { reposts, reactions, zaps, event }: Props = $props();
	let total = $derived(zaps.reduce((sum, zap) => sum + (zap.amount ?? 0), 0));
</script>

{#snippet panel(title: string, entries: EventItem[], reaction?: Reaction, zapList = false)}
	<Dialog.Portal>
		<Dialog.Overlay class="thread-activity-overlay" />
		<Dialog.Content class="thread-activity-dialog card" aria-describedby={undefined}>
			<div class="dialog-heading">
				<Dialog.Title level={2} class="activity-title">
					{title}{#if reaction}
						{` · ${entries.length}`}
						<span class="reaction-detail">
							{#if reaction.type === 'like'}<span
									role="img"
									aria-label={$_('thread.activity.like')}
									><IconHeart size={20} /></span
								>
							{:else if reaction.type === 'dislike'}<span
									role="img"
									aria-label={$_('thread.activity.dislike')}
									><IconHeartBroken size={20} /></span
								>
							{:else if reaction.type === 'emoji'}:{reaction.shortcode}:
							{:else}{reaction.content}{/if}
						</span>
					{/if}
				</Dialog.Title>
				<Dialog.Close class="button-outlined">{$_('thread.activity.close')}</Dialog.Close>
			</div>
			{#if zapList}
				<p>
					{$_('thread.activity.zap-summary', {
						values: { amount: total.toLocaleString(), count: zaps.length }
					})}
				</p>
			{/if}
			<ul class="clear activity-users">
				{#each entries as entry (entry.event.id)}
					{@const pubkey =
						entry instanceof ZapEventItem
							? (entry.requestEvent?.pubkey ?? entry.event.pubkey)
							: entry.event.pubkey}
					<li>
						{#if isValidPubkey(pubkey)}
							{@const metadata = $metadataStore.get(pubkey)}
							<a
								class="profile"
								href="/{metadata === undefined
									? nip19.npubEncode(pubkey)
									: nip19.nprofileEncode({
											pubkey,
											relays: getSeenOnRelays(metadata.event.id)
										})}"
							>
								<ProfileIcon {pubkey} width="36px" height="36px" />
								<ProfileName {pubkey} />
							</a>
						{:else}
							<span>{$_('thread.activity.unknown-user')}</span>
						{/if}
						{#if entry instanceof ZapEventItem}
							<div class="zap-details">
								<span
									>{entry.amount === undefined
										? $_('thread.activity.unknown')
										: `${entry.amount.toLocaleString()} sats`}</span
								>
								{#if entry.comment}<p>{entry.comment}</p>{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ul>
			{#if reaction?.type === 'emoji'}
				<CustomEmojiPopup
					url={reaction.url}
					text={reaction.shortcode}
					address={reaction.address}
					{event}
				/>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
{/snippet}

{#if reposts.length || reactions.length || zaps.length}
	<div class="thread-activity">
		{#if reposts.length}
			<Dialog.Root>
				<Dialog.Trigger
					class="activity-pill repost"
					aria-label="{$_('thread.activity.reposts')}: {reposts.length}"
				>
					<IconRepeat size={18} /> <span>{reposts.length}</span>
				</Dialog.Trigger>
				{@render panel($_('thread.activity.reposts'), reposts)}
			</Dialog.Root>
		{/if}
		{#each reactions as { key, reaction, items } (key)}
			<Dialog.Root>
				<Dialog.Trigger
					class="activity-pill reaction"
					aria-label="{$_('thread.activity.reactions')}: {reaction.type === 'text'
						? reaction.content
						: reaction.type === 'emoji'
							? reaction.shortcode
							: reaction.type}, {items.length}"
				>
					{#if reaction.type === 'like'}<IconHeart size={18} />
					{:else if reaction.type === 'dislike'}<IconHeartBroken size={18} />
					{:else if reaction.type === 'emoji'}<CustomEmoji
							url={reaction.url}
							text={reaction.shortcode}
						/>
					{:else}<span class="reaction-text">{reaction.content}</span>{/if}
					<span class="count">{items.length}</span>
				</Dialog.Trigger>
				{@render panel($_('thread.activity.reactions'), items, reaction)}
			</Dialog.Root>
		{/each}
		{#if zaps.length}
			<Dialog.Root>
				<Dialog.Trigger
					class="activity-pill zap"
					aria-label="{$_('thread.activity.zaps')}: {total.toLocaleString()} sats"
				>
					<IconBolt size={18} /> <span>{total.toLocaleString()} sats</span>
				</Dialog.Trigger>
				{@render panel($_('thread.activity.zaps'), zaps, undefined, true)}
			</Dialog.Root>
		{/if}
	</div>
{/if}

<style>
	.thread-activity {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		padding: 0.5rem 16px 0;
	}
	.thread-activity :global(.activity-pill) {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		max-width: 100%;
		min-width: 0;
		padding: 0.25rem 0.6rem;
		border: var(--default-border);
		border-radius: 9999px;
		background: var(--surface);
		color: var(--surface-foreground);
		cursor: pointer;
	}
	.thread-activity :global(.activity-pill svg),
	.count {
		flex-shrink: 0;
	}
	.thread-activity :global(.repost svg) {
		color: var(--green);
	}
	.thread-activity :global(.reaction svg) {
		color: var(--pink);
	}
	.thread-activity :global(.zap svg) {
		color: var(--yellow);
	}
	.reaction-text {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	:global(.thread-activity-overlay) {
		position: fixed;
		inset: 0;
		z-index: 1000;
		background: rgb(0 0 0 / 45%);
	}
	:global(.thread-activity-dialog) {
		position: fixed;
		inset: 50% auto auto 50%;
		transform: translate(-50%, -50%);
		z-index: 1001;
		width: min(30rem, calc(100% - 2rem));
		max-height: min(80dvh, 40rem);
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
	}
	.dialog-heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
	}
	:global(.activity-title) {
		min-width: 0;
	}
	.reaction-detail {
		display: block;
		max-height: 25dvh;
		overflow-y: auto;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.activity-users {
		min-height: 0;
		overflow-y: auto;
	}
	.activity-users li {
		padding: 0.5rem 0;
	}
	.profile {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		overflow-wrap: anywhere;
	}
	.profile :global(img) {
		flex-shrink: 0;
	}
	.zap-details {
		margin-left: 44px;
		overflow-wrap: anywhere;
	}
	.zap-details p {
		white-space: pre-wrap;
	}
	@media (max-width: 600px) {
		.thread-activity {
			padding-inline: 8px;
		}
	}
</style>
