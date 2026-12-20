<script lang="ts">
	import * as nip19 from 'nostr-tools/nip19';
	import type * as Nostr from 'nostr-typedef';
	import { createRxBackwardReq, createRxOneshotReq, filterByKind, uniq } from 'rx-nostr';
	import { tap, merge, filter, Subscription } from 'rxjs';
	import { _ } from 'svelte-i18n';
	import { page } from '$app/state';
	import { authorActionReqEmit } from '$lib/author/Action';
	import { rxNostr, referencesReqEmit, tie } from '$lib/timelines/MainTimeline';
	import { insertIntoAscendingTimeline } from '$lib/timelines/TimelineHelper';
	import { eventItemStore, metadataStore } from '$lib/cache/Events';
	import type { LayoutData } from './$types';
	import TimelineView from '../TimelineView.svelte';
	import { extractThreadReferenceTags } from '$lib/nostr/protocol/nip10';
	import { fetchEvent, inThread } from '$lib/Thread';
	import { EventItem, ZapEventItem } from '$lib/Items';
	import ThreadActivity from './ThreadActivity.svelte';
	import { groupReactions } from './reaction-groups';
	import { appName } from '$lib/app';
	import { chronological, chronologicalItem } from '$lib/Constants';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import NotFound from '$lib/components/items/NotFound.svelte';
	import DateLink from '$lib/components/DateLink.svelte';
	import EventComponent from '$lib/components/items/EventComponent.svelte';
	import BackButton from '$lib/components/BackButton.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import {
		resolveClientLinks,
		type ClientLinks
	} from '$lib/features/client-links/application/resolve-client-links';

	interface Props {
		data: LayoutData;
	}

	let { data }: Props = $props();

	let focusedElement: HTMLDivElement | undefined = $state();

	// svelte-ignore state_referenced_locally
	let item: EventItem | undefined = $state(
		data.event !== undefined ? new EventItem(data.event) : undefined
	);

	let replyToEventItems: EventItem[] = $state([]);
	let repliedToEventItems: EventItem[] = $state([]);
	let repostEventItems: EventItem[] = $state([]);
	let reactionEventItems: EventItem[] = $state([]);
	let zapEventItems: ZapEventItem[] = $state([]);

	let clientLinks = $state<ClientLinks>();

	async function fetchReplies(
		originalReplyId: string | undefined,
		initialRootId: string | undefined,
		isActive: () => boolean
	): Promise<void> {
		let replyId = originalReplyId;
		let rootId = initialRootId;
		let i = 0;
		while (replyId !== undefined) {
			const replyToEventItem = await fetchEvent(replyId);
			if (!isActive()) {
				return;
			}
			console.debug('[thread reply]', replyToEventItem);
			if (replyToEventItem !== undefined) {
				replyToEventItems.unshift(replyToEventItem);
				replyToEventItems = replyToEventItems;
				const { root, reply } = extractThreadReferenceTags(replyToEventItem.event);
				replyId = reply?.at(1);
				if (rootId === undefined) {
					rootId = root?.at(1);
				}
			}
			i++;
			if (i > 20) {
				break;
			}
		}

		if (
			rootId !== undefined &&
			!replyToEventItems.some((x) => x.event.id === rootId) &&
			i <= 20
		) {
			const rootEventItem = await fetchEvent(rootId);
			if (!isActive()) {
				return;
			}
			console.debug('[thread root]', rootEventItem);
			if (rootEventItem !== undefined) {
				replyToEventItems.unshift(rootEventItem);
				replyToEventItems = replyToEventItems;
			}
		}

		await tick();
		if (!isActive()) {
			return;
		}
		if (focusedElement) {
			const header = focusedElement.closest('main')?.querySelector('header');
			if (header) {
				focusedElement.style.scrollMarginTop = `${header.getBoundingClientRect().height}px`;
			}
			focusedElement.scrollIntoView();
		}
	}

	function fetchThreads(
		rootId: string | undefined,
		original: Nostr.Event
	): Subscription | undefined {
		if (rootId === undefined) {
			return;
		}

		const repliedToEventsMap = new Map<string, Nostr.Event>();
		const req = createRxBackwardReq();
		const subscription = rxNostr
			.use(req)
			.pipe(tie, uniq())
			.subscribe({
				next: ({ event }) => {
					console.debug('[thread events next]', event.id);
					const { root, reply } = extractThreadReferenceTags(event);
					if (root?.at(1) === original.id || reply?.at(1) === original.id) {
						if (!repliedToEventItems.some((item) => item.id === event.id)) {
							insertIntoAscendingTimeline(event, repliedToEventItems);
							repliedToEventItems = repliedToEventItems;
						}
					} else {
						repliedToEventsMap.set(event.id, event);
					}
				},
				complete: () => {
					console.debug('[thread events complete]', repliedToEventsMap);
					for (const event of [...repliedToEventsMap]
						.map(([, event]) => event)
						.toSorted(chronological)) {
						const { reply } = extractThreadReferenceTags(event);
						if (
							repliedToEventItems.some((item) => item.id === reply?.at(1)) &&
							!repliedToEventItems.some((item) => item.id === event.id)
						) {
							insertIntoAscendingTimeline(event, repliedToEventItems);
						}
					}
					repliedToEventItems = repliedToEventItems;
				}
			});
		req.emit([{ kinds: [1], '#e': [rootId, original.id], since: original.created_at }]);
		req.over();

		return subscription;
	}

	function clear() {
		replyToEventItems = [];
		repliedToEventItems = [];
		repostEventItems = [];
		reactionEventItems = [];
		zapEventItems = [];
	}

	onMount(() => {
		$inThread = true;
	});

	onDestroy(() => {
		$inThread = false;
	});
	$effect(() => {
		const targetEventId = data.eventId;
		const subscriptions = new Subscription();

		untrack(() => {
			console.log('[thread event id]', targetEventId);

			clear();

			if (item?.id !== targetEventId) {
				item = $eventItemStore.get(targetEventId);
			}

			// Event
			if (item === undefined) {
				const eventReq = createRxOneshotReq({
					filters: [
						{
							ids: [targetEventId]
						}
					]
				});
				const eventSubscription = rxNostr
					.use(eventReq, {
						on: {
							defaultReadRelays: true,
							relays: data.relays
						}
					})
					.pipe(
						tie,
						uniq(),
						tap(({ event }) => {
							referencesReqEmit(event);
							authorActionReqEmit(event);
						})
					)
					.subscribe((packet) => {
						console.log('[thread event]', packet);
						item = new EventItem(packet.event);
					});
				subscriptions.add(eventSubscription);
			}

			// Related Events
			const relatedEventsReq = createRxOneshotReq({
				filters: [
					{
						kinds: [1, 6, 7, 9735],
						'#e': [targetEventId]
					}
				]
			});
			const observable = rxNostr.use(relatedEventsReq).pipe(
				tie,
				uniq(),
				tap(({ event }) => {
					referencesReqEmit(event);
					authorActionReqEmit(event);
				})
			);

			// Replies
			const repliesSubscription = merge(
				observable.pipe(filterByKind(1)),
				observable.pipe(filterByKind(42))
			)
				.pipe(
					filter(({ event }) => !repliedToEventItems.some((x) => x.event.id === event.id))
				)
				.subscribe((packet) => {
					console.debug('[thread kind 1]', packet);
					insertIntoAscendingTimeline(packet.event, repliedToEventItems);
					repliedToEventItems = repliedToEventItems;
				});
			subscriptions.add(repliesSubscription);

			// Repost
			const repostsSubscription = observable.pipe(filterByKind(6)).subscribe((packet) => {
				console.debug('[thread kind 6]', packet);
				const eventItem = new EventItem(packet.event);
				repostEventItems.sort(chronologicalItem);
				repostEventItems.push(eventItem);
				repostEventItems = repostEventItems;
			});
			subscriptions.add(repostsSubscription);

			// Reaction
			const reactionsSubscription = observable
				.pipe(
					filterByKind(7),
					filter(
						({ event }) =>
							event.tags.findLast(([tagName]) => tagName === 'e')?.at(1) ===
							targetEventId
					)
				)
				.subscribe((packet) => {
					console.debug('[thread kind 7]', packet);
					const eventItem = new EventItem(packet.event);
					reactionEventItems.sort(chronologicalItem);
					reactionEventItems.push(eventItem);
					reactionEventItems = reactionEventItems;
				});
			subscriptions.add(reactionsSubscription);

			// Zap
			const zapsSubscription = observable.pipe(filterByKind(9735)).subscribe((packet) => {
				if (
					!packet.event.tags.some(
						([name, invoice]) => name === 'bolt11' && invoice !== undefined
					)
				) {
					return;
				}

				console.debug('[thread kind 9735]', packet);

				let event: Nostr.Event | undefined;
				const description = packet.event.tags
					.find(
						([tagName, tagContent]) =>
							tagName === 'description' && tagContent !== undefined
					)
					?.at(1);
				if (description !== undefined) {
					console.debug('[thread kind 9734]', description);
					try {
						event = JSON.parse(description) as Nostr.Event;
						referencesReqEmit(event, true);
					} catch (error) {
						console.log('[zap description parse error]', description, error);
					}
				}

				if (event === undefined) {
					return;
				}

				const eventItem = new ZapEventItem(packet.event);
				zapEventItems.push(eventItem);
				zapEventItems.sort((x, y) => {
					const amountX = x.amount;
					const amountY = y.amount;
					return amountX === amountY
						? 0
						: amountX === undefined
							? -1
							: amountY === undefined
								? 1
								: amountY - amountX;
				});
			});
			subscriptions.add(zapsSubscription);
		});

		return () => subscriptions.unsubscribe();
	});
	let metadata = $derived(item !== undefined ? $metadataStore.get(item.event.pubkey) : undefined);
	let canonicalUrl = $derived(
		item !== undefined
			? `${page.url.origin}/${nip19.neventEncode({
					id: item.event.id,
					author: item.event.pubkey
				})}`
			: undefined
	);
	let reactionGroups = $derived(groupReactions(reactionEventItems));
	$effect(() => {
		const targetItem = item;

		if (targetItem === undefined) {
			return;
		}

		let active = true;

		console.debug('[thread item]', targetItem);
		const { root, reply } = extractThreadReferenceTags(targetItem.event);
		const rootId = root?.at(1);
		void fetchReplies(reply?.at(1), rootId, () => active).catch((error) => {
			console.error('[thread replies]', error);
		});
		const threadSubscription = fetchThreads(rootId, targetItem.event);

		return () => {
			active = false;
			threadSubscription?.unsubscribe();
		};
	});
	$effect(() => {
		const targetItem = item;

		clientLinks = undefined;
		if (targetItem === undefined) {
			return;
		}

		const subscription = resolveClientLinks(targetItem.event).subscribe((links) => {
			clientLinks = links;
		});
		return () => subscription.unsubscribe();
	});
