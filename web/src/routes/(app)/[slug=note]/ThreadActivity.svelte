<script lang="ts">
	import { Dialog } from 'bits-ui';
	import emojiData from '@emoji-mart/data/sets/15/native.json';
	import { _ } from 'svelte-i18n';
	import * as nip19 from 'nostr-tools/nip19';
	import type * as Nostr from 'nostr-typedef';
	import {
		IconBolt,
		IconHeart,
		IconHeartBroken,
		IconRepeat,
		IconX
	} from '@tabler/icons-svelte-runes';
	import { ZapEventItem, type EventItem } from '$lib/Items';
	import { auth } from '$lib/auth.svelte';
	import { sendReaction } from '$lib/author/Reaction';
	import type { Reaction } from '$lib/nostr/protocol/nip25';
	import { isValidPubkey } from '$lib/nostr/protocol/pubkey';
	import { metadataStore } from '$lib/cache/Events';
	import { getSeenOnRelays } from '$lib/timelines/MainTimeline';
	import ProfileIcon from '$lib/components/profile/ProfileIcon.svelte';
	import ProfileName from '$lib/components/profile/ProfileName.svelte';
	import CustomEmoji from '$lib/components/content/CustomEmoji.svelte';
	import CustomEmojiSet from '$lib/components/content/CustomEmojiSet.svelte';

	interface Props {
		reposts: EventItem[];
		reactions: { key: string; reaction: Reaction; items: EventItem[] }[];
		zaps: ZapEventItem[];
		event?: Nostr.Event;
	}

	let { reposts, reactions, zaps, event }: Props = $props();
	function reactionUsers(items: EventItem[]) {
		const users = new Map<string, { entry: EventItem; count: number }>();
		for (const entry of items) {
			const user = users.get(entry.event.pubkey);
			if (user) {
				user.count++;
			} else {
				users.set(entry.event.pubkey, { entry, count: 1 });
			}
		}
		return [...users.values()];
	}

	async function react(reaction: Reaction) {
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
	}

	let total = $derived(zaps.reduce((sum, zap) => sum + (zap.amount ?? 0), 0));
</script>

