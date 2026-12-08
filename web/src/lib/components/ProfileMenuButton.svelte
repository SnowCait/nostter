<script lang="ts">
	import {
		getPrivateNickname,
		privateNicknamesReady
	} from '$lib/features/private-nicknames/application/private-nicknames.svelte';
	import { resolveProfileDisplayName } from '$lib/components/profile/profile-display-name';
	import IconPencil from '@tabler/icons-svelte-runes/icons/pencil';
	import { _ } from 'svelte-i18n';
	import { nip19 } from 'nostr-tools';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { auth } from '$lib/auth.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';
	import type { PeopleListCapabilities } from '$lib/author/PeopleLists';
	import { follow, unfollow } from '$lib/author/Follow';
	import { mute, unmute, type MuteCapabilities } from '$lib/author/Mute';
	import { muteByKind, unmuteByKind, type MuteKindCapabilities } from '$lib/author/MuteKind';
	import { metadataStore } from '$lib/cache/Events';
	import { isKindMutedPubkey } from '$lib/features/mute/application/kind-mute-runtime.svelte';
	import { mutePubkeys } from '$lib/stores/Author';
	import { developerMode } from '$lib/stores/Preference';
	import { toast } from '$lib/components/toast';
	import IconDots from '@tabler/icons-svelte-runes/icons/dots';
	import IconList from '@tabler/icons-svelte-runes/icons/list';
	import IconClipboard from '@tabler/icons-svelte-runes/icons/clipboard';
	import IconLink from '@tabler/icons-svelte-runes/icons/link';
	import IconAffiliate from '@tabler/icons-svelte-runes/icons/affiliate';
	import IconUserPlus from '@tabler/icons-svelte-runes/icons/user-plus';
	import IconUserMinus from '@tabler/icons-svelte-runes/icons/user-minus';
	import IconVolumeOff from '@tabler/icons-svelte-runes/icons/volume-off';
	import IconRSS from '@tabler/icons-svelte-runes/icons/rss';
	import IconExternalLink from '@tabler/icons-svelte-runes/icons/external-link';
	import ListDialog from './actions/ListDialog.svelte';
	import { getSeenOnRelays } from '$lib/timelines/MainTimeline';
	import { createDropdownMenu, melt } from '@melt-ui/svelte';

	interface Props {
		pubkey: string;
		onEditNickname: () => void;
	}

	let { pubkey, onEditNickname }: Props = $props();

	const {
		elements: { menu, item, trigger, overlay, separator }
	} = createDropdownMenu({ preventScroll: false });

	let metadata = $derived($metadataStore.get(pubkey));
	let npub = $derived(nip19.npubEncode(pubkey));
	let nprofile = $derived(
		nip19.nprofileEncode({
			pubkey,
			relays: metadata ? getSeenOnRelays(metadata.event.id) : undefined
		})
	);
	let url = $derived(
		`${page.url.origin}/${metadata?.normalizedNip05 ? metadata.normalizedNip05 : nprofile}`
	);

	let listDialogOpen = $state(false);
	let mutedReposts = $derived(isKindMutedPubkey(6, pubkey));
	let mutedReactions = $derived(isKindMutedPubkey(7, pubkey));
	let mutedZaps = $derived(isKindMutedPubkey(9735, pubkey));

	async function copy(text: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			toast.add({ title: $_('actions.copy_failed'), description: '' });
		}
	}

	function editLists(): void {
		listDialogOpen = true;
	}

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}

	function getPeopleListCapabilities(): PeopleListCapabilities {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot access people list capabilities without a signing session');
		}

		return {
			signEvent: (template) => signer.signEvent(template),
			nip04: signer.nip04,
			nip44: signer.nip44
		};
	}

	function getMuteKindCapabilities(): MuteKindCapabilities {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot access mute kind capabilities without a signing session');
		}

		return {
			signEvent: (template) => signer.signEvent(template),
			nip04: signer.nip04,
			nip44: signer.nip44
		};
	}

	function getMuteCapabilities(): MuteCapabilities {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot access mute capabilities without a signing session');
		}

		return {
			signEvent: (template) => signer.signEvent(template),
			nip04: signer.nip04,
			nip44: signer.nip44
		};
	}

	async function onFollow(): Promise<void> {
		console.log('[follow]');

		try {
			await follow(signEvent, [pubkey]);
		} catch (error) {
			console.error('[follow failed]', error);
			alert('Failed to follow.');
		}
	}

	async function onUnfollow(): Promise<void> {
		console.log('[unfollow]');

		if (!confirm(`Unfollow @${resolveProfileDisplayName(pubkey, metadata).text}?`)) {
			console.log('[unfollow cancelled]');
			return;
		}

		try {
			await unfollow(signEvent, [pubkey]);
		} catch (error) {
			console.error('[unfollow failed]', error);
			alert('Failed to unfollow.');
		}
	}

	async function onMute(): Promise<void> {
		console.log('[mute pubkey]');

		try {
			const capabilities = getMuteCapabilities();
			await mute(capabilities, 'p', pubkey);
		} catch (error) {
			console.error('[mute failed]', error);
			alert($_('actions.mute.failed'));
		}
	}

	async function onUnmute(): Promise<void> {
		console.log('[unmute pubkey]');

		try {
			const capabilities = getMuteCapabilities();
			await unmute(capabilities, 'p', pubkey);
		} catch (error) {
			console.error('[unmute failed]', error);
			alert($_('actions.unmute.failed'));
		}
	}

	async function muteReposts(): Promise<void> {
		console.log('[mute reposts]', pubkey);

		try {
			const capabilities = getMuteKindCapabilities();
			await Promise.allSettled([6, 16].map((kind) => muteByKind(capabilities, kind, pubkey)));
		} catch (error) {
			console.error('[mute reposts failed]', error);
			alert('Failed to mute reposts.');
		}
	}

	async function unmuteReposts(): Promise<void> {
		console.log('[unmute reposts]', pubkey);

		try {
			const capabilities = getMuteKindCapabilities();
			await Promise.allSettled(
				[6, 16].map((kind) => unmuteByKind(capabilities, kind, pubkey))
			);
		} catch (error) {
			console.error('[unmute reposts failed]', error);
			alert('Failed to unmute reposts.');
		}
	}

	async function muteReactions(): Promise<void> {
		console.log('[mute reactions]', pubkey);

		try {
			const capabilities = getMuteKindCapabilities();
			await muteByKind(capabilities, 7, pubkey);
		} catch (error) {
			console.error('[mute reactions failed]', error);
			alert('Failed to mute reactions.');
		}
	}

	async function unmuteReactions(): Promise<void> {
		console.log('[unmute reactions]', pubkey);

		try {
			const capabilities = getMuteKindCapabilities();
			await unmuteByKind(capabilities, 7, pubkey);
		} catch (error) {
			console.error('[unmute reactions failed]', error);
			alert('Failed to unmute reactions.');
		}
	}

	async function muteZaps(): Promise<void> {
		console.log('[mute zaps]', pubkey);

		try {
			const capabilities = getMuteKindCapabilities();
			await muteByKind(capabilities, 9735, pubkey);
		} catch (error) {
			console.error('[mute zaps failed]', error);
			alert('Failed to mute zaps.');
		}
	}

	async function unmuteZaps(): Promise<void> {
		console.log('[unmute zaps]', pubkey);

		try {
			const capabilities = getMuteKindCapabilities();
			await unmuteByKind(capabilities, 9735, pubkey);
		} catch (error) {
			console.error('[unmute zaps failed]', error);
			alert('Failed to unmute zaps.');
		}
	}
