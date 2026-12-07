<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { onDestroy } from 'svelte';
	import { npubEncode } from 'nostr-tools/nip19';
	import { remoteSigner } from '$lib/features/remote-signer/application/remote-signer-runtime.svelte';
	import IconCheck from '@tabler/icons-svelte-runes/icons/check';
	import IconCopy from '@tabler/icons-svelte-runes/icons/copy';
	import IconAppWindow from '@tabler/icons-svelte-runes/icons/app-window';
	import { isHttpUrl } from '$lib/url';
	import { page } from '$app/state';

	interface Props {
		canEnable: boolean;
	}

	let { canEnable }: Props = $props();

	let copied = $state(false);
	let copyFailed = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(copyTimer));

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
		<div class="clients">
			<button class="button-outlined" onclick={copy} disabled={copied}>
				{#if copied}<IconCheck size={16} aria-hidden="true" />{:else}<IconCopy
						size={16}
						aria-hidden="true"
					/>{/if}
				{$_('remote-signer-service.copy')}
			</button>
			{#if copyFailed}<p role="alert">{$_('remote-signer-service.copy-error')}</p>{/if}
			<h4>{$_('remote-signer-service.authorized-clients')}</h4>
			{#if remoteSigner.sessions.length}
				<ul class="clear">
					{#each remoteSigner.sessions as { pubkey, metadata } (pubkey)}
						{@const npub = npubEncode(pubkey)}
						{@const url = URL.parse(metadata?.url ?? '')}
						{@const host = url && isHttpUrl(url) ? url.host : undefined}
						{@const image = URL.parse(metadata?.image ?? '')}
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
								<strong
									>{metadata?.name ||
										host ||
										$_('remote-signer-service.unknown-client')}</strong
								>
								{#if metadata?.name && host}<span>{host}</span
									>{:else if !metadata?.name && !host}<span>{npub}</span>{/if}
							</div>
							<button
								class="button-outlined button-small"
								onclick={() => remoteSigner.revoke(pubkey)}
								aria-label={$_('remote-signer-service.revoke-client', {
									values: { npub }
								})}>{$_('remote-signer-service.revoke')}</button
							>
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
	.clients {
		border-top: var(--default-border);
		margin-top: 1rem;
		padding-top: 1rem;
	}
	.clients h4 {
		margin: 1rem 0 0.5rem;
	}
	ul {
		border: var(--default-border);
		border-radius: var(--radius);
	}
	li {
		padding: 0.75rem;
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
	li button {
		flex-shrink: 0;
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
