<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { Collapsible } from 'bits-ui';
	import IconHelpCircle from '@tabler/icons-svelte-runes/icons/help-circle';
	import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';

	let { pubkey }: { pubkey: string } = $props();
	const preferences = $derived(getAccountLocalPreferences(pubkey));
</script>

<Collapsible.Root>
	<label>
		<input
			type="checkbox"
			checked={$preferences.via ?? true}
			onchange={(event) =>
				preferences.update((value) => ({
					...value,
					via: event.currentTarget.checked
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
