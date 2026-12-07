<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { onDestroy } from 'svelte';
	import { npubEncode } from 'nostr-tools/nip19';
	import { remoteSigner } from '$lib/features/remote-signer/application/remote-signer-runtime.svelte';
	import { IconCheck } from '@tabler/icons-svelte-runes';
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
	{#if remoteSigner.status === 'error'}
		<p role="alert">{$_('remote-signer-service.error')}</p>
		<button onclick={() => remoteSigner.retry()}>{$_('remote-signer-service.retry')}</button>
	{:else if remoteSigner.enabled}
		<p role="status">{$_('remote-signer-service.' + remoteSigner.status)}</p>
	{/if}
	{#if remoteSigner.enabled}
		{#if remoteSigner.status === 'running'}
			<button onclick={copy} disabled={copied}>
				{$_('remote-signer-service.copy')}{#if copied}<IconCheck size={16} />{/if}
			</button>
			{#if copyFailed}<p role="alert">{$_('remote-signer-service.copy-error')}</p>{/if}
			<h4>{$_('remote-signer-service.authorized-clients')}</h4>
			{#if remoteSigner.sessions.length}
				<ul>
					{#each remoteSigner.sessions as { pubkey, metadata } (pubkey)}
						{@const npub = npubEncode(pubkey)}
						<li>
							{#if metadata?.name}<strong>{metadata.name}</strong>{/if}
							<code>{npub}</code>
							<button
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
		{/if}
		<button onclick={() => remoteSigner.disable()}>{$_('remote-signer-service.disable')}</button
		>
	{:else if canEnable}
		<button onclick={() => remoteSigner.enable()}>{$_('remote-signer-service.enable')}</button>
	{/if}
{/if}

<style>
	li {
		margin-block: 0.5rem;
		overflow-wrap: anywhere;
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
