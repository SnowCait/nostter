<script lang="ts">
	import ProfileDisplayName from '$lib/components/profile/ProfileDisplayName.svelte';
	import { nip19 } from 'nostr-tools';
	import FollowButton from '$lib/components/FollowButton.svelte';
	import { auth } from '$lib/auth.svelte';
	import { lastNotesMap } from '$lib/stores/LastNotes';
	import Content from '$lib/components/Content.svelte';
	import type { Metadata } from '$lib/Items';
	import ProfileIcon from '../profile/ProfileIcon.svelte';
	import EmojifiedContent from '../EmojifiedContent.svelte';

	interface Props {
		metadata: Metadata;
	}

	let { metadata }: Props = $props();

	let createdAt = $derived($lastNotesMap.get(metadata.event.pubkey)?.created_at);
</script>

<article class="timeline-item">
	<div>
		<a href="/{nip19.npubEncode(metadata.event.pubkey)}">
			<ProfileIcon pubkey={metadata.event.pubkey} width="48px" height="48px" />
		</a>
	</div>
	<div class="text">
		<div class="row">
			<div class="display_name">
				<ProfileDisplayName pubkey={metadata.event.pubkey} {metadata} />
			</div>
			{#if metadata.content?.name || metadata.content?.display_name || metadata.normalizedNip05}
				<div class="name">
					<span>@</span>
					<EmojifiedContent content={metadata.name} tags={metadata.event.tags} />
				</div>
			{/if}
			{#if auth.signer !== undefined}
				<div class="follow">
					<FollowButton pubkey={metadata.event.pubkey} />
				</div>
			{/if}
		</div>
		{#if metadata.content?.about !== undefined}
			<div class="about">
				<Content content={metadata.content.about} tags={metadata.event.tags} />
			</div>
		{/if}
		{#if createdAt !== undefined}
			<div>Last note: {new Date(createdAt * 1000).toLocaleString()}</div>
		{/if}
	</div>
</article>

<style>
	article {
		display: flex;
		flex-direction: row;
		gap: 12px;
		min-width: 0;
		/* Only the about is content */
		font-size: calc(1em / var(--applied-content-font-scale, 1));
	}

	.text {
		--applied-content-font-scale: 1;
		width: calc(100% - 60px);
		min-width: 0;
	}

	.row {
		display: flex;
		flex-direction: row;
		min-width: 0;
	}

	.display_name {
		margin-right: 4px;
		font-weight: 700;
		flex-shrink: 1;
	}

	.name {
		color: var(--accent-gray);
		font-size: 15px;
		flex-shrink: 2;
	}

	.display_name,
	.name {
		min-width: 0;
	}

	.name {
		text-overflow: ellipsis;
		overflow: hidden;
		white-space: nowrap;
	}

	.follow {
		margin-left: auto;
		flex-shrink: 0;
	}

	.about {
		font-size: calc(1em * var(--content-font-scale));
		--applied-content-font-scale: var(--content-font-scale);
	}
</style>
