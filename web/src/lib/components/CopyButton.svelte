<script lang="ts">
	import { _ } from 'svelte-i18n';
	import IconClipboard from '@tabler/icons-svelte-runes/icons/clipboard';
	import IconClipboardCheck from '@tabler/icons-svelte-runes/icons/clipboard-check';

	interface Props {
		text: string;
		size?: number;
	}

	let { text, size = 18 }: Props = $props();

	let copied = $state(false);
	let copyFailed = $state(false);

	const copy = async () => {
		copyFailed = false;
		copied = false;
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			copyFailed = true;
			return;
		}
		copied = true;
		await new Promise<void>((resolve) => {
			setTimeout(() => {
				copied = false;
				resolve();
			}, 2000);
		});
	};
</script>

<button onclick={copy}>
	{#if copied}
		<IconClipboardCheck {size} />
	{:else}
		<IconClipboard {size} />
	{/if}
</button>
{#if copyFailed}<span role="alert">{$_('actions.copy_failed')}</span>{/if}

<style>
	button {
		padding: 0;
		background: none;
		color: var(--accent-gray);
		display: flex;
		align-items: center;
	}
</style>
