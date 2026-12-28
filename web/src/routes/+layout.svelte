<script lang="ts">
	import { page } from '$app/state';
	import { appName } from '$lib/app';
	import { metadataStore } from '$lib/cache/Events';
	import { profilePageHead } from '$lib/features/profile/presentation/profile-page-head';
	import '../app.css';
	import Toaster from '$lib/components/Toaster.svelte';
	import LoginStatus from '$lib/components/LoginStatus.svelte';
	import PinnedNotesFailureNotifier from '$lib/features/pinned-notes/presentation/PinnedNotesFailureNotifier.svelte';
	import { onMount } from 'svelte';
	import { tryLogin } from '$lib/Login';
	interface Props {
		children?: import('svelte').Snippet;
	}

	let { children }: Props = $props();
	let profileMetadata = $derived(
		page.data.profilePubkey === undefined
			? undefined
			: $metadataStore.get(page.data.profilePubkey)
	);
	let head = $derived(
		profileMetadata === undefined ? page.data : profilePageHead(profileMetadata)
	);

	onMount(() => {
		void tryLogin();
	});
</script>

<svelte:head>
	<title>{page.data.title}</title>
	<meta name="description" content={head.description} />
	<meta property="og:title" content={head.title} />
	<meta property="og:type" content="website" />
	<meta property="og:image" content={head.image} />
	<meta property="og:url" content={page.url.href} />
	<meta property="og:description" content={head.description} />
	<meta property="og:site_name" content={appName} />
	<meta name="twitter:card" content="summary" />
	<script async src="https://www.googletagmanager.com/gtag/js?id=G-G1WMSV0PBP"></script>
</svelte:head>

<Toaster />
<LoginStatus />
<PinnedNotesFailureNotifier />
{@render children?.()}
