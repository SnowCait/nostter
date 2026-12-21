<script lang="ts">
	import { getPrivateNickname } from '$lib/features/private-nicknames/application/private-nicknames.svelte';
	import { metadataStore } from '$lib/cache/Events';
	import ProfileImage from './ProfileImage.svelte';

	interface Props {
		pubkey: string;
		width?: string;
		height?: string;
		tooltip?: boolean;
	}

	let { pubkey, width = '100%', height = '100%', tooltip = true }: Props = $props();

	let metadata = $derived($metadataStore.get(pubkey));
	let name = $derived(getPrivateNickname(pubkey) ?? metadata?.displayName ?? '');
</script>

<ProfileImage {pubkey} picture={metadata?.picture} {width} {height} title={tooltip ? name : ''} />
