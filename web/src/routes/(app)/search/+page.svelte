<script lang="ts">
	import type { Filter, NostrEvent } from 'nostr-tools';
	import { _ } from 'svelte-i18n';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { parseSearchQuery, Search, searchScopes, type SearchScope } from '$lib/Search';
	import { appName } from '$lib/app';
	import { auth, type AuthStatus } from '$lib/auth.svelte';
	import { minTimelineLength, searchRelays } from '$lib/Constants';
	import { followingHashtags } from '$lib/Interest';
	import { EventItem } from '$lib/Items';
	import { storeEventItem } from '$lib/cache/Events';
	import TimelineView from '../TimelineView.svelte';
	import SearchForm from './SearchForm.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import FollowHashtagButton from '$lib/components/FollowHashtagButton.svelte';
	import UnfollowHashtagButton from '$lib/components/UnfollowHashtagButton.svelte';
	import { unique } from '$lib/array';
	import { SearchTimeline, searchTimeline } from '$lib/timelines/SearchTimeline.svelte';
	import { createTabs, melt } from '@melt-ui/svelte';
	import { crossfade } from 'svelte/transition';
	import { cubicInOut } from 'svelte/easing';
	import { onMount, untrack } from 'svelte';
	import { now } from 'rx-nostr';
	import type { Signer } from '$lib/nostr/signing/signer';

	const {
		elements: { root, list, content, trigger },
		states: { value }
	} = createTabs({ defaultValue: 'notes' });

	const triggers = [
		{ id: 'notes', label: $_('search.notes') },
		{ id: 'users', label: $_('search.users') }
	];

	const [send, receive] = crossfade({ duration: 250, easing: cubicInOut });

	let query = $state('');
	let scope = $state<SearchScope>('nostr');
	let filter = $state<Filter>();
	let sinceFilter: number | undefined;
	let untilFilter: number | undefined;
	let hashtags: string[] = $state([]);
	let items: EventItem[] = $state([]);
	let completed = false;
	let loading = $state(false);
	let showUsersLoading = $state(false);
	let usersSearch = $state<SearchTimeline>();
	let tabKey = 'notes';

	const search = new Search();

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}

	onMount(() => {
		const unsubscribe = value.subscribe((v) => {
			tabKey = v;
			tabChanged(v);
		});

		return () => {
			unsubscribe();
		};
	});

	async function applySearchParams(url: URL, authStatus: AuthStatus): Promise<void> {
		const params = url.searchParams;
		const requestedQuery = params.get('q') ?? '';
		const rawScope = params.get('scope');
		const requestedScope =
			typeof rawScope === 'string' && searchScopes.includes(rawScope as SearchScope)
				? (rawScope as SearchScope)
				: 'nostr';

		if (requestedScope === 'mine' && authStatus === 'initializing') {
			return;
		}

		if (requestedScope === 'mine' && authStatus !== 'authenticated') {
			const normalizedUrl = new URL(url);
			normalizedUrl.searchParams.set('scope', 'nostr');
			await goto(normalizedUrl, { replaceState: true });
			return;
		}

		if (query === requestedQuery && scope === requestedScope) {
			return;
		}
		console.debug('[search params]', params.toString());

		// `q` contains Filter parameters which is filtered by relays.
		// Other parameters are filtered by client.
		query = requestedQuery;
		scope = requestedScope;

		items = [];
		completed = false;

		const {
			fromPubkeys,
			toPubkeys,
			hashtags: _hashtags,
			kinds,
			keyword,
			since,
			until
		} = parseSearchQuery(query, scope === 'mine');
		hashtags = _hashtags;
		sinceFilter = since;
		untilFilter = until;

		if (kinds.length === 0) {
			kinds.push(1);
		}

		filter = {
			kinds
		};
		const hasKeyword = keyword.length > 0;
		if (hasKeyword) {
			filter.search = keyword;
		}
		if (fromPubkeys.length > 0) {
			filter.authors = fromPubkeys;
		}
		if (toPubkeys.length > 0) {
			filter['#p'] = toPubkeys;
		}
		if (hashtags.length > 0) {
			filter['#t'] = unique([
				...hashtags,
				...hashtags.map((hashtag) => hashtag.toLowerCase())
			]);
		}
		console.debug('[search filter base]', $state.snapshot(filter));

		switch (tabKey) {
			case 'notes': {
				searchTimeline.unsubscribe();
				searchTimeline.subscribe([{ ...filter, since: now }], {
					on: {
						defaultReadRelays: !hasKeyword,
						relays: hasKeyword ? searchRelays : undefined
					}
				});
				await load();
				break;
			}
			case 'users': {
				await initializeUsersSearch();
				break;
			}
		}
	}

	$effect(() => {
		const url = page.url;
		const authStatus = auth.status;

		untrack(() => {
			void applySearchParams(url, authStatus);
		});
	});

	const clientFilter = (event: NostrEvent) =>
		scope === 'all' ||
		!event.tags.some(
			([tagName, , protocol]) => tagName === 'proxy' && !['rss', 'web'].includes(protocol)
		);

	$effect(() => {
		if (searchTimeline.events.length === 0) {
			return;
		}
		untrack(() => {
			items.unshift(
				...searchTimeline.events
					.filter(clientFilter)
					.map((event) => {
						storeEventItem(event);
						return new EventItem(event);
					})
					.filter((item) => !items.some((i) => i.id === item.id))
			);
			searchTimeline.events = [];
		});
	});

	async function load() {
		if (loading || query === '' || filter === undefined || completed || tabKey !== 'notes') {
			return;
		}

		loading = true;

		let firstLength = items.length;
		let count = 0;
		let until =
			items.at(items.length - 1)?.event.created_at ??
			untilFilter ??
			Math.floor(Date.now() / 1000);
		let seconds = 24 * 60 * 60;

		while (
			items.length - firstLength < minTimelineLength &&
			count < 10 &&
			(sinceFilter === undefined || until >= sinceFilter)
		) {
			filter.until = until;
			filter.since = until - seconds;
			if (sinceFilter !== undefined && sinceFilter > filter.since) {
				filter.since = sinceFilter;
				completed = true;
			}
			const eventItems = await search.fetch($state.snapshot(filter));
			items.push(
				...eventItems
					.filter((item) => clientFilter(item.event))
					.filter((item) => !items.some((i) => i.id === item.id))
			);

			until -= seconds;
			seconds *= 2;
			count++;
			console.debug('[load]', count, until, seconds / 3600, items.length);
		}

		loading = false;
	}

	async function loadUsers(): Promise<void> {
		if (usersSearch === undefined || tabKey !== 'users') {
			return;
		}

		showUsersLoading = true;
		try {
			await usersSearch.load();
		} finally {
			showUsersLoading = false;
		}
	}

	async function tabChanged(key: string): Promise<void> {
		switch (key) {
			case 'notes': {
				console.debug('[search notes]', $state.snapshot(filter));
				if (items.length === 0) {
					await load();
				}
				break;
			}
			case 'users': {
				console.debug('[search users]', filter?.search, usersSearch?.items);
				await initializeUsersSearch();
				break;
			}
		}
	}

	async function initializeUsersSearch() {
		if (!filter?.search) {
			return;
		}

		if (usersSearch === undefined) {
			usersSearch = new SearchTimeline({ kinds: [0], search: filter.search });
			await loadUsers();
		} else if (usersSearch.filter.search !== filter.search) {
			usersSearch.unsubscribe();
			usersSearch = new SearchTimeline({ kinds: [0], search: filter.search });
			await loadUsers();
		}
	}
