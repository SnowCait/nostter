<script lang="ts">
	import { getPrivateNickname } from '$lib/features/private-nicknames/application/private-nicknames.svelte';
	import ProfileDisplayName from '$lib/components/profile/ProfileDisplayName.svelte';
	import IconPencil from '@tabler/icons-svelte-runes/icons/pencil';
	import NicknameDialog from '$lib/features/private-nicknames/presentation/NicknameDialog.svelte';
	import type { Event } from 'nostr-tools/core';
	import { npubEncode } from 'nostr-tools/nip19';
	import { _ } from 'svelte-i18n';
	import { filterTags } from '$lib/EventHelper';
	import { unique } from '$lib/array';
	import { observeFollowList } from '$lib/features/follow-list/application/observe-follow-list';
	import { includesFollow } from '$lib/nostr/protocol/nip02';
	import { type Metadata, alternativeName } from '$lib/Items';
	import { developerMode } from '$lib/stores/Preference';
	import ZapButton from '$lib/components/ZapButton.svelte';
	import Nip21QrcodeButton from '$lib/components/Nip21QrcodeButton.svelte';
	import Badges from '$lib/components/Badges.svelte';
	import ExternalLink from '$lib/components/ExternalLink.svelte';
	import FollowButton from '$lib/components/FollowButton.svelte';
	import NostrAddress from '$lib/components/NostrAddress.svelte';
	import ProfileStatusLabel from '$lib/components/ProfileStatusLabel.svelte';
	import UserStatusEditor from '$lib/components/UserStatusFull.svelte';
	import ReplaceableEventsJson from '$lib/components/ReplaceableEventsJson.svelte';
	import Content from '$lib/components/Content.svelte';
	import IconLink from '@tabler/icons-svelte-runes/icons/link';
	import ProfileMenuButton from '$lib/components/ProfileMenuButton.svelte';
	import ShareButton from '$lib/components/ShareButton.svelte';
	import EmojifiedContent from '$lib/components/EmojifiedContent.svelte';
	import { userStatusReqEmit } from '$lib/UserStatus';
	import { untrack } from 'svelte';
	import Foldable from '$lib/components/shared/Foldable.svelte';
	import ProfileIconThumbnail from '$lib/components/profile/ProfileIconThumbnail.svelte';
	import { auth } from '$lib/auth.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		slug: string;
		pubkey: string;
		metadata: Metadata | undefined;
		relays: string[];
	}

	let { slug, pubkey, metadata, relays }: Props = $props();

	let nickname = $derived(getPrivateNickname(pubkey));
	let nicknameDialogOpen = $state(false);

	let isOwnProfile = $derived(pubkey === auth.pubkey);
	let followList: Event | null | undefined = $state();
	let followees = $derived(
		isOwnProfile
			? auth.followingPubkeys
			: followList === undefined
				? undefined
				: followList === null
					? []
					: unique(filterTags('p', followList.tags))
	);
	let followsAccount = $derived(
		!isOwnProfile &&
			followList !== undefined &&
			followList !== null &&
			auth.pubkey !== undefined &&
			includesFollow(followList.tags, auth.pubkey)
	);

	let user = $derived(metadata?.content);
	let url = $derived(user?.website ? URL.parse(user.website) : null);

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}

	$effect(() => {
		userStatusReqEmit([pubkey]);
	});

	$effect(() => {
		// Relay hints alone must not reset followees.
		console.debug(
			'[npub profile]',
			npubEncode(pubkey),
			untrack(() => relays)
		);

		followList = undefined;
		if (isOwnProfile) {
			return;
		}

		// A completed session replays and completes synchronously during subscribe, so the
		// callbacks must not read reactive state that this effect writes.
		let received = false;
		const subscription = observeFollowList(pubkey).subscribe({
			next: (event) => {
				console.debug('[npub contacts]', event);
				received = true;
				followList = event;
			},
			complete: () => {
				console.debug('[npub contacts complete]', received);
				if (!received) {
					followList = null;
				}
			},
			error: (error) => {
				console.error('[npub contacts error]', error);
			}
		});

		return () => {
			subscription.unsubscribe();
		};
	});
</script>

