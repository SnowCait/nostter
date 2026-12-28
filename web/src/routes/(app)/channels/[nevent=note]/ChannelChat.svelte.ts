import { isPublicRelayUrl } from '@nostter/nostr-kit';
import type { Event } from 'nostr-tools';
import {
	ChannelCreation,
	ChannelMessage,
	ChannelMetadata as ChannelMetadataKind
} from 'nostr-tools/kinds';
import {
	createRxForwardReq,
	createRxBackwardReq,
	createRxOneshotReq,
	now,
	uniq,
	type RxNostrUseOptions
} from 'rx-nostr';
import { tap, type Subscription } from 'rxjs';
import { minTimelineLength } from '$lib/Constants';
import { unique } from '$lib/array';
import { parseChannelMetadata, type ChannelMetadata } from '$lib/nostr/protocol/nip28';
import { fetchEvents } from '$lib/nostr/relay/event-operations';
import { referencesReqEmit, rxNostr, tie } from '$lib/timelines/MainTimeline';

const recentWindow = 5 * 60;
const recentWindowCount = 3;

function contentRelays(event: Event | undefined): string[] {
	if (event === undefined) {
		return [];
	}
	try {
		const content = JSON.parse(event.content);
		return Array.isArray(content.relays)
			? content.relays.filter((relay: unknown): relay is string => typeof relay === 'string')
			: [];
	} catch {
		return [];
	}
}

export class ChannelChat {
	metadata = $state<ChannelMetadata>();
	creatorPubkey = $state<string>();
	messages = $state.raw<Event[]>([]);
	loading = $state(false);
	reachedStart = $state(false);

	shift = $state(false);

	liveSeq = $state(0);

	readonly #channelId: string;
	readonly #useOptions: RxNostrUseOptions;
	readonly #seen = new Set<string>();
	readonly #latestKind41ByAuthor = new Map<string, Event>();

	#historyUntil: number | undefined;
	#kind40: Event | undefined;
	#liveSubscription: Subscription | undefined;
	#metadataSubscription: Subscription | undefined;

	constructor(channelId: string, relays: string[], kind40?: Event, kind41?: Event) {
		this.#channelId = channelId;
		this.#kind40 = kind40;
		if (kind41 !== undefined) {
			this.#latestKind41ByAuthor.set(kind41.pubkey, kind41);
		}
		this.#useOptions = {
			on: {
				defaultReadRelays: true,
				relays: unique(
					[...relays, ...contentRelays(kind40), ...contentRelays(kind41)].filter(
						isPublicRelayUrl
					)
				)
			}
		};
		this.#resolveMetadata();
	}

	get channelId(): string {
		return this.#channelId;
	}

	async start(): Promise<void> {
		this.#fetchMetadata();
		this.#subscribeLive();
		await this.loadOlder();
	}

	async loadOlder(): Promise<void> {
		if (this.loading || this.reachedStart) {
			return;
		}
		this.loading = true;

		const filter = { kinds: [ChannelMessage], '#e': [this.#channelId] };
		const boundary = this.#historyUntil;
		const until = boundary ?? now();
		this.#subscribeRecentWindow(until);
		// A timestamp alone cannot identify the last event of a page. Retrieve the
		// entire boundary second separately so duplicates cannot consume the older limit.
		const filters =
			boundary === undefined
				? [{ ...filter, until, limit: minTimelineLength }]
				: [
						{ ...filter, since: boundary, until: boundary },
						{ ...filter, until: boundary - 1, limit: minTimelineLength }
					];

		try {
			const events = await fetchEvents(filters, this.#useOptions.on);
			const page = (
				boundary === undefined
					? events
					: events.filter(
							(event) => event.created_at < boundary || !this.#seen.has(event.id)
						)
			).slice(0, minTimelineLength);
			const oldest = page.at(-1);
			if (oldest === undefined) {
				this.reachedStart = true;
				return;
			}
			this.#historyUntil = oldest.created_at;
			this.#mergeHistory(page.reverse());
		} finally {
			this.loading = false;
		}
	}

	dispose(): void {
		this.#liveSubscription?.unsubscribe();
		this.#metadataSubscription?.unsubscribe();
	}

	#fetchMetadata(): void {
		const req = createRxOneshotReq({
			filters: [
				...(this.#kind40 === undefined
					? [{ kinds: [ChannelCreation], ids: [this.#channelId] }]
					: []),
				{ kinds: [ChannelMetadataKind], '#e': [this.#channelId] }
			]
		});
		this.#metadataSubscription = rxNostr
			.use(req, this.#useOptions)
			.pipe(tie, uniq())
			.subscribe(({ event }) => {
				if (event.kind === ChannelCreation) {
					this.#kind40 = event;
					referencesReqEmit(event);
				} else {
					const latest = this.#latestKind41ByAuthor.get(event.pubkey);
					if (latest === undefined || latest.created_at < event.created_at) {
						this.#latestKind41ByAuthor.set(event.pubkey, event);
					}
				}
				this.#resolveMetadata();
			});
	}

	#subscribeLive(): void {
		const req = createRxForwardReq();
		this.#liveSubscription = rxNostr
			.use(req, this.#useOptions)
			.pipe(
				tie,
				uniq(),
				tap(({ event }) => referencesReqEmit(event))
			)
			.subscribe(({ event }) => this.#appendLive(event));
		req.emit({ kinds: [ChannelMessage], '#e': [this.#channelId], since: now() });
	}

	#subscribeRecentWindow(until: number): void {
		const req = createRxBackwardReq();
		rxNostr
			.use(req, this.#useOptions)
			.pipe(
				tie,
				uniq(),
				tap(({ event }) => referencesReqEmit(event))
			)
			.subscribe(({ event }) => this.#insertOlder(event));
		const filters = Array.from({ length: recentWindowCount }, (_, i) => ({
			kinds: [ChannelMessage],
			'#e': [this.#channelId],
			since: until - recentWindow * (i + 1),
			until: until - recentWindow * i
		}));
		req.emit(filters);
		req.over();
	}

	#appendLive(event: Event): void {
		if (this.#seen.has(event.id)) {
			return;
		}
		this.#seen.add(event.id);
		this.shift = false;
		this.messages = [...this.messages, event];
		this.liveSeq++;
	}

	#insertOlder(event: Event): void {
		if (this.#seen.has(event.id)) {
			return;
		}
		this.#seen.add(event.id);
		const index = this.messages.findIndex((e) => e.created_at > event.created_at);
		this.shift = true;
		this.messages =
			index < 0 ? [...this.messages, event] : this.messages.toSpliced(index, 0, event);
	}

	#mergeHistory(events: Event[]): void {
		const fresh = events.filter((event) => !this.#seen.has(event.id));
		if (fresh.length === 0) {
			return;
		}
		for (const event of fresh) {
			this.#seen.add(event.id);
			referencesReqEmit(event);
		}
		const merged = [...fresh, ...this.messages].sort((a, b) => a.created_at - b.created_at);
		this.shift = merged[fresh.length] === this.messages[0];
		this.messages = merged;
	}

	#resolveMetadata(): void {
		if (this.#kind40 === undefined) {
			return;
		}
		this.creatorPubkey = this.#kind40.pubkey;
		const source = this.#latestKind41ByAuthor.get(this.#kind40.pubkey) ?? this.#kind40;
		this.metadata = parseChannelMetadata(source);
	}
}