</script>

<svelte:head>
	<title>
		{appName} - {query ? `${$_('layout.header.search')}: ${query}` : $_('layout.header.search')}
	</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<PageHeader><a class="title-link" href="/search">{$_('layout.header.search')}</a></PageHeader>

<section class="search-form">
	<SearchForm {query} {scope} />
</section>

{#if auth.signer !== undefined && hashtags.length > 0}
	<section>
		{#each hashtags as hashtag}
			{#if $followingHashtags.includes(hashtag)}
				<UnfollowHashtagButton {hashtag} {signEvent} />
			{:else}
				<FollowHashtagButton {hashtag} {signEvent} />
			{/if}
		{/each}
	</section>
{/if}

{#if query !== ''}
	<div use:melt={$root}>
		<div use:melt={$list} class="tabs">
			{#each triggers as triggerItem}
				<button use:melt={$trigger(triggerItem.id)} class="trigger">
					<div>{triggerItem.label}</div>
					{#if $value == triggerItem.id}
						<div
							in:send={{ key: 'trigger' }}
							out:receive={{ key: 'trigger' }}
							class="active"
						></div>
					{/if}
				</button>
			{/each}
		</div>
	</div>
	<section use:melt={$content('notes')}>
		<TimelineView {items} {load} showLoading={loading} />
	</section>
	{#if filter?.search}
		<section use:melt={$content('users')}>
			<TimelineView
				items={usersSearch?.items}
				load={loadUsers}
				showLoading={showUsersLoading}
			/>
		</section>
	{/if}
{/if}

<style>
	.title-link {
		color: inherit;
		text-decoration: none;
	}

	section + section {
		margin-top: 1rem;
	}

	div {
		color: var(--accent);
	}

	.search-form {
		margin-top: 0.5rem;
		padding-inline: 1rem;
	}

	@media screen and (max-width: 600px) {
		.search-form {
			padding-inline: 0.5rem;
		}
	}
</style>
