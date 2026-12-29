import { writable } from 'svelte/store';
import {
	createRxBackwardReq,
	createRxForwardReq,
	filterByKind,
	latestEach,
	now,
	uniq
} from 'rx-nostr';
import { filter, share, tap, Subscription } from 'rxjs';
import { Metadata } from 'nostr-tools/kinds';
import type { Timeline } from './Timeline.svelte';
import { referencesReqEmit, rxNostr, tie } from './MainTimeline';
import { authorActionReqEmit } from '$lib/author/Action';
import { chunk } from '$lib/array';
import {
	filterLimitItems,
	minTimelineLength,
	followeesFilterKinds,
	timelineLoadSince,
	relatesFilterKinds
} from '$lib/Constants';
import { Timeline as TL } from '$lib/Timeline';
import { fetchMinutes } from '$lib/Helper';
import { EventItem } from '$lib/Items';
import { storeRemoteMetadata } from '$lib/features/profile/application/profile.svelte';

export const timelinesMap = new Map<string, UserFollowingTimeline>();
export const currentPubkey = writable<string | undefined>();

export class UserFollowingTimeline implements Timeline {
	public readonly items = $state<EventItem[]>([]);
	readonly #pubkey: string;
	readonly #followees: string[];
	#newest: number;
	#oldest: number;
	#subscription: Subscription | undefined;

	constructor(pubkey: string, followees: string[]) {
		this.#pubkey = pubkey;
		this.#followees = followees;
		this.#newest = now();
		this.#oldest = this.#newest;
	}

	subscribe(): void {
		console.log(
			'[user following timeline subscribe]',
			this.#pubkey,
			this.#followees.length,
			new Date(this.#newest * 1000)
		);
		const since = this.#newest;
		const req = createRxForwardReq();
		const observable$ = rxNostr.use(req).pipe(tie, uniq(), share());
		this.#subscription = new Subscription();
		this.#subscription.add(
			observable$
				.pipe(
					filterByKind(Metadata),
					latestEach(({ event }) => event.pubkey),
					tap(({ event }) => console.debug('[rx-nostr metadata event]', event))
				)
				.subscribe(({ event }) => storeRemoteMetadata(event))
		);
		this.#subscription.add(
			observable$
				.pipe(
					filterByKind(Metadata, { not: true }),
					tap(({ event }) => {
						referencesReqEmit(event);
						authorActionReqEmit(event);
					})
				)
				.subscribe(({ event }) => {
					console.debug('[user following timeline subscribe event]', event);
					const item = new EventItem(event);
					this.items.unshift(item);
				})
		);
		const followeesFilters = chunk(this.#followees, filterLimitItems).map((followees) => ({
			kinds: [Metadata, ...followeesFilterKinds],
			authors: followees,
			since
		}));
		const relatesFilter = {
			kinds: relatesFilterKinds,
			'#p': [this.#pubkey],
			since
		};
		req.emit([...followeesFilters, relatesFilter]);
	}

	unsubscribe(): void {
		console.log('[user following timeline unsubscribe]', this.#pubkey);
		this.#subscription?.unsubscribe();
	}

	load = async (): Promise<void> => {
		console.log(
			'[user following timeline load]',
			this.#pubkey,
			this.#followees.length,
			new Date(this.#oldest * 1000)
		);
		if (this.#followees.length === 0) {
			return;
		}

		let until = this.#oldest;
		let seconds = fetchMinutes(this.#followees.length) * 60;
		let count = 0;

		while (count < minTimelineLength && until > timelineLoadSince) {
			const since = until - seconds;
			console.debug(
				'[user following timeline period]',
				new Date(since * 1000),
				new Date(until * 1000)
			);

			const followeesFilters = TL.createChunkedFilters(this.#followees, since, until);
			const relatedFilter = {
				kinds: relatesFilterKinds,
				'#p': [this.#pubkey],
				until,
				since
			};
			const filters = [...followeesFilters, relatedFilter];

			const req = createRxBackwardReq();
			const promise = new Promise<void>((resolve) => {
				rxNostr
					.use(req)
					.pipe(
						tie,
						uniq(),
						filter(
							({ event }) => since <= event.created_at && event.created_at < until
						),
						tap(({ event }) => {
							referencesReqEmit(event);
							authorActionReqEmit(event);
						})
					)
					.subscribe({
						next: async ({ event }) => {
							console.debug('[user following timeline load event]', event);
							if (this.items.some((x) => x.event.id === event.id)) {
								console.warn('[user following timeline load duplicate]', event);
								return;
							}
							const item = new EventItem(event);
							const index = this.items.findIndex(
								(x) => x.event.created_at < item.event.created_at
							);
							if (index < 0) {
								this.items.push(item);
							} else {
								this.items.splice(index, 0, item);
							}
							count++;
						},
						complete: () => {
							console.debug('[user following timeline load complete]');
							resolve();
						},
						error: (error) => {
							console.warn('[user following timeline load error]', error);
							resolve();
						}
					});
			});
			req.emit(filters);
			req.over();
			await promise;

			until -= seconds;
			seconds *= 2;
			console.debug('[user following timeline loaded]', count, until, seconds / 3600);
		}

		this.#oldest = until;
	};
}
