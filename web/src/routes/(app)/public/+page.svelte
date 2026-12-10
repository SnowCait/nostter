<script lang="ts">
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { _, locale } from 'svelte-i18n';
	import { localizedRelays, publicRelays } from '$lib/Constants';
	import { PublicTimeline, publicTimelines } from '$lib/timelines/PublicTimeline';
	import { onMount } from 'svelte';
	import Timeline from '$lib/components/Timeline.svelte';

	let timeline: PublicTimeline | undefined = $state();

	onMount(() => {
		console.debug('[public timeline on mount]', $locale);
		if (publicTimelines.length > 0) {
			timeline = publicTimelines[0];
		} else {
			timeline = new PublicTimeline(
				$locale?.startsWith('ja') ? localizedRelays.ja.map(({ url }) => url) : publicRelays
			);
			timeline.subscribe();
			timeline.older();
			publicTimelines.push(timeline);
		}
	});
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<PageHeader>{$_('pages.public')}</PageHeader>

{#if timeline !== undefined}
	<Timeline {timeline} scrollToTopTarget="/public" />
{/if}
