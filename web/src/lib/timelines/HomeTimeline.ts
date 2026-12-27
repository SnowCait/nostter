import {
	createRxBackwardReq,
	createRxForwardReq,
	filterAsync,
	filterByKind,
	filterByKinds,
	latestEach,
	now,
	uniq,
	type LazyFilter
} from 'rx-nostr';
import { filter, share, tap, Subscription } from 'rxjs';
import type * as Nostr from 'nostr-typedef';
import { referencesReqEmit, rxNostr, storeSeenOn, tie } from './MainTimeline';
import { filterAndCacheNewerAccountEvents } from '$lib/cache/account-event-cache-stream';
import { kinds as Kind } from 'nostr-tools';
import { get } from 'svelte/store';
import { bookmarkEvent, legacyBookmarkEvent } from '$lib/author/Bookmark.svelte';
import {
	authorActionReqEmit,
	updateReactionedEvents,
	updateRepostedEvents
} from '$lib/author/Action';
import { customEmojiListEvent, storeCustomEmojis } from '$lib/author/CustomEmojis';
import { isProfileBadgesEvent, updateProfileBadgesEvent } from '$lib/author/ProfileBadges';
import { authorChannelsEventStore } from '$lib/cache/Events';
import { updateFolloweesStore } from '$lib/Contacts';
import { findIdentifier } from '$lib/nostr/protocol/event-address';
import { Preferences, preferencesStore } from '$lib/Preferences';
import { followingHashtags, updateFollowingHashtags } from '$lib/Interest';
import { EventItem } from '$lib/Items';
import { ToastNotification } from '$lib/ToastNotification';
import { chunk } from '$lib/array';
import {
	homeFolloweesFilterKinds,
	filterLimitItems,
	legacyBookmarkIdentifier,
	parameterizedReplaceableKinds,
	replaceableKinds,
	authorFilterReplaceableKinds,
	authorFilterKinds,
	authorHashtagsFilterKinds,
	notificationsFilterKinds,
	minTimelineLength,
	reverseChronological,
	followeesFilterKinds
} from '$lib/Constants';
import { updateUserStatus, userStatusReqEmit } from '$lib/UserStatus';
import { ingestRemoteMute } from '$lib/features/mute/application/regular-mute-runtime.svelte';
import { ingestRemoteKindMute } from '$lib/features/mute/application/kind-mute-runtime.svelte';
import { lastReadAt, notifiedEventItems } from '../author/Notifications';
import { saveLastNote } from '../stores/LastNotes';
import { isPeopleList, storePeopleList } from '$lib/author/PeopleLists';
import { markEventsDeleted } from '$lib/features/event-deletion/application/deletion-state';
import { NewTimeline } from './Timeline.svelte';
import { excludeKinds } from '$lib/TimelineFilter';
import { fetchMinutes } from '$lib/Helper';
import { isVisibleNotification } from '$lib/preferences/NotificationVisibility.svelte';
import { updateBlossomServerList } from '$lib/author/BlossomServerList.svelte';
import { createListContentDecrypter } from '$lib/List';
import { auth } from '$lib/auth.svelte';
import { isNotifiedEvent } from '$lib/features/notifications/application/is-notified-event';
import { storeRemoteMetadata } from '$lib/features/profile/application/profile.svelte';
import { isTimelineEventVisible } from './timeline-event-visibility';
import { deletedEventIdsByPubkey } from '$lib/features/event-deletion/application/deletion-state';
import { readAloud } from '$lib/features/read-aloud/application/read-aloud.svelte';

const maxTimelineLength = minTimelineLength * 2;
const maxOlderInFlight = 2;

export class HomeTimeline extends NewTimeline {
	public filter = (event: Nostr.Event) =>
		!get(excludeKinds).includes(event.kind) && isVisibleNotification(event.pubkey);

	//#endregion

	//#region setIsTop

	#isTop = true;

