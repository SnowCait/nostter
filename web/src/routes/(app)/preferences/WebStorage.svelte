<script lang="ts">
	import { appName } from '$lib/app';
	import { remoteSignerStoragePrefix } from '$lib/features/remote-signer/application/remote-signer-runtime.svelte';

	function maskSecrets(key: string, value: unknown): unknown {
		if (typeof value !== 'string') {
			return value;
		}
		if (key === `${appName}:login` && value.startsWith('nsec1')) {
			return 'nsec1***';
		}
		if (key.startsWith(remoteSignerStoragePrefix)) {
			try {
				const settings = JSON.parse(value);
				if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
					if ('secretKey' in settings) {
						settings.secretKey = '***';
					}
					return JSON.stringify(settings);
				}
			} catch {
				return '***';
			}
			return '***';
		}
		return value;
	}
</script>

<section class="card">
	<h3>Local storage</h3>
	<code>{JSON.stringify(localStorage, maskSecrets, 2)}</code>
</section>

<section class="card">
	<h3>Session storage</h3>
	<code>{JSON.stringify(sessionStorage, null, 2)}</code>
</section>

<style>
	section + section {
		margin-top: 1rem;
	}

	h3 {
		margin: 0.5rem auto;
	}
</style>
