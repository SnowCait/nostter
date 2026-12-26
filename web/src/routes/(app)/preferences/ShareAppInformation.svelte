<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { Collapsible } from 'bits-ui';
	import IconHelpCircle from '@tabler/icons-svelte-runes/icons/help-circle';
	import { auth } from '$lib/auth.svelte';
	import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';

	if (auth.pubkey === undefined) {
		throw new Error('Cannot render account preferences without an authenticated session');
	}
	const preferences = getAccountLocalPreferences(auth.pubkey);
</script>

<Collapsible.Root>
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
	<Collapsible.Trigger class="via-help" aria-label={$_('preferences.share_app_information.help')}>
		<IconHelpCircle size={18} />
	</Collapsible.Trigger>
	<Collapsible.Content hiddenUntilFound>
		<p>{$_('preferences.share_app_information.description')}</p>
	</Collapsible.Content>
</Collapsible.Root>

<style>
	:global(.via-help) {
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