	public setIsTop(isTop: boolean): void {
		this.#isTop = isTop;
	}

	//#endregion

	//#region Subscription

	#req = createRxForwardReq();

	#createSubscriptions(): void {
		console.debug('[home timeline create subscriptions]');
		const accountPubkey = auth.pubkey;
		if (accountPubkey === undefined) {
			throw new Error('Not authenticated');
		}
		const observable$ = rxNostr.use(this.#req).pipe(tie, uniq(), share());
		const author$ = observable$.pipe(
			filter(({ event }) => event.pubkey === accountPubkey),
			share()
		);
		author$
			.pipe(filterByKind(Kind.Repost))
			.subscribe(({ event }) => updateRepostedEvents([event]));
		author$
			.pipe(filterByKind(Kind.Reaction))
			.subscribe(({ event }) => updateReactionedEvents([event]));
		const replaceable$ = author$.pipe(
			filterByKinds(replaceableKinds),
			latestEach(({ event }) => event.kind),
			filterAndCacheNewerAccountEvents(),
			tap(({ event }) => console.debug('[author event]', event.kind, event)),
			share()
		);
		replaceable$.pipe(filterByKind(Kind.Contacts)).subscribe(({ event }) => {
			updateFolloweesStore(event.tags);
			this.subscribe();
		});
		replaceable$.pipe(filterByKind(Kind.Mutelist)).subscribe(async ({ event }) => {
			const signer = auth.signer;
			const decryptPrivateListContent =
				signer === undefined ? undefined : createListContentDecrypter(signer);
			await ingestRemoteMute(accountPubkey, event, decryptPrivateListContent);
		});
		replaceable$
			.pipe(filterByKind(Kind.PublicChatsList))
			.subscribe(({ event }) => authorChannelsEventStore.set(event));
		replaceable$.pipe(filterByKind(Kind.InterestsList)).subscribe(({ event }) => {
			updateFollowingHashtags(event);
			this.subscribe();
		});
		replaceable$.pipe(filterByKind(Kind.UserEmojiList)).subscribe(({ event }) => {
			customEmojiListEvent.set(event);
			storeCustomEmojis(event);
		});
		replaceable$
			.pipe(filterByKind(Kind.BookmarkList))
			.subscribe(({ event }) => bookmarkEvent.set(event));
		replaceable$
			.pipe(filterByKind(Kind.BlossomServerList))
			.subscribe(({ event }) => updateBlossomServerList(accountPubkey, event));
		replaceable$
			.pipe(filter(({ event }) => isProfileBadgesEvent(event)))
			.subscribe(({ event }) => updateProfileBadgesEvent(event));
		const addressable$ = author$.pipe(
			filterByKinds(parameterizedReplaceableKinds),
			latestEach(({ event }) => `${event.kind}:${findIdentifier(event.tags) ?? ''}`),
			filterAndCacheNewerAccountEvents(),
			tap(({ event }) =>
				console.debug('[author event]', event.kind, findIdentifier(event.tags), event)
			),
			share()
		);
		addressable$
			.pipe(
				filterByKind(Kind.Followsets),
				filterAsync(({ event }) =>
					isPeopleList(event, () => ({ nip04: auth.signer?.nip04 }))
				)
			)
			.subscribe(({ event }) => storePeopleList(event));
		addressable$
			.pipe(
				filterByKind(Kind.Genericlists),
				filter(({ event }) => findIdentifier(event.tags) === legacyBookmarkIdentifier)
			)
			.subscribe(({ event }) => legacyBookmarkEvent.set(event));
		addressable$.pipe(filterByKind(30007)).subscribe(async ({ event }) => {
			const signer = auth.signer;
			const decryptPrivateListContent =
				signer === undefined ? undefined : createListContentDecrypter(signer);
			await ingestRemoteKindMute(accountPubkey, event, decryptPrivateListContent);
		});
		addressable$
			.pipe(filter(({ event }) => isProfileBadgesEvent(event)))
			.subscribe(({ event }) => updateProfileBadgesEvent(event));
		addressable$.pipe(filterByKind(Kind.Application)).subscribe(({ event }) => {
			const identifier = findIdentifier(event.tags);
			if (identifier === 'nostter-read') {
				console.debug('[last read at]', new Date(event.created_at * 1000));
				lastReadAt.set(event.created_at);
			} else if (identifier === 'nostter-preferences') {
				const preferences = new Preferences(event.content);
				preferencesStore.set(preferences);
			}
		});
		observable$
			.pipe(
				filterByKind(Kind.Metadata),
				latestEach(({ event }) => event.pubkey)
			)
			.subscribe(({ event }) => storeRemoteMetadata(event));
		observable$
			.pipe(filterByKind(Kind.EventDeletion))
			.subscribe(({ event }) => markEventsDeleted(event));
		observable$
			.pipe(filterByKind(Kind.BadgeAward))
			.subscribe(({ event, from }) => storeSeenOn(event.id, from)); // TODO: Migrate to tie
		observable$
			.pipe(filterByKind(Kind.UserStatuses))
			.subscribe(({ event }) => updateUserStatus(event));
		const timeline$ = observable$.pipe(
			filterByKinds(
				[
					Kind.EventDeletion,
					Kind.UserStatuses,
					...replaceableKinds,
					...parameterizedReplaceableKinds
				],
				{
					not: true
				}
			),
			filter(({ event }) => !this.hasEvent(event.id)),
			tap(({ event }) => referencesReqEmit(event)),
			share()
		);
		timeline$.subscribe(({ event }) => {
			const lastId = this.eventsStore.at(0)?.id;
			this.unshiftEvent(event);
			this.latestId = event.id;
			if (this.autoUpdate && this.#isTop && this.eventsForView.at(0)?.id === lastId) {
				this.eventsForView = [event, ...this.eventsForView].slice(0, maxTimelineLength);
			}
		});
		timeline$
			.pipe(
				filter(({ event }) => isNotifiedEvent(event, accountPubkey)),
				filter(({ event }) => !get(notifiedEventItems).some((x) => x.event.id === event.id))
			)
			.subscribe(({ event }) => {
				const eventItem = new EventItem(event);
				const $notifiedEventItems = get(notifiedEventItems);
				$notifiedEventItems.unshift(eventItem);
				notifiedEventItems.set($notifiedEventItems);

				const toast = new ToastNotification();
				toast.notify(event);
			});
		timeline$
			.pipe(
				filterByKind(Kind.ShortTextNote),
				tap(({ event }) => userStatusReqEmit([event.pubkey]))
			)
			.subscribe(({ event }) => {
				saveLastNote(event);
				if (
					readAloud.enabled &&
					isTimelineEventVisible(
						event,
						get(deletedEventIdsByPubkey),
						true,
						get(excludeKinds)
					)
				) {
					readAloud.speak(event);
				}
			});
	}