{#snippet panel(
	title: string,
	entries: EventItem[],
	reaction?: Reaction,
	zapList = false,
	users = entries.map((entry) => ({ entry, count: 1 }))
)}
	<Dialog.Portal>
		<Dialog.Overlay class="thread-activity-overlay" />
		<Dialog.Content class="thread-activity-dialog card" aria-describedby={undefined}>
			<div class="dialog-heading">
				<Dialog.Title level={2} class="activity-title">{title}</Dialog.Title>
				<Dialog.Close class="clear activity-close" aria-label={$_('thread.activity.close')}>
					<IconX size={20} />
				</Dialog.Close>
			</div>
			<div class="dialog-body">
				{#if reaction}
					{@const text = reaction.type === 'text' ? reaction.content : ''}
					{@const nativeEmoji =
						text !== '' &&
						Object.values(emojiData.emojis).some(({ skins }) =>
							skins.some(({ native }) => native === text)
						)}
					<div class="reaction-summary">
						<div
							class="reaction-detail"
							class:text-reaction={reaction.type === 'text' && !nativeEmoji}
						>
							{#if reaction.type === 'like'}<span
									class="reaction-heart"
									role="img"
									aria-label={$_('thread.activity.like')}
									><IconHeart size={48} /></span
								>
							{:else if reaction.type === 'dislike'}<span
									class="reaction-heart"
									role="img"
									aria-label={$_('thread.activity.dislike')}
									><IconHeartBroken size={48} /></span
								>
							{:else if reaction.type === 'emoji'}<span class="reaction-image"
									><CustomEmoji
										url={reaction.url}
										text={reaction.shortcode}
									/></span
								>
							{:else if nativeEmoji}<span class="reaction-native"
									>{reaction.content}</span
								>
							{:else}{reaction.content}{/if}
						</div>
						<div class="reaction-meta">
							{#if reaction.type === 'emoji'}
								<div class="reaction-shortcode">:{reaction.shortcode}:</div>
							{/if}
							<span class="reaction-people"
								>{$_('thread.activity.people', {
									values: { count: users.length }
								})}</span
							>
						</div>
						{#if event && auth.signer}
							<button
								class="react-button button-outlined"
								onclick={() => react(reaction)}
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
									{:else if reaction.type === 'dislike'}<IconHeartBroken
											size={16}
										/>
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
				{/if}
				{#if zapList}
					<p class="zap-summary">
						{$_('thread.activity.zap-summary', {
							values: { amount: total.toLocaleString(), count: zaps.length }
						})}
					</p>
				{/if}
				<ul
					class="clear activity-users"
					class:has-summary={reaction !== undefined || zapList}
				>
					{#each users as { entry, count } (entry.event.id)}
						{@const pubkey =
							entry instanceof ZapEventItem
								? (entry.requestEvent?.pubkey ?? entry.event.pubkey)
								: entry.event.pubkey}
						<li>
							<div class="entry-heading">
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
								{#if reaction && count > 1}
									<span class="reaction-count"
										>{$_('thread.activity.times', { values: { count } })}</span
									>
								{/if}
								{#if entry instanceof ZapEventItem}
									<span class="zap-amount"
										>{entry.amount === undefined
											? $_('thread.activity.unknown')
											: `${entry.amount.toLocaleString()} sats`}</span
									>
								{/if}
							</div>
							{#if entry instanceof ZapEventItem && entry.comment}
								<p class="zap-comment" class:with-profile={isValidPubkey(pubkey)}>
									{entry.comment}
								</p>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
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
					<IconRepeat size={16} /> <span>{reposts.length}</span>
				</Dialog.Trigger>
				{@render panel($_('thread.activity.reposts'), reposts)}
			</Dialog.Root>
		{/if}
		{#each reactions as { key, reaction, items } (key)}
			{@const users = reactionUsers(items)}
			<Dialog.Root>
				<Dialog.Trigger
					class="activity-pill reaction"
					aria-label="{$_('thread.activity.reactions')}: {reaction.type === 'text'
						? reaction.content
						: reaction.type === 'emoji'
							? reaction.shortcode
							: reaction.type === 'like'
								? $_('thread.activity.like')
								: $_('thread.activity.dislike')}, {users.length}"
				>
					{#if reaction.type === 'like'}<IconHeart size={16} />
					{:else if reaction.type === 'dislike'}<IconHeartBroken size={16} />
					{:else if reaction.type === 'emoji'}<CustomEmoji
							url={reaction.url}
							text={reaction.shortcode}
						/>
					{:else}<span class="reaction-text">{reaction.content}</span>{/if}
					<span class="count">{users.length}</span>
				</Dialog.Trigger>
				{@render panel($_('thread.activity.reactions'), items, reaction, false, users)}
			</Dialog.Root>
		{/each}
		{#if zaps.length}
			<Dialog.Root>
				<Dialog.Trigger
					class="activity-pill zap"
					aria-label="{$_('thread.activity.zaps')}: {total.toLocaleString()} sats"
				>
					<IconBolt size={16} /> <span>{total.toLocaleString()} sats</span>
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
		gap: 0.375rem;
		padding: 0.625rem 16px 0;
	}
	.thread-activity :global(.activity-pill) {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		max-width: 100%;
		min-width: 0;
		min-height: 2rem;
		padding: 0.2rem 0.55rem;
		border: var(--default-border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--accent-gray);
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.25;
		cursor: pointer;
	}
	.thread-activity :global(.activity-pill svg),
	.count {
		flex-shrink: 0;
	}
	.thread-activity :global(.activity-pill:focus-visible) {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
	.thread-activity :global(.reaction img) {
		width: 1rem;
		height: 1rem;
		object-fit: contain;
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
		max-width: min(8rem, 40vw);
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
		align-items: flex-start;
		gap: 1rem;
		padding-bottom: 0.75rem;
		border-bottom: var(--default-border);
	}
	.dialog-heading :global(.activity-title) {
		min-width: 0;
		flex: 1;
		font-size: 1rem;
		font-weight: 600;
		line-height: 1.4;
	}
	.dialog-heading :global(.activity-close) {
		flex-shrink: 0;
		width: 2rem;
		height: 2rem;
		display: grid;
		place-items: center;
		color: var(--accent-gray);
	}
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

	.dialog-body {
		min-height: 0;
		overflow-y: auto;
	}
	.zap-summary {
		padding: 0.75rem 0;
		font-size: 0.875rem;
		color: var(--accent-gray);
	}
	.activity-users.has-summary {
		border-top: var(--default-border);
	}
	.activity-users li {
		padding: 0.625rem 0;
	}
	.activity-users li + li {
		border-top: var(--default-border);
	}
	.entry-heading {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.profile {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: center;
		gap: 0.5rem;
		color: var(--surface-foreground);
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.profile :global(img) {
		flex-shrink: 0;
	}
	.reaction-count,
	.zap-amount {
		flex-shrink: 0;
		color: var(--accent-gray);
		font-size: 0.875rem;
		font-weight: 600;
	}
	.zap-comment {
		margin-top: 0.25rem;
		font-size: 0.875rem;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.zap-comment.with-profile {
		margin-left: 44px;
	}
	@media (max-width: 600px) {
		.thread-activity {
			padding-inline: 8px;
		}
	}
</style>
