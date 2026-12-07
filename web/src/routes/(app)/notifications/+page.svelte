<script lang="ts">
	import { createRxOneshotReq, now, uniq } from 'rx-nostr';
	import { tap } from 'rxjs';
	import { _ } from 'svelte-i18n';
	import { beforeNavigate, goto } from '$app/navigation';
	import { authorActionReqEmit } from '$lib/author/Action';
	import { referencesReqEmit, rxNostr, storeSeenOn, tie } from '$lib/timelines/MainTimeline';
	import { appName } from '$lib/app';
	import { minTimelineLength } from '$lib/Constants';
	import { EventItem } from '$lib/Items';
	import { lastReadAt, notifiedEventItems } from '$lib/author/Notifications';
	import { auth } from '$lib/auth.svelte';
	import TimelineView from '../TimelineView.svelte';
	import NotificationTimeline from './NotificationTimeline.svelte';
	import {
		IconAt,
		IconBell,
		IconBolt,
		IconDots,
		IconHeart,
		IconRepeat
	} from '@tabler/icons-svelte-runes';
	import { createTabs, melt } from '@melt-ui/svelte';
	import { crossfade } from 'svelte/transition';
	import { cubicInOut } from 'svelte/easing';
	import { isVisibleNotification } from '$lib/preferences/NotificationVisibility.svelte';
	import { createNotificationFilter } from '$lib/features/notifications/domain/create-notification-filter';
	import { isNotifiedEvent } from '$lib/features/notifications/application/is-notified-event';
	import { isValidPubkey } from '$lib/nostr/protocol/pubkey';

	const {
		elements: { root, list, content, trigger },
		states: { value }
	} = createTabs({ defaultValue: 'all' });

	const triggers = [
		{ id: 'all', icon: IconBell, color: 'var(--accent)' },
		{ id: 'mentions', icon: IconAt, color: 'var(--red)' },
		{ id: 'reposts', icon: IconRepeat, color: 'var(--green)' },
		{ id: 'reactions', icon: IconHeart, color: 'var(--pink)' },
		{ id: 'zaps', icon: IconBolt, color: 'var(--orange)' },
		{ id: 'others', icon: IconDots, color: 'var(--accent)' }
	];

	const [send, receive] = crossfade({ duration: 250, easing: cubicInOut });

	let items = $derived(
		$notifiedEventItems.filter((item) => isVisibleNotification(item.event.pubkey))
	);

	$effect(() => {
		if (auth.isReady && !auth.isAuthenticated) {
			goto('/');
		}
	});

	beforeNavigate(async () => {
		console.debug('[notifications page leave]');

		const signer = auth.signer;
		if (signer === undefined) {
			return;
		}

		const event = await signer.signEvent({
			kind: 30078,
			content: '',
			tags: [['d', 'nostter-read']],
			created_at: now()
		});
		rxNostr.send(event);
		lastReadAt.set(event.created_at);
	});

	async function load() {
		console.log('[rx-nostr notification timeline load]');
		const currentPubkey = auth.pubkey;

		if (!isValidPubkey(currentPubkey)) {
			console.warn('[rx-nostr notification timeline invalid pubkey]', currentPubkey);
			return;
		}

		let firstLength = $notifiedEventItems.length;
		let count = 0;
		let until =
			$notifiedEventItems.length > 0
				? $notifiedEventItems[$notifiedEventItems.length - 1].event.created_at
				: Math.floor(Date.now() / 1000);
		let seconds = 6 * 60 * 60;

		while ($notifiedEventItems.length - firstLength < minTimelineLength && count < 10) {
			const since = until - seconds;
			console.log(
				'[rx-nostr notification timeline period]',
				new Date(since * 1000),
				new Date(until * 1000)
			);

			const filter = createNotificationFilter(currentPubkey, since, until);
			if (filter === undefined) {
				return;
			}
			const filters = [filter];

			console.debug(
				'[rx-nostr notification timeline REQ]',
				filters,
				rxNostr.getAllRelayStatus()
			);
			const pastEventsReq = createRxOneshotReq({ filters });
			await new Promise<void>((resolve, reject) => {
				rxNostr
					.use(pastEventsReq)
					.pipe(
						tie,
						uniq(),
						tap(({ event, from }) => {
							referencesReqEmit(event);
							authorActionReqEmit(event);
							storeSeenOn(event.id, from);
						})
					)
					.subscribe({
						next: async (packet) => {
							console.debug('[rx-nostr notification timeline packet]', packet);
							if (!(
								since <= packet.event.created_at && packet.event.created_at < until
							)) {
								console.warn(
									'[rx-nostr notification timeline out of period]',
									packet,
									since,
									until
								);
								return;
							}
							if (!isNotifiedEvent(packet.event, currentPubkey)) {
								return;
							}
							if ($notifiedEventItems.some((x) => x.event.id === packet.event.id)) {
								console.warn(
									'[rx-nostr notification timeline duplicate]',
									packet.event
								);
								return;
							}
							const item = new EventItem(packet.event);
							const index = $notifiedEventItems.findIndex(
								(x) => x.event.created_at < item.event.created_at
							);
							if (index < 0) {
								$notifiedEventItems.push(item);
							} else {
								$notifiedEventItems.splice(index, 0, item);
							}
							$notifiedEventItems = $notifiedEventItems;
						},
						complete: () => {
							console.log('[rx-nostr notification timeline complete]');
							resolve();
						},
						error: (error) => {
							reject(error);
						}
					});
			});

			until -= seconds;
			seconds *= 2;
			count++;
			console.log(
				'[rx-nostr notification timeline loaded]',
				count,
				until,
				seconds / 3600,
				$notifiedEventItems.length
			);
		}
	}
</script>

<svelte:head>
	<title>{appName} - {$_('layout.header.notifications')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<h1>{$_('layout.header.notifications')}</h1>

<div use:melt={$root}>
	<div use:melt={$list} class="tabs">
		{#each triggers as triggerItem}
			<button
				use:melt={$trigger(triggerItem.id)}
				class="trigger"
				title={$_(`notifications.tabs.${triggerItem.id}`)}
				aria-label={$_(`notifications.tabs.${triggerItem.id}`)}
			>
				<triggerItem.icon size={20} color={triggerItem.color} />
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
	<div use:melt={$content('all')}>
		<NotificationTimeline authenticated={auth.isAuthenticated} {items} {load} />
	</div>
	<div use:melt={$content('mentions')}>
		<TimelineView items={items.filter((item) => item.event.kind === 1)} showLoading={false} />
	</div>
	<div use:melt={$content('reposts')}>
		<TimelineView
			items={items.filter((item) => [6, 16].includes(item.event.kind))}
			showLoading={false}
		/>
	</div>
	<div use:melt={$content('reactions')}>
		<TimelineView items={items.filter((item) => item.event.kind === 7)} showLoading={false} />
	</div>
	<div use:melt={$content('zaps')}>
		<TimelineView
			items={items.filter((item) => item.event.kind === 9735)}
			showLoading={false}
		/>
	</div>
	<div use:melt={$content('others')}>
		<TimelineView
			items={items.filter((item) => ![1, 6, 16, 7, 9735].includes(item.event.kind))}
			showLoading={false}
		/>
	</div>
</div>

<style>
	h1 {
		display: flex;
		justify-content: space-between;
	}
</style>
