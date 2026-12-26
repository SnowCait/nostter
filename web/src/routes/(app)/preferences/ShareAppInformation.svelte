<script lang="ts">
	import { _ } from 'svelte-i18n';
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
<div>{$_('preferences.share_app_information.description')}</div>
