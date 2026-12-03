<script lang="ts">
	import IconLink from '@tabler/icons-svelte-runes/icons/link';
	import IconRSS from '@tabler/icons-svelte-runes/icons/rss';
	import { resolveProxyUrl } from '$lib/nostr/nip48/proxy';
	import { isHttpUrl } from '$lib/url';

	interface Props {
		tag: string[];
	}

	let { tag }: Props = $props();

	let Icon = $derived(tag[2] === 'rss' ? IconRSS : IconLink);
	let url = $derived(resolveProxyUrl(tag[1], tag[2]));
</script>

{#if url !== undefined && isHttpUrl(url)}
	<a href={url.href} target="_blank" rel="noopener noreferrer">
		<Icon size="20" color="gray" />
		<span>{url.hostname}</span>
	</a>
{:else}
	<span class="fallback">
		<Icon size="20" color="gray" />
		<span>{tag.at(1) ?? '-'}</span>
	</span>
{/if}

<style>
	a,
	.fallback {
		display: flex;
		flex-direction: row;
		align-items: center;
	}

	a span,
	.fallback span {
		margin-left: 0.2rem;
	}
</style>
