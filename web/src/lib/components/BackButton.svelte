<script lang="ts">
	import { goto } from '$app/navigation';
	import { _ } from 'svelte-i18n';
	import IconArrowLeft from '@tabler/icons-svelte-runes/icons/arrow-left';

	let { fallback }: { fallback: string } = $props();

	function back(): void {
		if ('navigation' in window && !window.navigation.canGoBack) {
			void goto(fallback, { replaceState: true });
		} else {
			history.back();
		}
	}
</script>

<button onclick={back} class="clear clickable" aria-label={$_('app.back')} title={$_('app.back')}>
	<IconArrowLeft />
</button>

<style>
	button {
		padding: 6px;
	}
</style>
