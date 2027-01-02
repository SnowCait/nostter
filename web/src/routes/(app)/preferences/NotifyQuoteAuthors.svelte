<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';

	let { pubkey }: { pubkey: string } = $props();
	const preferences = $derived(getAccountLocalPreferences(pubkey));
</script>

<label>
	<input
		type="checkbox"
		checked={$preferences.notifyQuoteAuthors ?? false}
		onchange={(event) =>
			preferences.update((value) => ({
				...value,
				notifyQuoteAuthors: event.currentTarget.checked
			}))}
	/>
	{$_('preferences.notify_quote_authors')}
</label>
