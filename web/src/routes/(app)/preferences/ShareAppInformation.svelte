<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { Collapsible } from 'melt/builders';
	import IconHelpCircle from '@tabler/icons-svelte-runes/icons/help-circle';
	import { auth } from '$lib/auth.svelte';
	import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';

	if (auth.pubkey === undefined) {
		throw new Error('Cannot render account preferences without an authenticated session');
	}
	const preferences = getAccountLocalPreferences(auth.pubkey);
	const help = new Collapsible();
</script>

<label>
	<input
		type="checkbox"
		checked={$preferences.shareAppInformation ?? true}
		onchange={(event) =>
			preferences.update((value) => ({
				...value,
				shareAppInformation: event.currentTarget.checked
			}))}
	/>
	{$_('preferences.share_app_information.title')}
</label>
<button
	type="button"
	class="via-help"
	aria-label={$_('preferences.share_app_information.help')}
	{...help.trigger}
>
	<IconHelpCircle size={18} />
</button>
{#if help.open}
	<p {...help.content}>{$_('preferences.share_app_information.description')}</p>
{/if}

<style>
	.via-help {
		vertical-align: middle;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--accent-gray);
		line-height: 0;
	}

	p {
		margin: 0.5rem 0 0;
	}
</style>