	#createForwardFilters(): LazyFilter[] {
		const accountPubkey = auth.pubkey;
		if (accountPubkey === undefined) {
			throw new Error('Not authenticated');
		}

		const followees = auth.followees;

		const followeesFilter: LazyFilter[] = chunk(followees, filterLimitItems).map(
			(chunkedAuthors) => {
				return {
					kinds: homeFolloweesFilterKinds,
					authors: chunkedAuthors,
					since: now
				};
			}
		);

		const notificationsFilter: LazyFilter = {
			kinds: notificationsFilterKinds,
			'#p': [accountPubkey],
			since: now
		};

		const authorFilters: LazyFilter[] = [
			{
				kinds: authorFilterReplaceableKinds,
				authors: [accountPubkey]
			},
			{
				kinds: authorFilterKinds,
				authors: [accountPubkey],
				since: now
			}
		];

		const $followingHashtags = get(followingHashtags);
		if ($followingHashtags.length > 0) {
			authorFilters.push({
				kinds: authorHashtagsFilterKinds,
				'#t': $followingHashtags,
				since: now
			});
		}

		return [...followeesFilter, notificationsFilter, ...authorFilters];
	}

	#createBackwardFilters(until: number, since?: number, limit?: number): LazyFilter[] {
		const accountPubkey = auth.pubkey;
		if (accountPubkey === undefined) {
			throw new Error('Not authenticated');
		}

		const followees = auth.followees;
		const $followingHashtags = get(followingHashtags);

		const followeesFilters = chunk(followees, filterLimitItems).map((chunkedAuthors) => {
			return {
				kinds: followeesFilterKinds,
				authors: chunkedAuthors,
				until,
				since,
				limit
			};
		});

		const authorFilters: LazyFilter[] = [
			{
				kinds: notificationsFilterKinds,
				'#p': [accountPubkey],
				until,
				since,
				limit
			},
			{
				kinds: [Kind.Reaction],
				authors: [accountPubkey],
				until,
				since,
				limit
			}
		];

		if ($followingHashtags.length > 0) {
			authorFilters.push({
				kinds: [Kind.ShortTextNote],
				'#t': $followingHashtags,
				until,
				since,
				limit
			});
		}

		return [...followeesFilters, ...authorFilters];
	}

	#first = true;

	subscribe(): void {
		if (this.#first) {
			this.#first = false;
			this.#createSubscriptions();
		}
		const filters = this.#createForwardFilters();
		console.debug('[home timeline REQ]', filters);
		this.#req.emit(filters);
	}

	unsubscribe(): void {
		// Noop
	}

	//#endregion

	//#region Older

	readonly #olderOperations = new Set<Subscription>();
	readonly #fetchEnoughSubscriptions = new Set<Subscription>();
	// `until` of the next bounded backward REQ
	#olderCursor: number | undefined;
	// Number of bounded backward REQs started since the last clear
	#olderStartedCount = 0;

	#recovery = new Subscription();

	cancelRecovery(): void {
		this.#recovery.unsubscribe();
		this.#recovery = new Subscription();
	}

	// Keep bounded windows only for relays that could not finish while disconnected.
	#recoverOnReconnect(
		filters: LazyFilter[],
		relays: string[],
		notify: boolean,
		accountPubkey: string | undefined
	): void {
		if (auth.pubkey !== accountPubkey) {
			return;
		}
		const pending = new Set(
			relays.filter((url) => rxNostr.getRelayStatus(url)?.connection !== 'connected')
		);
		if (pending.size === 0) {
			return;
		}
		const subscription = rxNostr
			.createConnectionStateObservable()
			.subscribe(({ from, state }) => {
				if (auth.pubkey !== accountPubkey) {
					subscription.unsubscribe();
					return;
				}
				if (state !== 'connected' || !pending.delete(from)) {
					return;
				}
				if (pending.size === 0) {
					subscription.unsubscribe();
				}
				if (rxNostr.getDefaultRelay(from)?.read) {
					this.#retrieve(filters, [from], notify);
				}
			});
		this.#recovery.add(subscription);
	}

	get loading(): boolean {
		return this.#olderOperations.size >= maxOlderInFlight;
	}

	clear(): void {
		super.clear();
		this.cancelRecovery();
		for (const subscription of [...this.#olderOperations, ...this.#fetchEnoughSubscriptions]) {
			subscription.unsubscribe();
		}
		this.#olderOperations.clear();
		this.#fetchEnoughSubscriptions.clear();
		this.#olderCursor = undefined;
		this.#olderStartedCount = 0;
	}

	older(): void {
		if (this._oldest) {
			return;
		}

		let count = 0;

		if (this.eventsForView.length > 0) {
			const index = this.eventsStore.findIndex(
				(event) => event.id === this.eventsForView[this.eventsForView.length - 1].id
			);
			const events = this.eventsStore.slice(index + 1, index + 1 + minTimelineLength);
			this.eventsForView = [...this.eventsForView, ...events];
			count += events.length;
		}

		if (count >= minTimelineLength || this.loading) {
			return;
		}

		// The boundary timestamp overlaps with the previous REQ because multiple events can share it
		const until = this.#olderCursor ?? this.eventsStore.at(-1)?.created_at ?? now();
		const since = until - fetchMinutes(auth.followees.length) * 60;
		this.#olderCursor = since;
		this.#olderStartedCount++;

		const filters = this.#createBackwardFilters(until, since);
		const relays = Object.keys(rxNostr.getDefaultRelays({ filter: 'read-all' }));
		const recovery = this.#recovery;
		const accountPubkey = auth.pubkey;
		const pubkeys = new Set<string>();
		const req = createRxBackwardReq();
		const subscription = rxNostr
			.use(req)
			.pipe(
				tie,
				uniq(),
				filter(({ event }) => !this.hasEvent(event.id)),
				tap(({ event }) => {
					referencesReqEmit(event);
					authorActionReqEmit(event);
					pubkeys.add(event.pubkey);
					if (event.kind === Kind.ShortTextNote) {
						saveLastNote(event);
					}
				})
			)
			.subscribe({
				next: ({ event }) => {
					this.#insertEvent(event);
					count++;
					if (this.latestId === undefined) {
						this.latestId = event.id;
					}
				},
				complete: () => {
					this.#olderOperations.delete(subscription);
					console.debug('[home timeline older complete]', count);
					if (!recovery.closed) {
						this.#recoverOnReconnect(filters, relays, false, accountPubkey);
					}
					userStatusReqEmit([...pubkeys]);
					// After a sparse first load the sentinel may stay intersecting, so the UI won't request the second one.
					// The count is still 1 only if this is the first REQ and the second one hasn't started.
					if (
						this.#olderStartedCount === 1 &&
						this.eventsForView.length < minTimelineLength / 2
					) {
						this.older();
					}
					if (count >= minTimelineLength) {
						return;
					}
					this.#fetchEnough(minTimelineLength - count, (events) => {
						for (const event of events) {
							if (this.#insertEvent(event)) {
								count++;
							}
						}
						console.debug(
							'[home timeline fetch enough complete]',
							events.length,
							count
						);
						if (count === 0) {
							this._oldest = true;
						}
					});
				},
				error: (error) => {
					console.error('[home timeline load older error]', error);
					this.#olderOperations.delete(subscription);
				}
			});
		this.#olderOperations.add(subscription);
		console.debug('[home timeline older REQ]', filters);
		req.emit(filters);
		req.over();
	}

	// The callback is not called once clear() unsubscribes, so stale results never reach the cleared timeline
	#fetchEnough(limit: number, onComplete: (events: Nostr.Event[]) => void): void {
		const req = createRxBackwardReq();
		const events: Nostr.Event[] = [];
		const subscription = rxNostr
			.use(req)
			.pipe(
				// Don't filter before slice
				tie,
				uniq(),
				tap(({ event }) => {
					referencesReqEmit(event);
					authorActionReqEmit(event);
					if (event.kind === Kind.ShortTextNote) {
						saveLastNote(event);
					}
				})
			)
			.subscribe({
				next: ({ event }) => events.push(event),
				complete: () => {
					this.#fetchEnoughSubscriptions.delete(subscription);
					const filteredEvents = events
						.toSorted(reverseChronological)
						.slice(0, limit * 2)
						.filter((event) => !this.hasEvent(event.id))
						.slice(0, limit);
					const oldest = filteredEvents.at(-1);
					if (oldest !== undefined && this.#olderCursor !== undefined) {
						// Another operation may have already moved the cursor further back
						this.#olderCursor = Math.min(this.#olderCursor, oldest.created_at);
					}
					const pubkeys = new Set<string>(filteredEvents.map((e) => e.pubkey));
					userStatusReqEmit([...pubkeys]);
					onComplete(filteredEvents);
				},
				error: () => {
					this.#fetchEnoughSubscriptions.delete(subscription);
					onComplete([]);
				}
			});
		this.#fetchEnoughSubscriptions.add(subscription);
		const filters = this.#createBackwardFilters(
			this.eventsStore.at(-1)?.created_at ?? now(),
			undefined,
			limit * 2
		);
		console.debug('[home timeline fetch enough REQ]', filters);
		req.emit(filters);
		req.over();
	}

	#insertEvent(event: Nostr.Event): boolean {
		if (this.hasEvent(event.id)) {
			return false;
		}
		const index = this.eventsStore.findIndex((e) => e.created_at < event.created_at);
		if (index < 0) {
			this.pushEvents(event);
			this.eventsForView = [...this.eventsForView, event];
		} else {
			this.insertEventAt(index, event);
			const indexForView = this.eventsForView.findIndex(
				(e) => e.created_at < event.created_at
			);
			if (indexForView < 0) {
				console.warn('[home timeline logic error');
			} else {
				this.eventsForView = this.eventsForView.toSpliced(indexForView, 0, event);
			}
		}
		return true;
	}

	//#endregion

	#insertNotifiedEvent(event: Nostr.Event, accountPubkey: string): void {
		if (!isNotifiedEvent(event, accountPubkey)) {
			return;
		}
		const $notifiedEventItems = get(notifiedEventItems);
		if ($notifiedEventItems.some((item) => item.event.id === event.id)) {
			return;
		}
		const item = new EventItem(event);
		const index = $notifiedEventItems.findIndex((x) => x.event.created_at < event.created_at);
		notifiedEventItems.set(
			index < 0
				? [...$notifiedEventItems, item]
				: $notifiedEventItems.toSpliced(index, 0, item)
		);
	}

	public retrieve(until: number, since: number): void {
		this.#retrieve(this.#createBackwardFilters(until, since));
	}

	#retrieve(filters: LazyFilter[], relays?: string[], notify = true): void {
		const accountPubkey = auth.pubkey;
		if (accountPubkey === undefined) {
			throw new Error('Not authenticated');
		}

		const targets = relays ?? Object.keys(rxNostr.getDefaultRelays({ filter: 'read-all' }));
		const pubkeys = new Set<string>();
		const req = createRxBackwardReq();
		const subscription = rxNostr
			.use(req, relays === undefined ? undefined : { relays })
			.pipe(
				tie,
				uniq(),
				filter(({ event }) => auth.pubkey === accountPubkey && !this.hasEvent(event.id)),
				tap(({ event }) => {
					referencesReqEmit(event);
					authorActionReqEmit(event);
					pubkeys.add(event.pubkey);
					if (event.kind === Kind.ShortTextNote) {
						saveLastNote(event);
					}
				})
			)
			.subscribe({
				next: ({ event }) => {
					this.#insertEvent(event);
					if (this.latestId === undefined) {
						this.latestId = event.id;
					}
					if (notify) {
						this.#insertNotifiedEvent(event, accountPubkey);
					}
				},
				complete: async () => {
					console.debug('[home timeline retrieve complete]');
					if (relays === undefined && auth.pubkey === accountPubkey) {
						this.#recoverOnReconnect(filters, targets, notify, accountPubkey);
					}
					userStatusReqEmit([...pubkeys]);
				},
				error: (error) => {
					console.error('[home timeline load retrieve error]', error);
				}
			});
		this.#recovery.add(subscription);
		console.debug('[home timeline retrieve REQ]', filters);
		req.emit(filters);
		req.over();
	}
}

export const timeline = new HomeTimeline();
