import { nip57, type Event, nip19 } from 'nostr-tools';
import type { Content } from 'nostr-typedef';
import { decode, type DecodedInvoice } from 'light-bolt11-decoder';
import type { pubkey } from './Types';
import { filterTags } from './EventHelper';
import { extractThreadReferenceTags } from './nostr/protocol/nip10';

export interface Item {
	readonly event: Event;
}

export class EventItem implements Item {
	constructor(public readonly event: Event) {}

	public get replyToPubkeys(): pubkey[] {
		return [...new Set(filterTags('p', this.event.tags))];
	}

	public get id(): string {
		return this.event.id;
	}

	public get replyToId(): string | undefined {
		const { root, reply } = extractThreadReferenceTags(this.event);
		return reply?.at(1) ?? (this.event.kind === 1 ? root?.at(1) : undefined);
	}
}

export class ZapEventItem extends EventItem {
	private _requestEvent: Event | null | undefined;
	private _amount: number | null | undefined;

	public get requestEvent(): Event | undefined {
		if (this._requestEvent !== undefined) {
			return this._requestEvent ?? undefined;
		}

		const description = this.event.tags.find(
			([tagName, value]) => tagName === 'description' && value !== undefined
		)?.[1];
		console.debug('[zap request]', this.event.id, description);
		if (description === undefined) {
			this._requestEvent = null;
			return undefined;
		}
		try {
			this._requestEvent = JSON.parse(description) as Event;
			return this._requestEvent;
		} catch (error) {
			console.warn('[invalid description tag]', error, description);
			this._requestEvent = null;
			return undefined;
		}
	}

	public get invoice(): DecodedInvoice | undefined {
		const bolt11 = this.event.tags.find(([tagName]) => tagName === 'bolt11')?.at(1);
		console.debug('[zap bolt11]', bolt11);

		if (bolt11 === undefined) {
			return undefined;
		}

		try {
			return decode(bolt11);
		} catch (error) {
			console.warn('[zap invalid bolt11]', bolt11, error);
			return undefined;
		}
	}

	public get comment(): string | undefined {
		return this.requestEvent?.content;
	}

	public get amount(): number | undefined {
		if (this._amount !== undefined || this.invoice === undefined) {
			return this._amount ?? undefined;
		}

		try {
			const section = this.invoice.sections.find((section) => section.name === 'amount') as {
				name: 'amount';
				letters: string;
				value: string;
			};
			if (section !== undefined) {
				this._amount = Math.floor(Number(section.value) / 1000);
				return this._amount;
			}
		} catch (error) {
			console.warn('[zap invalid invoice]', this.invoice, error);
			this._amount = null;
			return undefined;
		}
	}
}

export class Metadata implements Item {
	public readonly content: Content.Metadata | undefined;
	private _zapUrl: URL | null | undefined;
	private static readonly placeholderCache = new Map<pubkey, Metadata>();
	constructor(public readonly event: Event) {
		let content: unknown;
		try {
			content = JSON.parse(event.content);
		} catch (error) {
			console.warn('[invalid metadata item]', error, event);
			return;
		}
		if (content === null || typeof content !== 'object' || Array.isArray(content)) {
			console.warn('[invalid metadata item]', event);
			return;
		}
		this.content = content as Content.Metadata;
	}

	// For pubkeys whose kind 0 is missing; names fall back to npub
	public static placeholder(pubkey: pubkey): Metadata {
		let metadata = Metadata.placeholderCache.get(pubkey);
		if (metadata === undefined) {
			metadata = new Metadata({
				id: pubkey,
				pubkey,
				kind: 0,
				tags: [],
				content: '{}',
				created_at: 0,
				sig: ''
			});
			Metadata.placeholderCache.set(pubkey, metadata);
		}
		return metadata;
	}

	public get id(): string {
		return this.event.id;
	}

	get name(): string {
		if (this.content?.name) {
			return this.content.name;
		} else if (this.content?.display_name) {
			return this.content.display_name;
		} else if (this.normalizedNip05) {
			return this.normalizedNip05;
		} else {
			return alternativeName(this.event.pubkey);
		}
	}

	get displayName(): string {
		return this.getDisplayName();
	}

	getDisplayName(fallback?: string): string {
		if (typeof this.content?.display_name === 'string' && this.content.display_name) {
			return this.content.display_name;
		} else if (typeof this.content?.name === 'string' && this.content.name) {
			return this.content.name;
		} else if (this.normalizedNip05) {
			return this.normalizedNip05;
		} else {
			return fallback ?? alternativeName(this.event.pubkey);
		}
	}

	get picture(): string | undefined {
		return this.content?.picture
			? this.getRedirectedUrlIfNostrBuild(this.content.picture)
			: undefined;
	}

	get normalizedNip05(): string {
		if (this.content?.nip05 === undefined || typeof this.content.nip05 !== 'string') {
			return '';
		}

		return this.content.nip05.replace(/^_@/, '');
	}

	get about(): string {
		return this.content?.about ?? '';
	}

	get canZap(): boolean {
		return !(!this.content?.lud16 && !this.content?.lud06);
	}

	public async zapUrl(): Promise<URL | null> {
		if (this._zapUrl !== undefined) {
			return this._zapUrl;
		}

		const url = await nip57.getZapEndpoint(this.event);
		if (url !== null) {
			try {
				this._zapUrl = new URL(url);
			} catch (error) {
				console.warn('[invalid zap url]', url, error);
				this._zapUrl = null;
			}
		} else {
			this._zapUrl = null;
		}
		return this._zapUrl;
	}

	public startsWith(searchString: string, position?: number | undefined): boolean {
		const lowerCaseSearchString = searchString.toLowerCase();
		return (
			this.name.toLocaleLowerCase().startsWith(lowerCaseSearchString, position) ||
			this.displayName.toLocaleLowerCase().startsWith(lowerCaseSearchString, position) ||
			this.normalizedNip05.toLocaleLowerCase().startsWith(lowerCaseSearchString, position)
		);
	}

	public includes(searchString: string, position?: number | undefined): boolean {
		const lowerCaseSearchString = searchString.toLowerCase();
		return (
			this.name.toLocaleLowerCase().includes(lowerCaseSearchString, position) ||
			this.displayName.toLocaleLowerCase().includes(lowerCaseSearchString, position) ||
			this.normalizedNip05.toLocaleLowerCase().includes(lowerCaseSearchString, position) ||
			nip19.npubEncode(this.event.pubkey).includes(searchString)
		);
	}

	// Workaround for iOS Safari
	private getRedirectedUrlIfNostrBuild(url: string): string {
		if (url.startsWith('https://nostr.build/i/')) {
			return url.startsWith('https://nostr.build/i/p/')
				? url.replace('https://nostr.build/i/p/', 'https://pfp.nostr.build/')
				: url.replace('https://nostr.build/i/', 'https://image.nostr.build/');
		} else if (url.startsWith('https://cdn.nostr.build/i/')) {
			return url.startsWith('https://cdn.nostr.build/i/p/')
				? url.replace('https://cdn.nostr.build/i/p/', 'https://pfp.nostr.build/')
				: url.replace('https://cdn.nostr.build/i/', 'https://image.nostr.build/');
		} else {
			return url;
		}
	}
}

export function robohash(pubkey: string, size = 120): string {
	return `https://robohash.org/${nip19.npubEncode(pubkey)}?set=set4&size=${size}x${size}`;
}

export function alternativeName(pubkey: string): string {
	return nip19.npubEncode(pubkey).slice(0, 'npub1'.length + 7);
}
