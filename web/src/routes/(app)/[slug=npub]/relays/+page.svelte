<script lang="ts">
	import { getPrivateNickname } from '$lib/features/private-nicknames/application/private-nicknames.svelte';
	import { resolveProfileDisplayName } from '$lib/components/profile/profile-display-name';
	import { clearReadExclusions } from '$lib/nostr/relay/read-exclusion';
	import { isPublicRelayUrl } from '@nostter/nostr-kit';
	import { _ } from 'svelte-i18n';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import type { LayoutData } from '../$types';
	import { appName } from '$lib/app';
	import { Api } from '$lib/Api';
	import { metadataStore } from '$lib/cache/Events';
	import { metadataReqEmit, rxNostr } from '$lib/timelines/MainTimeline';
	import { developerMode } from '$lib/stores/Preference';
	import { kinds as Kind } from 'nostr-tools';
	import { now } from 'rx-nostr';
	import Relay from './Relay.svelte';
	import { parseLegacyRelayList } from '$lib/nostr/protocol/nip24';
	import { parseRelayList } from '$lib/nostr/protocol/nip65';
	import { Contacts } from '$lib/Contacts';
	import IconPencil from '@tabler/icons-svelte-runes/icons/pencil';
	import IconDeviceFloppy from '@tabler/icons-svelte-runes/icons/device-floppy';
	import Loading from '$lib/components/Loading.svelte';
	import { publishEvent } from '$lib/nostr/relay/event-operations';
	import { auth } from '$lib/auth.svelte';

	interface Props {
		data: LayoutData;
	}

	let { data }: Props = $props();

	let pubkey = $derived(data.pubkey);
	let metadata = $derived($metadataStore.get(pubkey));
	let displayName = $derived(
		metadata !== undefined || getPrivateNickname(pubkey) !== undefined
			? resolveProfileDisplayName(pubkey, metadata).text
			: undefined
	);

	let relays: { url: string; read: boolean; write: boolean }[] = $state([]);
	let editable = $state(false);
	let addingRelay = $state('');
	let saveToKind3 = $state(false);

	afterNavigate(async () => {
		console.log('[relays page]', page.params.slug);

		if (metadata === undefined) {
			metadataReqEmit([pubkey]);
		}

		const api = new Api();

		const events = await api.fetchRelayEvents(pubkey, {
			relays: data.relays,
			defaultWriteRelays: pubkey === auth.pubkey,
			defaultReadRelays: pubkey !== auth.pubkey
		});
		console.log('[relay events]', events);
		const kind10002 = events.get(Kind.RelayList);
		const kind3 = events.get(Kind.Contacts);
		if (kind10002 !== undefined) {
			relays = parseRelayList(kind10002.tags);
		} else if (kind3 !== undefined && kind3.content !== '') {
			relays = [...parseLegacyRelayList(kind3.content)].map(([relay, permission]) => {
				return { url: relay, ...permission };
			});
		} else {
			console.warn('[relay events not found]');
			if (pubkey === auth.pubkey) {
				relays = Object.entries(rxNostr.getDefaultRelays()).map(([, config]) => config);
			}
		}
		if (pubkey !== auth.pubkey) {
			relays = relays.filter(({ url }) => isPublicRelayUrl(url));
		}
	});

	function add(e: MouseEvent) {
		e.preventDefault();
		console.log('[add relay]', addingRelay);
		try {
			const relay = new URL(addingRelay).href;
			relays.push({ url: relay, read: true, write: true });
			relays = relays;
			addingRelay = '';
		} catch (error) {
			console.log('[add relay error]', addingRelay, error);
			alert(`Failed to add ${addingRelay}.`);
		}
	}

	function remove(relay: string) {
		console.log('[remove relay]', relay);
		relays = relays.filter(({ url }) => url !== relay);
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		console.log('[save relays]', relays);

		const accountPubkey = auth.pubkey;
		if (accountPubkey === undefined) {
			throw new Error('Not authenticated');
		}

		clearReadExclusions();
		rxNostr.setDefaultRelays(relays);

		try {
			const signer = auth.signer;
			if (signer === undefined) {
				throw new Error('Cannot save relays without a signing session');
			}
			const signEvent = (template: Parameters<typeof signer.signEvent>[0]) =>
				signer.signEvent(template);
			// kind 10002
			const event = await signEvent({
				kind: Kind.RelayList,
				content: '',
				tags: relays
					.map(({ url, read, write }) => {
						if (read && write) {
							return ['r', url];
						} else if (read) {
							return ['r', url, 'read'];
						} else if (write) {
							return ['r', url, 'write'];
						} else {
							return [];
						}
					})
					.filter((x) => x.length > 0),
				created_at: now()
			});
			await publishEvent(event);

			if (saveToKind3) {
				const contacts = new Contacts(accountPubkey);
				await contacts.updateRelays(
					new Map(relays.map(({ url, read, write }) => [url, { read, write }])),
					signEvent
				);
			}

			// Completed
			editable = false;
		} catch (error) {
			console.error('[save relays failed]', error);
			alert('Failed to save relays.');
		}
	}
