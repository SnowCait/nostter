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

{#if name.tags !== undefined}
	<EmojifiedContent content={name.text} tags={name.tags} />
{:else}
	<span>{name.text}</span>
{/if}