<div class="banner">
	{#if user?.banner}
		<img src={user.banner} alt="" decoding="async" />
	{:else}
		<div class="blank"></div>
	{/if}
</div>
<div class="user-info">
	<div class="profile">
		<div class="actions">
			<div class="picture">
				<ProfileIconThumbnail {pubkey} />
			</div>
			<div class="buttons">
				<div>
					<ShareButton {pubkey} />
				</div>
				{#if auth.signer !== undefined}
					<div class="zap">
						<ZapButton {pubkey} {signEvent} />
					</div>
				{/if}
				<div>
					<ProfileMenuButton
						{pubkey}
						onEditNickname={() => (nicknameDialogOpen = true)}
					/>
				</div>
				{#if auth.signer !== undefined}
					{#if pubkey === auth.pubkey}
						<a href="/profile" class="rounded-button">{$_('pages.profile_edit')}</a>
					{:else}
						<FollowButton {pubkey} />
					{/if}
				{/if}
			</div>
		</div>
		<h2 class="display-name">
			<ProfileDisplayName {pubkey} {metadata} multiline />
			{#if nickname !== undefined}
				<button
					type="button"
					class="clear edit-nickname"
					aria-label={$_('nickname.edit')}
					title={$_('nickname.edit')}
					onclick={() => (nicknameDialogOpen = true)}
				>
					<IconPencil size={18} />
				</button>
			{/if}
		</h2>
		{#if nickname !== undefined && metadata !== undefined}
			<div class="public-display-name">
				<EmojifiedContent content={metadata.displayName} tags={metadata.event.tags} />
			</div>
		{/if}
		<div class="user-name-wrapper">
			<div class="user-name">
				<span>@</span>
				{#if metadata !== undefined}
					<EmojifiedContent content={metadata.name} tags={metadata.event.tags} />
				{:else}
					<span>{alternativeName(pubkey)}</span>
				{/if}
			</div>
			{#if user?.bot === true}
				<ProfileStatusLabel>Bot</ProfileStatusLabel>
			{/if}
			{#if followsAccount}
				<ProfileStatusLabel>{$_('follow.follows_you')}</ProfileStatusLabel>
			{/if}
			{#if pubkey !== undefined}
				<Nip21QrcodeButton identifier={npubEncode(pubkey)} />
			{/if}
		</div>

		{#if metadata !== undefined}
			<NostrAddress {metadata} diagnostics />
		{/if}

		{#if user?.about}
			<Foldable>
				<div class="about">
					<Content content={user.about} tags={metadata?.event.tags ?? []} />
				</div>
			</Foldable>
		{/if}

		{#if user?.website}
			<div class="website">
				<IconLink size="18" />
				{#if url}
					<ExternalLink link={url} />
				{:else}
					<span>{user.website}</span>
				{/if}
			</div>
		{/if}
	</div>
	<div class="relationships">
		<div>
			{$_('pages.followees')}: {#if followees === undefined}
				<span>-</span>
			{:else}
				<a href={`/${slug}/followees`}>{followees.length}</a>
			{/if}
		</div>
		<div>
			{$_('pages.followers')}: <a href={`/${slug}/followers`}>{$_('pages.followers_see')}</a>
		</div>
	</div>

	{#if pubkey !== undefined}
		<UserStatusEditor {pubkey} />
	{/if}

	{#key pubkey}
		<Badges {pubkey} {relays} />
	{/key}

	{#if $developerMode}
		<ReplaceableEventsJson />
	{/if}
</div>

<NicknameDialog {pubkey} bind:open={nicknameDialogOpen} />

<style>
	.edit-nickname {
		flex-shrink: 0;
		margin-inline-start: 0.5rem;
		color: var(--accent-gray);
	}

	.display-name {
		display: flex;
		align-items: center;
		margin: 0;
		font-size: 1.5rem;
	}

	.public-display-name,
	.user-name {
		white-space: break-spaces;
		overflow-wrap: anywhere;
	}

	.banner {
		width: calc(100% + 2rem);
		height: 200px;
		margin: -1rem;
	}

	.banner img,
	.banner .blank {
		object-fit: cover;
		width: 100%;
		height: 100%;
	}

	@media screen and (max-width: 600px) {
		.banner {
			height: 100px;
		}
	}

	.user-info {
		margin-top: calc(-100px + 2rem);
	}

	.picture {
		--picture-size: 128px;
		min-width: var(--picture-size);
		width: var(--picture-size);
		height: var(--picture-size);
		object-fit: cover;

		border: 4px solid var(--surface);
		border-radius: 50%;
		background-color: var(--surface);
	}

	.blank {
		width: 100%;
		height: 100%;
		background-color: var(--accent-surface-high);
	}

	.user-name-wrapper {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}

	.actions .buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 1rem;

		margin-bottom: 16px;
	}

	.actions .buttons div {
		background-color: var(--surface);
		border: 1px solid var(--accent-surface);
		border-radius: 50%;
		width: 36px;
		height: 36px;
	}

	.profile .actions {
		display: flex;
		flex-direction: row;
		justify-content: space-between;
	}

	.profile .actions div {
		align-self: flex-end;
	}

	.user-name {
		min-width: 0;
		color: gray;
		font-size: 1em;
		font-weight: 400;
	}

	.user-name-wrapper > :global(.label) {
		flex: none;
	}

	.about {
		font-size: calc(1rem * var(--content-font-scale));
		--applied-content-font-scale: var(--content-font-scale);
		margin: 1rem 0;
		background-color: var(--surface);
	}

	.website {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}

	.relationships {
		display: flex;
		gap: 2rem;
		font-size: 0.95rem;
		margin: 1rem 0;
	}
</style>
