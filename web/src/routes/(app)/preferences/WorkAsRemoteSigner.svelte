<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { onDestroy } from 'svelte';
	import { npubEncode } from 'nostr-tools/nip19';
	import { remoteSigner } from '$lib/features/remote-signer/application/remote-signer-runtime.svelte';
	import IconCheck from '@tabler/icons-svelte-runes/icons/check';
	import IconCopy from '@tabler/icons-svelte-runes/icons/copy';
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
	{#if remoteSigner.enabled}
		<div class="server-status">
			<div>
				{#if remoteSigner.status === 'error'}
					<p role="alert">{$_('remote-signer-service.error')}</p>
					<button onclick={() => remoteSigner.retry()}
						>{$_('remote-signer-service.retry')}</button
					>
				{:else}
					<p role="status">
						{#if remoteSigner.status === 'running'}<IconCheck
								size={16}
								aria-hidden="true"
							/>{/if}
						{$_('remote-signer-service.' + remoteSigner.status)}
					</p>
				{/if}
			</div>
			<button class="button-outlined" onclick={() => remoteSigner.disable()}
				>{$_('remote-signer-service.disable')}</button
			>
		</div>
		{#if remoteSigner.status === 'running'}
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
							<li>
								<div class="client-info">
									{#if metadata?.name}<strong>{metadata.name}</strong>{/if}
									<span>{npub}</span>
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
	{:else if remoteSigner.status === 'error'}
		<p role="alert">{$_('remote-signer-service.error')}</p>
		<button onclick={() => remoteSigner.retry()}>{$_('remote-signer-service.retry')}</button>
		{#if canEnable}<button onclick={() => remoteSigner.enable()}
				>{$_('remote-signer-service.enable')}</button
			>{/if}
	{:else if canEnable}
		<button onclick={() => remoteSigner.enable()}>{$_('remote-signer-service.enable')}</button>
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
	ul {
		border: var(--default-border);
		border-radius: 5px;
	}
	li {
		padding: 0.75rem;
	}
	li + li {
		border-top: var(--default-border);
	}
	.client-info {
		min-width: 0;
		overflow-wrap: anywhere;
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