</script>

<button class="clear" aria-label={$_('nickname.profile_menu')} use:melt={$trigger}>
	<IconDots />
</button>
<div use:melt={$overlay} class="overlay"></div>
<div use:melt={$menu} class="menu">
	{#if privateNicknamesReady()}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div use:melt={$item} onclick={onEditNickname} class="item">
			<div class="icon"><IconPencil /></div>
			<div>
				{$_(getPrivateNickname(pubkey) === undefined ? 'nickname.set' : 'nickname.edit')}
			</div>
		</div>
	{/if}
	{#if auth.signer !== undefined}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div use:melt={$item} onclick={editLists} class="item">
			<div class="icon"><IconList /></div>
			<div>{$_('lists.edit')}</div>
		</div>
	{/if}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div use:melt={$item} onclick={() => copy(npub)} class="item">
		<div class="icon"><IconClipboard /></div>
		<div>{$_('actions.copy_npub.button')}</div>
	</div>
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div use:melt={$item} onclick={() => copy(nprofile)} class="item">
		<div class="icon"><IconClipboard /></div>
		<div>{$_('actions.copy_nprofile.button')}</div>
	</div>
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div use:melt={$item} onclick={() => copy(url)} class="item">
		<div class="icon"><IconLink /></div>
		<div>{$_('actions.copy_url.button')}</div>
	</div>
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div use:melt={$item} onclick={async () => await goto(`/${nprofile}/relays`)} class="item">
		<div class="icon"><IconAffiliate /></div>
		<div>{$_('pages.relays')}</div>
	</div>
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		use:melt={$item}
		onclick={() => open(`https://nostr.com/${nprofile}.rss`, '_blank', 'noopener,noreferrer')}
		class="item"
	>
		<div class="icon"><IconRSS /></div>
		<div>RSS</div>
		<div class="secondary-icon"><IconExternalLink /></div>
	</div>
	{#if auth.pubkey !== undefined && auth.signer !== undefined}
		<div use:melt={$separator} class="separator"></div>
		<div class="text">{$_('preferences.mute.mute')}</div>
		{#if $mutePubkeys.includes(pubkey)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={onUnmute} class="item undo">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.unmute.button')}</div>
			</div>
		{:else if pubkey !== auth.pubkey}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={onMute} class="item">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.mute.button')}</div>
			</div>
		{/if}
		{#if mutedReposts}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={unmuteReposts} class="item undo">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.unmute.reposts')}</div>
			</div>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={muteReposts} class="item">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.mute.reposts')}</div>
			</div>
		{/if}
		{#if mutedReactions}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={unmuteReactions} class="item undo">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.unmute.reactions')}</div>
			</div>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={muteReactions} class="item">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.mute.reactions')}</div>
			</div>
		{/if}
		{#if mutedZaps}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={unmuteZaps} class="item undo">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.unmute.zaps')}</div>
			</div>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div use:melt={$item} onclick={muteZaps} class="item">
				<div class="icon"><IconVolumeOff /></div>
				<div>{$_('actions.mute.zaps')}</div>
			</div>
		{/if}
		{#if $developerMode && pubkey === auth.pubkey}
			<div use:melt={$separator} class="separator"></div>
			<div class="text">{$_('menu.developer')}</div>
			{#if auth.followingPubkeys.includes(pubkey)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div use:melt={$item} onclick={onUnfollow} class="item">
					<div class="icon"><IconUserMinus /></div>
					<div>{$_('actions.unfollow.myself')}</div>
				</div>
			{:else}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div use:melt={$item} onclick={onFollow} class="item">
					<div class="icon"><IconUserPlus /></div>
					<div>{$_('actions.follow.myself')}</div>
				</div>
			{/if}
		{/if}
	{/if}
</div>

{#if auth.signer !== undefined}
	<ListDialog {pubkey} {getPeopleListCapabilities} bind:open={listDialogOpen} />
{/if}

<style>
	button {
		color: var(--accent-gray);
		width: 34px;
		height: 34px;
		display: flex;
		justify-content: center;
		align-items: center;
	}
</style>
