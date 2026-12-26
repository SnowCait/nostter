<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { appName } from '$lib/app';
	import { reverseChronologicalItem } from '$lib/Constants';
	import { EventItem } from '$lib/Items';
	import { lastNoteReqEmit } from '$lib/LastNotes';
	import { metadataReqEmit } from '$lib/timelines/MainTimeline';
	import { auth } from '$lib/auth.svelte';
	import { lastNotesMap } from '$lib/stores/LastNotes';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import TimelineView from '../TimelineView.svelte';

	const followees = auth.followees;
	if (followees.length > 0) {
		metadataReqEmit(followees);
		lastNoteReqEmit(followees);
	}

	let items = $derived(
		[...$lastNotesMap].map(([, event]) => new EventItem(event)).sort(reverseChronologicalItem)
	);
</script>

<svelte:head>
	<title>{appName} - {$_('pages.latest')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<PageHeader>{$_('pages.latest')}</PageHeader>

<TimelineView {items} showLoading={false} />
