<script lang="ts">
	import { page } from '$app/state';
	import { metadataStore } from '$lib/cache/Events';
	import BackButton from '$lib/components/BackButton.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import ProfileDisplayName from '$lib/components/profile/ProfileDisplayName.svelte';
	import type { LayoutProps } from './$types';
	import Profile from './Profile.svelte';

	let { data, children }: LayoutProps = $props();

	let slug = $derived(page.params.slug!);
	let metadata = $derived($metadataStore.get(data.pubkey));
</script>

<PageHeader>
	{#snippet left()}<BackButton fallback="/" />{/snippet}
	<span class="profile-title"><ProfileDisplayName pubkey={data.pubkey} {metadata} /></span>
</PageHeader>

<section class="card">
	<Profile {slug} pubkey={data.pubkey} {metadata} relays={data.relays} />
</section>

{@render children()}

<style>
	section.card {
		border: none;
		border-bottom: var(--default-border);
		border-radius: 0;
	}

	.profile-title {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		line-height: 1.5;
	}
</style>
