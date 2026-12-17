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
	import { EventItem, Metadata, ZapEventItem } from '$lib/Items';
	import ProfileIconList from './ProfileIconList.svelte';
	import { appName } from '$lib/app';
	import { chronological, chronologicalItem, emojisetAddressRegexp } from '$lib/Constants';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import CustomEmojiPopup from '$lib/components/content/CustomEmojiPopup.svelte';
	import { IconBolt, IconHeart, IconHeartBroken, IconRepeat } from '@tabler/icons-svelte-runes';
	import NotFound from '$lib/components/items/NotFound.svelte';
	import DateLink from '$lib/components/DateLink.svelte';
	import EventComponent from '$lib/components/items/EventComponent.svelte';
	import BackButton from '$lib/components/BackButton.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { SvelteMap } from 'svelte/reactivity';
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
	let items: EventItem[] = $state([]);

	let replyToEventItems: EventItem[] = $state([]);
	let repliedToEventItems: EventItem[] = $state([]);
	let repostEventItems: EventItem[] = $state([]);
	let reactionEventItems: EventItem[] = $state([]);
	let zapEventItemsMap = new SvelteMap<number | undefined, ZapEventItem[]>();

	let customEmojiData = $state(new Map<string, { shortcode: string; address?: string }>());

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
		items = [];
		replyToEventItems = [];
		repliedToEventItems = [];
		repostEventItems = [];
		reactionEventItems = [];
		zapEventItemsMap.clear();
		customEmojiData = new Map<string, { shortcode: string; address?: string }>();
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
				let eventItems = zapEventItemsMap.get(eventItem.amount) ?? [];
				eventItems.push(eventItem);
				zapEventItemsMap.set(eventItem.amount, eventItems);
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
	let repostMetadataList = $derived(
		repostEventItems
			.map((x) => $metadataStore.get(x.event.pubkey))
			.filter((x): x is Metadata => x !== undefined)
	);
	let reactionMetadataMap = $derived(
		reactionEventItems.reduce((map, item) => {
			let content = item.event.content;
			if (content === '') {
				content = '+';
			} else if (content.startsWith(':')) {
				const emojiTag = item.event.tags.find(
					([tagName, shortcode, url]) =>
						tagName === 'emoji' &&
						`:${shortcode}:` === content &&
						url !== undefined &&
						url !== ''
				);
				if (emojiTag !== undefined) {
					const [, shortcode, url, address] = emojiTag;
					try {
						new URL(url);
						content = url;
						if (!customEmojiData.has(url)) {
							customEmojiData.set(url, {
								shortcode,
								address:
									typeof address === 'string' &&
									emojisetAddressRegexp.test(address)
										? address
										: undefined
							});
						}
					} catch (error) {
						console.error('[custom emoji invalid]', item, error);
					}
				}
			}
			const items = map.get(content);
			if (items !== undefined) {
				items.push(item);
			} else {
				map.set(content, [item]);
			}
			return map;
		}, new Map<string, EventItem[]>())
	);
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

<section class="repost counter">
	<span class="icon"><IconRepeat /></span>
	<span class="count">{repostEventItems.length}</span>
	<ProfileIconList metadataList={repostMetadataList} />
</section>
{#each [...reactionMetadataMap] as [content, metadataList]}
	<section class="reaction counter">
		{#if content === '+'}
			<span class="icon heart"><IconHeart /></span>
		{:else if content === '-'}
			<span class="icon heart"><IconHeartBroken /></span>
		{:else if URL.canParse(content)}
			<span class="icon">
				<CustomEmojiPopup
					url={content}
					text={customEmojiData.get(content)!.shortcode}
					address={customEmojiData.get(content)!.address}
					event={item?.event}
				/>
			</span>
		{:else}
			<span class="icon reaction-text">{content}</span>
		{/if}
		<span class="count">{metadataList.length}</span>
		<ProfileIconList
			metadataList={metadataList.map((item) => $metadataStore.get(item.event.pubkey))}
		/>
	</section>
{:else}
	<section class="reaction counter">
		<span class="icon heart">
			<IconHeart />
		</span>
		<span class="count">0</span>
		<ProfileIconList
			metadataList={items.map((item) => $metadataStore.get(item.event.pubkey))}
		/>
	</section>
{/each}
{#each [...zapEventItemsMap].sort( ([amountX], [amountY]) => (amountX === undefined ? -1 : amountY === undefined ? 1 : amountY - amountX) ) as [amount, zapEventItems]}
	<section class="zap counter">
		<span class="icon"><IconBolt /></span>
		{#if amount !== undefined}
			<span class="amount">{amount.toLocaleString()}</span>
		{/if}
		<ProfileIconList
			metadataList={zapEventItems.map((item) =>
				$metadataStore.get(item.requestEvent?.pubkey ?? item.event.pubkey)
			)}
		/>
	</section>
{:else}
	<section class="zap counter">
		<span class="icon"><IconBolt /></span>
		<span class="count">-</span>
	</section>
{/each}
<nav class="page-section">
	{#if item !== undefined}
		<div>
			<DateLink
				slug={nip19.npubEncode(item.event.pubkey)}
				date={new Date(item.event.created_at * 1000)}
			>
				{$_('thread.date')}
			</DateLink>
		</div>
	{/if}
	{#if repostEventItems.length > 0}
		<div>
			<a href="/{page.params.slug}/reposts/after">{$_('thread.reposts.after.title')}</a>
		</div>
	{/if}
	<div>
		<a href="/{page.params.slug}/quotes">{$_('thread.quotes.title')}</a>
	</div>
</nav>

<TimelineView
	items={repliedToEventItems}
	readonly={false}
	showLoading={false}
	translationEnabled={true}
/>

<style>
	section {
		margin: 0.5rem auto;
		padding: 6px;
	}

	.focused-post,
	.counter {
		border-bottom: var(--default-border);
	}

	.counter {
		display: flex;
		align-items: center;
	}

	.icon {
		margin-right: 0.5rem;
		height: 24px;
	}

	.reaction-text {
		flex: 1 1 0;
		/* Reserve room for an emoji and an ellipsis when profile icons wrap. */
		min-width: 2lh;
		max-width: max-content;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.reaction .count {
		flex-shrink: 0;
	}

	.count,
	.amount {
		margin-right: 0.5rem;
	}

	.repost .icon {
		color: var(--green);
	}

	.heart {
		color: var(--pink);
	}

	.zap .icon {
		color: var(--yellow);
	}

	nav div + div {
		margin-top: 0.5rem;
	}

	a {
		text-decoration: underline;
	}
</style>