</script>

<svelte:head>
	{#if metadata !== undefined}
		<title>{appName} - {metadata.displayName} (@{metadata.name}) {$_('pages.relays')}</title>
	{:else}
		<title>{appName} {$_('pages.relays')}</title>
	{/if}
</svelte:head>

<h1>
	{#if displayName !== undefined}
		<span class="display-name">{displayName}</span>
	{/if}
	{#if metadata !== undefined}
		<span class="name">(@{metadata.name})</span>
	{/if}
	<span>{$_('pages.relays')}</span>
</h1>

<form onsubmit={save}>
	<ul>
		<li class="header">
			<div class="relay">Relay</div>
			<div class="checkbox read">Read</div>
			<div class="checkbox write">Write</div>
			{#if editable}
				<div class="remove">Remove</div>
			{/if}
		</li>
		{#each relays as relay}
			<li>
				<Relay {relay} readonly={!editable} onRemove={() => remove(relay.url)} />
			</li>
		{:else}
			<div class="loading">
				<Loading />
			</div>
		{/each}
	</ul>

	{#if pubkey === auth.pubkey}
		{#if editable}
			<div>
				<input type="url" bind:value={addingRelay} />
				<button class="button-rectangular" onclick={add}>Add</button>
			</div>
		{/if}
		<div class="edit-mode">
			{#if editable}
				<label>
					<IconDeviceFloppy />
					<input type="submit" value="Save" />
				</label>
				{#if $developerMode}
					<div>
						<label>
							<input type="checkbox" bind:checked={saveToKind3} />
							<span>Write to kind 3 also (usually to kind 10002 only)</span>
						</label>
					</div>
				{/if}
			{:else}
				<label>
					<IconPencil />
					<button
						class="edit"
						onclick={(e) => {
							e.preventDefault();
							editable = true;
						}}
					>
						<span>Edit</span>
					</button>
				</label>
			{/if}
		</div>
	{/if}
</form>

<style>
	h1 {
		display: flex;
		align-items: baseline;
		gap: 0.25rem;
	}

	.display-name,
	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name {
		color: gray;
	}

	h1 > span:last-child {
		flex-shrink: 0;
	}

	ul {
		list-style: none;
		padding: 0;
	}

	li:nth-child(even) {
		background-color: var(--accent-surface);
	}

	.header {
		display: flex;
		flex-direction: row;
		padding: 4px;
		font-weight: bold;
	}

	.relay {
		max-width: calc(100% - 8rem);
	}

	.checkbox {
		width: 4rem;
		text-align: center;
	}

	.checkbox.read {
		margin-left: auto;
	}

	.remove {
		width: 4rem;
	}

	.loading {
		width: 24px;
		margin: 0 auto;
	}

	.edit-mode {
		margin-top: 1rem;
		margin-bottom: 2rem;
	}

	.edit-mode > label {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	button.edit,
	input[type='submit'] {
		background-color: transparent;
		border: none;
		cursor: pointer;
		outline: none;
		padding: 0;
		width: inherit;
		height: inherit;

		font-size: 1.2rem;
		color: var(--accent-gray);
	}
</style>
