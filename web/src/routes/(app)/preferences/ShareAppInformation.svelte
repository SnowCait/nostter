<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { Popover } from 'bits-ui';
	import IconHelpCircle from '@tabler/icons-svelte-runes/icons/help-circle';
	import { auth } from '$lib/auth.svelte';
	import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';

	if (auth.pubkey === undefined) {
		throw new Error('Cannot render account preferences without an authenticated session');
	}
	const preferences = getAccountLocalPreferences(auth.pubkey);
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
<Popover.Root>
	<Popover.Trigger class="via-help" aria-label={$_('preferences.share_app_information.help')}>
		<IconHelpCircle size={18} />
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content class="via-help-content" sideOffset={8} collisionPadding={8}>
			{$_('preferences.share_app_information.description')}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>

<style>
	:global(.via-help) {
		vertical-align: middle;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--accent-gray);
		line-height: 0;
	}

	:global(.via-help-content) {
		z-index: 30;
		max-width: min(20rem, calc(100vw - 1rem));
		padding: 0.75rem;
		border: var(--default-border);
		border-radius: var(--radius);
		background: var(--surface);
	}
</style>
