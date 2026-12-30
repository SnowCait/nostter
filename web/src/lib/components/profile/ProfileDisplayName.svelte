<script lang="ts">
	import type { Metadata } from '$lib/Items';
	import { resolveProfileDisplayName } from './profile-display-name';
	import EmojifiedContent from '../EmojifiedContent.svelte';

	let {
		pubkey,
		metadata,
		multiline = false
	}: { pubkey: string; metadata: Metadata | undefined; multiline?: boolean } = $props();

	let name = $derived(resolveProfileDisplayName(pubkey, metadata, { multiline }));
</script>

<span class:multiline>
	{#if name.tags !== undefined}
		<EmojifiedContent content={name.text} tags={name.tags} />
	{:else}
		{name.text}
	{/if}
</span>

<style>
	span {
		display: block;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.multiline {
		overflow: visible;
		white-space: break-spaces;
		overflow-wrap: anywhere;
	}
</style>
