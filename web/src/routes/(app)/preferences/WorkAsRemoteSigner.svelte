<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { onDestroy } from 'svelte';
	import { parseNostrConnectURI } from '@nostter/nostr-protocol';
	import { remoteSigner } from '$lib/features/remote-signer/application/remote-signer-runtime.svelte';
	import IconCheck from '@tabler/icons-svelte-runes/icons/check';
	import IconCopy from '@tabler/icons-svelte-runes/icons/copy';
	import IconAppWindow from '@tabler/icons-svelte-runes/icons/app-window';
	import { isHttpUrl } from '$lib/url';
	import { page } from '$app/state';
	import RemoteSignerClientMenu from './RemoteSignerClientMenu.svelte';

	interface Props {
		canEnable: boolean;
	}

	let { canEnable }: Props = $props();

	let copied = $state(false);
	let copyFailed = $state(false);
	let connectionUrl = $state('');
	let connecting = $state(false);
	let connectionFailed = $state(false);
	let validConnectionUrl = $derived(Boolean(parseNostrConnectURI(connectionUrl.trim())));
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(copyTimer));

	async function connect(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (connecting || !validConnectionUrl) {
			return;
		}
		connecting = true;
		connectionFailed = false;
		try {
			await remoteSigner.connect(connectionUrl.trim());
			connectionUrl = '';
		} catch {
			connectionFailed = true;
		} finally {
			connecting = false;
		}
	}

	async function copy(): Promise<void> {
		copyFailed = false;
		try {
			const url = remoteSigner.createBunkerUrl();
			if (!url) {
				return;
			}
			await navigator.clipboard.writeText(url);
			copied = true;
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copied = false), 3000);
		} catch {
			copyFailed = true;
		}
	}
</script>

{#if canEnable || remoteSigner.enabled}
	<h3>{$_('remote-signer-service.title')} (experimental)</h3>
	<p>
		{$_('remote-signer-service.description').replace('%s', page.url.host)}
		<br />
		{$_('remote-signer-service.extension')}
	</p>
	<div class="server-controls" class:server-status={remoteSigner.enabled}>
		<div>
			{#if remoteSigner.status === 'error'}
				<p role="alert">{$_('remote-signer-service.error')}</p>
				<button onclick={() => remoteSigner.retry()}
					>{$_('remote-signer-service.retry')}</button
				>
			{:else if remoteSigner.enabled}
				<p role="status">
					{#if remoteSigner.status === 'running'}<IconCheck
							size={16}
							aria-hidden="true"
						/>{/if}
					{$_('remote-signer-service.' + remoteSigner.status)}
				</p>
			{/if}
		</div>
		{#if remoteSigner.enabled}
			<button class="button-outlined" onclick={() => remoteSigner.disable()}
				>{$_('remote-signer-service.disable')}</button
			>
		{:else}
			<button onclick={() => remoteSigner.enable()}
				>{$_('remote-signer-service.enable')}</button
			>
		{/if}
	</div>
	{#if remoteSigner.enabled && remoteSigner.status === 'running'}
		<div class="connect-client">
			<h4>{$_('remote-signer-service.connect-client')}</h4>
			<p>{$_('remote-signer-service.connect-methods')}</p>
			<h5>{$_('remote-signer-service.use-bunker-url')}</h5>
			<p>{$_('remote-signer-service.bunker-instructions')}</p>
			<button class="button-rectangular button-outlined" onclick={copy} disabled={copied}>
				{#if copied}<IconCheck size={16} aria-hidden="true" />{:else}<IconCopy
						size={16}
						aria-hidden="true"
					/>{/if}
				{$_('remote-signer-service.copy')}
			</button>
			{#if copyFailed}<p role="alert">{$_('remote-signer-service.copy-error')}</p>{/if}
			<h5>{$_('remote-signer-service.use-nostr-connect-url')}</h5>
			<p>{$_('remote-signer-service.nostr-connect-instructions')}</p>
			<form onsubmit={connect}>
				<input
					type="text"
					inputmode="url"
					autocomplete="off"
					spellcheck={false}
					aria-label={$_('remote-signer-service.nostr-connect-url')}
					placeholder="nostrconnect://..."
					bind:value={connectionUrl}
					disabled={connecting}
				/>
				<button
					class="button-rectangular button-outlined"
					type="submit"
					disabled={connecting || !validConnectionUrl}
				>
					{$_('remote-signer-service.connect')}
				</button>
			</form>
			{#if connectionFailed}
				<p role="alert">{$_('remote-signer-service.connect-error')}</p>
			{/if}
		</div>
		<div class="clients">
			<h4>{$_('remote-signer-service.authorized-clients')}</h4>
			{#if remoteSigner.sessions.length}
				<ul class="clear">
					{#each remoteSigner.sessions as { pubkey, metadata } (pubkey)}
						{@const url = URL.parse(metadata?.url ?? '')}
						{@const host = url && isHttpUrl(url) ? url.host : undefined}
						{@const name =
							metadata?.name || host || $_('remote-signer-service.unknown-client')}
						{@const image = URL.parse(metadata?.image ?? '')}
						{@const label = remoteSigner.getLabel(pubkey)}
						<li>
							<div class="client-icon" aria-hidden="true">
								<IconAppWindow size={24} />
								{#if image?.protocol === 'https:'}
									{#key metadata?.image}
										<img
											src={image.href}
											alt=""
											onerror={(event) =>
												event.currentTarget.setAttribute('hidden', '')}
										/>
									{/key}
								{/if}
							</div>
							<div class="client-info">
								<strong>{name}</strong>
								{#if metadata?.name && host}<span>{host}</span>{/if}
								{#if label}<span>{label}</span>{/if}
							</div>
							<RemoteSignerClientMenu {pubkey} {name} {label} />
						</li>
					{/each}
				</ul>
			{:else}
				<p>{$_('remote-signer-service.no-authorized-clients')}</p>
			{/if}
		</div>
	{/if}
{/if}

<style>
	.server-status,
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.server-status {
		flex-wrap: wrap;
	}
	.server-controls:not(.server-status) > div {
		display: contents;
	}
	.server-status > div {
		flex: 1 1 10rem;
		min-width: 0;
	}
	[role='status'] {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.connect-client,
	.clients {
		border-top: var(--default-border);
		margin-top: 1rem;
		padding-top: 1rem;
	}
	.connect-client h5 {
		margin-top: 1rem;
		font-size: inherit;
	}
	.connect-client form {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.connect-client input {
		flex: 1;
		min-width: 0;
	}
	.clients h4 {
		margin: 1rem 0 0.5rem 1px;
	}
	ul {
		border: var(--default-border);
		border-radius: var(--radius);
	}
	li {
		padding: 0.75rem;
		gap: 0.5rem;
	}
	li + li {
		border-top: var(--default-border);
	}
	.client-info {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.client-icon {
		position: relative;
		display: grid;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		flex-shrink: 0;
	}
	.client-icon img {
		position: absolute;
		background: var(--background);
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: var(--radius);
	}
	.client-info strong,
	.client-info span {
		display: block;
	}

	p {
		margin: 0.5rem 0;
	}

	button {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}
</style>