</script>

<svelte:head>
	<title>
		{appName} - {item !== undefined
			? `${metadata?.displayName}: ${item.event.content}`
			: $_('pages.thread')}
	</title>
	{#if item !== undefined}
		<meta property="og:title" content={item.event.content} />
	{/if}
	{#if canonicalUrl !== undefined}
		<link href={canonicalUrl} rel="canonical" />
	{/if}
</svelte:head>

<PageHeader>
	{#snippet left()}
		<BackButton
			fallback={item?.id === data.eventId ? `/${nip19.npubEncode(item.event.pubkey)}` : '/'}
		/>
	{/snippet}
	{$_('pages.thread')}
</PageHeader>

<TimelineView
	items={replyToEventItems}
	readonly={false}
	showLoading={false}
	translationEnabled={true}
/>

<div bind:this={focusedElement} class="focused-post">
	{#if item === undefined}
		<NotFound />
	{:else}
		<EventComponent
			{item}
			readonly={false}
			full={true}
			translationEnabled={true}
			{clientLinks}
		/>
	{/if}
</div>

<div class="thread-summary">
	<ThreadActivity
		reposts={repostEventItems}
		reactions={reactionGroups}
		zaps={zapEventItems}
		event={item?.event}
	/>

	<nav class="thread-links">
		{#if item !== undefined}
			<DateLink
				slug={nip19.npubEncode(item.event.pubkey)}
				date={new Date(item.event.created_at * 1000)}>{$_('thread.date')}</DateLink
			>
		{/if}
		{#if repostEventItems.length > 0}
			<a href="/{page.params.slug}/reposts/after">{$_('thread.reposts.after.title')}</a>
		{/if}
		<a href="/{page.params.slug}/quotes">{$_('thread.quotes.title')}</a>
	</nav>
</div>

<TimelineView
	items={repliedToEventItems}
	readonly={false}
	showLoading={false}
	translationEnabled={true}
/>

<style>
	.thread-summary {
		border-block: var(--default-border);
	}

	.thread-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 1rem;
		padding: 0.5rem 16px 0.75rem;
		font-size: 0.875rem;
	}

	.thread-links :global(a) {
		text-decoration: underline;
		text-decoration-color: var(--separator-color);
		text-underline-offset: 0.2em;
	}

	.thread-links :global(a:hover),
	.thread-links :global(a:focus-visible) {
		text-decoration-color: currentColor;
	}

	@media (max-width: 600px) {
		.thread-links {
			padding-inline: 8px;
		}
	}
</style>
