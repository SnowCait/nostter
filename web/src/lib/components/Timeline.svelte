<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { _ } from 'svelte-i18n';
	import { EventItem } from '$lib/Items';
	import { deletedEventIdsByPubkey } from '$lib/features/event-deletion/application/deletion-state';
	import { isMuteEvent } from '$lib/stores/Author';
	import { auth } from '$lib/auth.svelte';
	import { isNotifiedEvent } from '$lib/features/notifications/application/is-notified-event';
	import Loading from './Loading.svelte';
	import EventComponent from './items/EventComponent.svelte';
	import type { NewTimeline } from '$lib/timelines/Timeline.svelte';
	import IconChevronsUp from '@tabler/icons-svelte-runes/icons/chevrons-up';
	import { sleep } from '$lib/Helper';
	import { HomeTimeline } from '$lib/timelines/HomeTimeline';
	import { excludeKinds } from '$lib/TimelineFilter';
	import { scrollY } from 'svelte/reactivity/window';
	import { isVisibleNotification } from '$lib/preferences/NotificationVisibility.svelte';
	import { onTimelineScrollToTop } from '$lib/timelines/ScrollToTop';
	import { navigateTo, preventMiddleClickDefault } from '$lib/EventNavigation';

	interface Props {
		timeline: NewTimeline;
		readonly?: boolean;
		showLoading?: boolean;
		createdAtFormat?: 'auto' | 'time';
		full?: boolean;
		canTransition?: boolean;
		scrollToTopTarget?: string;
	}

	let {
		timeline,
		readonly = false,
		showLoading = true,
		createdAtFormat = 'auto',
		full = false,
		canTransition = true,
		scrollToTopTarget
	}: Props = $props();

	let isTop = $state(true);
	let loadMoreAnchor = $state<HTMLElement>();

	async function newer() {
		const id = visibleEvents.at(0)?.id;
		timeline.newer();
		if (id === undefined) {
			return;
		}
		const latestElement = document.getElementById(id);
		if (latestElement === null) {
			return;
		}
		const before = latestElement.getBoundingClientRect();
		await tick();
		const after = latestElement.getBoundingClientRect();
		window.scrollTo({
			top: scrollY.current! + after.top - before.top
		});
	}

	async function older(): Promise<void> {
		const id = visibleEvents.at(-1)?.id;
		timeline.reduce();
		if (id === undefined) {
			return;
		}
		const oldestElement = document.getElementById(id);
		if (oldestElement === null) {
			return;
		}
		const before = oldestElement.getBoundingClientRect();
		await tick();
		const after = oldestElement.getBoundingClientRect();
		window.scrollTo({
			top: scrollY.current! + after.top - before.top
		});
		timeline.older();
	}

	//#region Scroll to top

	let scrollingToTop = false;

	async function scrollToTop(): Promise<void> {
		if (scrollingToTop) {
			return;
		}
		scrollingToTop = true;
		try {
			timeline.scrollToTop();
			await tick();
			window.scrollTo({
				top: 0,
				behavior: 'smooth'
			});
			// The reflection is not complete immediately after the tick
			await sleep(500);
			window.scrollTo({
				top: 0,
				behavior: 'smooth'
			});
		} finally {
			scrollingToTop = false;
		}
	}

	//#endregion

	onMount(() => {
		const disposeTimelineScrollToTop =
			scrollToTopTarget === undefined
				? undefined
				: onTimelineScrollToTop(scrollToTopTarget, scrollToTop);

		// Workaround for scroll position
		if (!timeline.latest) {
			setTimeout(() => {
				if (scrollY.current! > 0) {
					return;
				}
				newer();
			}, 1000);
		}

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting) && !timeline.loading) {
					older();
				}
			},
			{ rootMargin: '0px 0px 20% 0px' }
		);
		if (loadMoreAnchor !== undefined) {
			observer.observe(loadMoreAnchor);
		}

		return () => {
			observer.disconnect();
			disposeTimelineScrollToTop?.();
		};
	});

	$effect(() => {
		if (scrollY.current === 0 && !isTop) {
			untrack(() => {
				isTop = true;
				timeline.setIsTop(isTop);
				if (timeline.autoUpdate && !timeline.latest) {
					newer();
				}
			});
		}
	});

	$effect(() => {
		if (scrollY.current! > 0 && isTop) {
			untrack(() => {
				isTop = false;
				timeline.setIsTop(isTop);
			});
		}
	});

	let visibleEvents = $derived(
		timeline.events.filter(
			(event) =>
				!isMuteEvent(event) &&
				!$deletedEventIdsByPubkey.get(event.pubkey)?.has(event.id) &&
				// TODO: Not to depend on HomeTimeline in Svelte 5
				// NOTE: isVisibleNotification always includes followees
				(!(timeline instanceof HomeTimeline) ||
					(!$excludeKinds.includes(event.kind) && isVisibleNotification(event.pubkey)))
		)
	);
</script>

{#if !timeline.autoUpdate && !timeline.latest}
	<button onclick={newer} class="new">{$_('timeline.update')}</button>
{/if}

<section class="card">
	{#if scrollY.current! > 0}
		<div class="scroll-to-top">
			<button onclick={scrollToTop} class="scroll-to-top">
				<IconChevronsUp size="24" />
			</button>
		</div>
	{/if}

	{#each visibleEvents as event (event.id)}
		{@const item = new EventItem(event)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			id={item.id}
			class={canTransition ? 'canTransition-post' : ''}
			class:related={auth.pubkey !== undefined && isNotifiedEvent(item.event, auth.pubkey)}
			onmousedown={(e) => preventMiddleClickDefault(e, canTransition)}
			onmouseup={(e) => navigateTo(e, item.event, canTransition)}
		>
			<EventComponent {item} {readonly} {createdAtFormat} {full} />
		</div>
	{/each}
</section>

{#if showLoading && !timeline.oldest}
	<div class="loading"><Loading /></div>
{/if}

<div bind:this={loadMoreAnchor}></div>

<style>
	div.scroll-to-top {
		position: absolute;
		left: 50%;
	}

	button.new {
		width: 100%;
		border: var(--default-border);
		border-bottom: none;
		border-radius: var(--radius) var(--radius) 0 0;
		background: var(--accent-foreground);
		color: var(--secondary-accent);
	}

	button.scroll-to-top {
		position: fixed;
		top: 1.5rem;
		transform: translateX(-50%);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
		background: var(--accent-foreground);
		color: var(--secondary-accent);
		border: var(--default-border);
		z-index: 5;
	}

	button.scroll-to-top:hover {
		opacity: 1;
	}

	section {
		margin: 0;
		padding: 0;
		border-radius: 0;
		border-bottom: none;
		position: relative;
		overflow: visible;
	}

	section div:not(.scroll-to-top) {
		border-bottom: var(--default-border);

		animation-name: add;
		animation-duration: 0.8s;

		overflow-x: hidden;
		text-overflow: ellipsis;
	}

	.canTransition-post {
		cursor: pointer;
	}

	.canTransition-post:hover {
		background: var(--accent-surface-low);
	}

	:global(blockquote) {
		cursor: pointer;
	}

	:global(.canTransition-post blockquote:hover) {
		background: var(--accent-surface-high);
	}

	:global(blockquote:hover) {
		background: var(--accent-surface-low);
	}

	.related {
		border-left: 2px solid lightcoral;
	}

	.loading {
		margin: 1rem auto;
	}

	@keyframes add {
		0% {
			opacity: 0;
		}

		100% {
			opacity: 1;
		}
	}
</style>
