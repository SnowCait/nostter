<script lang="ts">
	import { untrack } from 'svelte';
	import { loadProfileMetadata } from '$lib/features/profile/application/profile.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	$effect(() => {
		const { pubkey, relays, metadataEvent } = data;
		const subscription = untrack(() => loadProfileMetadata(pubkey, relays, metadataEvent));
		return () => subscription?.unsubscribe();
	});
</script>

{@render children()}
