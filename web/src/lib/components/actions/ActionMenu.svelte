<script lang="ts">
	import { _ } from 'svelte-i18n';
	import type { EventItem } from '$lib/Items';
	import { nip19 } from 'nostr-tools';
	import MenuButton from '../MenuButton.svelte';
	import { metadataStore } from '$lib/cache/Events';
	import IconMessageCircle from '@tabler/icons-svelte-runes/icons/message-circle';
	import IconBolt from '@tabler/icons-svelte-runes/icons/bolt';
	import RepostButton from '../RepostButton.svelte';
	import ReactionButton from '../ReactionButton.svelte';
	import EmojiPicker from '../EmojiPicker.svelte';
	import ZapDialog from '../ZapDialog.svelte';
	import { sendReaction } from '$lib/author/Reaction';
	import type * as Nostr from 'nostr-typedef';
	import { notesKinds } from '$lib/Constants';
	import { rxNostr } from '$lib/relay-client';
	import { getOpenNoteDialog } from '$lib/NoteDialogContext';
	import { auth } from '$lib/auth.svelte';
	import SeenOnRelays from '../SeenOnRelays.svelte';
	import { getSeenOnRelays } from '$lib/timelines/MainTimeline';
	import CodePoints from './CodePoints.svelte';
	import type { PickerEmoji } from '$lib/Emoji';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		item: EventItem;
	}

	let { item }: Props = $props();

	let zapped = $state(false);
	let jsonDisplay = $state(false);
	let zapDialogComponent = $state<ZapDialog>();

	const iconSize = 20;
	const openNoteDialog = getOpenNoteDialog();

	let metadata = $derived($metadataStore.get(item.event.pubkey));
	let canSign = $derived(auth.signer !== undefined);
	let zapDebuggerUrl = $derived.by(() => {
		const lud16 = metadata?.content?.lud16;
		if (!jsonDisplay || typeof lud16 !== 'string' || lud16.length === 0) {
			return undefined;
		}

		const url = new URL('https://snowcait.github.io/zap-debugger/');
		url.searchParams.set('lud16', lud16);
		url.searchParams.set('npub', nip19.npubEncode(item.event.pubkey));
		const relays = Object.keys(rxNostr.getDefaultRelays({ filter: 'write-all' }));
		if (relays.length > 0) {
			url.searchParams.set('relays', relays.join('\n'));
		}
		return url.href;
	});
	let nevent = $derived(
		nip19.neventEncode({
			id: item.event.id,
			relays: metadata ? getSeenOnRelays(item.event.id) : undefined,
			author: item.event.pubkey,
			kind: item.event.kind
		})
	);

	function reply() {
		void openNoteDialog({ replyTo: item });
	}

	async function emojiReaction(note: Nostr.Event, emoji: PickerEmoji) {
		console.log('[reaction with emoji]', note, emoji);

		const content =
			emoji.native ??
			(emoji.shortcodes ? emoji.shortcodes : `:${emoji.id.replaceAll('+', '_')}:`);
		const emojiUrl =
			emoji.native === undefined && emoji.src !== undefined ? emoji.src : undefined;
		sendReaction(signEvent, note, content, emojiUrl);
	}

	function onZapped() {
		zapped = true;
	}

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}

	function getMenuButtonCapabilities(): Pick<Signer, 'signEvent' | 'nip04' | 'nip44'> {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot access menu capabilities without a signing session');
		}

		return {
			signEvent: (template) => signer.signEvent(template),
			nip04: signer.nip04,
			nip44: signer.nip44
		};
	}
</script>

<div class="action-menu">
	{#if canSign}
		<button
			class:hidden={!notesKinds.includes(item.event.kind)}
			onclick={reply}
			title={$_('actions.reply.button')}
			aria-label={$_('actions.reply.button')}
		>
			<IconMessageCircle size={iconSize} />
		</button>
		<RepostButton event={item.event} {iconSize} {signEvent} />
		<ReactionButton event={item.event} {iconSize} {signEvent} />
		<span>
			<EmojiPicker onPick={(emoji) => emojiReaction(item.event, emoji)} />
		</span>
		<button
			class="zap"
			class:zapped
			class:hidden={!metadata?.canZap}
			onclick={() => zapDialogComponent?.openZapDialog()}
			title={$_('zap.title')}
			aria-label={$_('zap.title')}
		>
			<IconBolt size={iconSize} />
		</button>
	{/if}
	<MenuButton
		event={item.event}
		{iconSize}
		{canSign}
		getCapabilities={getMenuButtonCapabilities}
		bind:showDetails={jsonDisplay}
	/>
</div>
{#if canSign}
	<ZapDialog
		pubkey={item.event.pubkey}
		{item}
		{signEvent}
		bind:this={zapDialogComponent}
		{onZapped}
	/>
{/if}
{#if jsonDisplay}
	<div class="develop">
		<h5>Event ID</h5>
		<div>{nip19.noteEncode(item.event.id)}</div>
		<br />
		<div>{nevent}</div>
		<h5>Event JSON</h5>
		<code>{JSON.stringify(item.event, null, 2)}</code>
		<h5>User ID</h5>
		<div>{nip19.npubEncode(item.event.pubkey)}</div>
		<h5>User JSON</h5>
		<code>{JSON.stringify(metadata?.content, null, 2)}</code>
		<CodePoints content={item.event.content} {metadata} />
		<SeenOnRelays id={item.event.id} />
		<div>
			Open in <a
				href="https://koteitan.github.io/nostr-post-checker/?hideform&eid={nevent}&kind={item
					.event.kind}"
				target="_blank"
				rel="noopener noreferrer"
			>
				nostr-post-checker
			</a>
		</div>
		{#if zapDebuggerUrl}
			<div>
				Open in <a href={zapDebuggerUrl} target="_blank" rel="noopener noreferrer"
					>zap-debugger</a
				>
			</div>
		{/if}
	</div>
{/if}

<style>
	.develop {
		cursor: default;
		background-color: var(--surface);
	}

	.action-menu {
		display: flex;
		justify-content: space-between;
		align-items: center;

		margin-top: 8px;
	}

	.action-menu button {
		border: none;
		background-color: inherit;
		cursor: pointer;
		outline: none;
		color: var(--accent-gray);
	}

	.action-menu > span {
		display: flex;
		align-items: center;
	}

	.action-menu :global(button.clear),
	.action-menu :global(button) {
		padding: 10px;
		margin: -10px;
		height: auto;
	}

	.action-menu button.hidden {
		visibility: hidden;
	}

	.zap.zapped {
		color: var(--orange);
	}
</style>
