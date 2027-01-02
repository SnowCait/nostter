<script lang="ts">
	import { isPublicRelayUrl } from '@nostter/nostr-kit';
	import data from '@emoji-mart/data';
	import { onDestroy, tick, untrack } from 'svelte';
	import { _ } from 'svelte-i18n';
	import { kinds as Kind, nip19 } from 'nostr-tools';
	import IconChartBar from '@tabler/icons-svelte-runes/icons/chart-bar';
	import { publishPoll, type PendingPoll } from '$lib/features/post/application/publish-poll';
	import { createNotificationRecipients } from '$lib/features/post/application/notification-recipients.svelte';
	import { applyNotificationRecipients } from '$lib/features/post/domain/notification-recipients';
	import NotificationRecipients from '$lib/features/post/presentation/NotificationRecipients.svelte';
	import PollFields from '$lib/features/post/presentation/PollFields.svelte';
	import { getValidPollDraft, type PollDraft } from '$lib/features/post/domain/poll-draft';
	import { pollTags } from '$lib/nostr/protocol/nip88';
	import { getPublicWriteRelaysWithoutKnownRestrictions } from '$lib/nostr/relay/public-write-relays';
	import { complementPosition } from '$lib/styles/Complement';
	import { adjustHeight } from '$lib/styles/Textarea';
	import { rxNostr } from '$lib/timelines/MainTimeline';
	import {
		compose,
		contentWarningTags,
		emojiTags as createEmojiTags,
		hashtags,
		replyTags
	} from '$lib/TextEventComposer';
	import { Content } from '$lib/Content';
	import { filterTags } from '$lib/EventHelper';
	import { getReadRelays, parseRelayList } from '$lib/nostr/protocol/nip65';
	import { metadataStore } from '$lib/cache/Events';
	import { EventItem, Metadata } from '$lib/Items';
	import type * as Nostr from 'nostr-typedef';
	import { RelayList } from '$lib/RelayList';
	import { getOpenNoteDialog } from '$lib/NoteDialogContext';
	import { auth } from '$lib/auth.svelte';
	import { customEmojiTags, findCustomEmojiSetAddress } from '$lib/author/CustomEmojis';
	import { fetchFolloweesMetadata } from '$lib/author/Follow';
	import EventComponent from '../items/EventComponent.svelte';
	import Note from '../items/Note.svelte';
	import OnelineProfile from '../profile/OnelineProfile.svelte';
	import MediaPicker from '../MediaPicker.svelte';
	import ContentComponent from '../Content.svelte';
	import CustomEmoji from '../content/CustomEmoji.svelte';
	import ContentWarning from './ContentWarning.svelte';
	import EmojiPicker from '$lib/components/EmojiPicker.svelte';
	import type { PickerEmoji } from '$lib/Emoji';
	import ProfileIcon from '../profile/ProfileIcon.svelte';
	import Loading from '$lib/components/Loading.svelte';
	import Via from '../Via.svelte';
	import { createViaTag } from '$lib/author/Via';
	import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';
	import { Collapsible } from 'melt/builders';
	import ContinuePosting from './ContinuePosting.svelte';
	import ExternalLink from '../ExternalLink.svelte';
	import { emojiEditorUrl } from '$lib/Constants';
	import {
		appendUrls,
		filesFromDataTransferItems,
		type LocalAttachment
	} from '$lib/media/LocalAttachment';
	import { LocalAttachments } from '$lib/media/LocalAttachments.svelte';
	import MediaAttachments from '../MediaAttachments.svelte';

	export function clear(closed = false): void {
		if (composerLocked) {
			return;
		}
		clearComposer(closed);
	}

	export async function focus(): Promise<void> {
		await tick();
		textarea?.setSelectionRange(0, 0);
		textarea?.focus();
	}

	export function hasDraft(): boolean {
		return localAttachments.hasAttachments || pollDraft !== undefined;
	}

	function clearComposer(closed = false): void {
		clearAttachments();
		notifications.reset();
		mention = undefined;
		emojiTags = [];
		contentWarningReason = undefined;
		pollDraft = undefined;
		pendingPoll = undefined;
		pollError = undefined;

		if (!continuePosting) {
			content = '';
			collapsible.open = false;
		} else {
			const hashtags = Content.findHashtags(content);
			content = ' ' + hashtags.map((hashtag) => `#${hashtag}`).join(' ');
			textarea?.focus();
			tick().then(() => textarea?.setSelectionRange(0, 0));

			if (closed) {
				continuePosting = false;
			}
		}
	}

	interface Props {
		onSent?: () => void;
		afterPost?: () => Promise<void>;
		content?: string;
		replyTo?: EventItem;
		quotes?: Nostr.Event[];
		busy?: boolean;
	}

	let {
		onSent,
		afterPost = async () => {},
		content = $bindable(''),
		replyTo,
		quotes = [],
		// eslint-disable-next-line no-useless-assignment -- $bindable() makes this prop bindable; its initial value is intentionally overwritten.
		busy = $bindable(false)
	}: Props = $props();

	let previewEmojiTags = $state<string[][]>([]);
	let posting = $state(false);
	let emojiTags: string[][] = $state([]);
	let continuePosting = $state(false);
	let contentWarningReason: string | undefined = $state();
	let pollDraft = $state<PollDraft>();
	let pendingPoll = $state<PendingPoll>();
	let pollError = $state<string>();
	let canCreatePoll = $derived(replyTo === undefined && quotes.length === 0);
	let validPoll = $derived(
		pollDraft !== undefined &&
			content.trim() !== '' &&
			getValidPollDraft(pollDraft, Math.floor(Date.now() / 1000)) !== undefined
	);

	function togglePoll(): void {
		pollError = undefined;
		pollDraft =
			pollDraft === undefined
				? {
						options: ['', ''],
						type: 'singlechoice',
						days: 1,
						hours: 0,
						minutes: 0
					}
				: undefined;
	}

	const preferences = $derived(
		auth.pubkey === undefined ? undefined : getAccountLocalPreferences(auth.pubkey)
	);

	let textarea = $state<HTMLTextAreaElement>();

	const collapsible = new Collapsible();

	//#region Mention complement

	let mention = $state<string>();
	let mentionPrevious = $state<string>();
	let mentionComplementList: Metadata[] = $state([]);
	let mentionComplementIndex = $state(0);

	$effect(() => {
		if (mention !== undefined) {
			const displayMax = 10;
			const metadataList = [...$metadataStore].map(([, metadata]) => metadata);
			const list = metadataList
				.filter((metadata) => metadata.startsWith(mention ?? ''))
				.slice(0, displayMax);
			if (list.length < displayMax) {
				list.push(
					...metadataList
						.filter((metadata) => metadata.includes(mention ?? ''))
						.filter(
							(metadata) =>
								!list.some((m) => m.event.pubkey === metadata.event.pubkey)
						)
						.slice(0, displayMax - list.length)
				);
			}
			if (list.length < displayMax) {
				fetchFolloweesMetadata();
			}
			mentionComplementList = list;
			console.debug('[complement mention list]', mention, list);
		}
	});

	$effect(() => {
		if (mention === undefined) {
			mentionComplementList = [];
		}
	});

	$effect(() => {
		if (mention !== mentionPrevious) {
			untrack(() => {
				mentionPrevious = mention;
				mentionComplementIndex = 0;
			});
		}
	});

	//#endregion

	//#region Custom Emoji

	type Emoji = { shortcode: string; url?: string; native?: string };
	type SearchEmoji = { skins: { shortcodes: string; native: string }[] };
	let shortcode = $state<string>();
	let shortcodePrevious = $state<string>();
	let shortcodeComplementList: Emoji[] = $state([]);
	let shortcodeComplementIndex = $state(0);
	let emojiMartInit: Promise<void> | undefined;

	async function initEmojiMart(): Promise<void> {
		const { init } = await import('emoji-kitchen-mart');
		emojiMartInit ??= init({ data }, { caller: 'NoteComposer' });
		return emojiMartInit;
	}

	$effect(() => {
		if (shortcode !== undefined) {
			const query = shortcode;
			const customEmojiList = $customEmojiTags.map(([, shortcode, url]) => ({
				shortcode,
				url
			}));
			const list = customEmojiList.filter(({ shortcode: s }) =>
				s.toLowerCase().startsWith((shortcode ?? '').toLowerCase())
			);
			list.push(
				...customEmojiList.filter(({ shortcode: s }) =>
					s.toLowerCase().includes((shortcode ?? '').toLowerCase())
				)
			);
			shortcodeComplementList = list;
			initEmojiMart()
				.then(async () => {
					const { SearchIndex } = await import('emoji-kitchen-mart');
					return SearchIndex.search(query, { maxResults: 20, caller: 'NoteComposer' });
				})
				.then((emojis) => {
					if (shortcode !== query || !Array.isArray(emojis)) {
						return;
					}

					shortcodeComplementList = [
						...list,
						...emojis.map((emoji: SearchEmoji) => ({
							shortcode: emoji.skins[0].shortcodes,
							native: emoji.skins[0].native
						}))
					];
				});
			console.debug('[complement shortcode list]', shortcode, list);
		}
	});

	$effect(() => {
		if (shortcode === undefined) {
			shortcodeComplementList = [];
		}
	});

	$effect(() => {
		if (shortcode !== shortcodePrevious) {
			untrack(() => {
				shortcodePrevious = shortcode;
				shortcodeComplementIndex = 0;
			});
		}
	});

	async function replaceShortcodeComplement(emoji: Emoji): Promise<void> {
		if (shortcode === undefined || textarea === undefined) {
			return;
		}

		console.debug('[complement shortcode replace]', emoji);

		if (emoji.url !== undefined && !emojiTags.some(([, s]) => s === emoji.shortcode)) {
			const emojiTag = ['emoji', emoji.shortcode, emoji.url];
			const address = findCustomEmojiSetAddress(`:${emoji.shortcode}:`, emoji.url);
			if (address !== undefined) {
				emojiTag.push(address);
			}
			emojiTags.push(emojiTag);
		}

		const { selectionStart } = textarea;
		const index = content.substring(0, selectionStart).lastIndexOf(':');
		const before = content.substring(0, index);
		const after = content.substring(index + ':'.length + shortcode.length);
		content = before + (emoji.native ?? `:${emoji.shortcode}:`) + after;
		const cursor = content.length - after.length;
		await tick();
		textarea.setSelectionRange(cursor, cursor);
		textarea.focus();
		shortcode = undefined;
	}

	//#endregion

	//#region Media

	let onDrag = $state(false);
	const localAttachments = new LocalAttachments();

	let composerLocked = $derived(posting || localAttachments.uploading);
	let localMedia = $derived(
		localAttachments.attachments.map(({ previewUrl: url, kind }) => ({ url, kind }))
	);

	$effect(() => {
		busy = composerLocked;
	});

	onDestroy(() => localAttachments.dispose());

	//#endregion

	let containsNsec = $derived(/nsec1\w{6,}/.test(content));

	let baseTags = $derived(replyTags(content, replyTo?.event));
	const notifications = createNotificationRecipients(
		() => baseTags,
		() => replyTo?.event.pubkey,
		() => quotes,
		() => $preferences?.notifyQuoteAuthors ?? false
	);
	let tags = $derived([
		...applyNotificationRecipients(baseTags, notifications.recipients),
		...hashtags(content),
		...previewEmojiTags,
		...contentWarningTags(contentWarningReason)
	]);

	$effect(() => {
		let active = true;
		createEmojiTags(content, emojiTags).then((result) => {
			if (active) {
				previewEmojiTags = result;
			}
		});
		return () => {
			active = false;
		};
	});

	const openNoteDialog = getOpenNoteDialog();

	function preventDragDefault(event: DragEvent): void {
		event.preventDefault();
	}

	function clearDragState(event: DragEvent): void {
		event.preventDefault();
		onDrag = false;
	}

	function openDialogOnDragOver(event: DragEvent): void {
		event.preventDefault();
		void openNoteDialog();
	}

	async function onKeydown(e: KeyboardEvent) {
		if (composerLocked) {
			return;
		}
		console.debug(`[composer keydown]`, e.type, e.key, e.ctrlKey, e.metaKey);

		// Submit
		if (mention === undefined && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			await postNote();
		}

		// Complement
		if (
			!(mention !== undefined && mentionComplementList.length > 0) &&
			!(shortcode !== undefined && shortcodeComplementList.length > 0)
		) {
			return;
		}

		switch (e.key) {
			case 'ArrowUp': {
				e.preventDefault();
				if (mention !== undefined && mentionComplementIndex > 0) {
					mentionComplementIndex--;
				}
				if (shortcode !== undefined && shortcodeComplementIndex > 0) {
					shortcodeComplementIndex--;
				}
				break;
			}
			case 'ArrowDown': {
				e.preventDefault();
				if (
					mention !== undefined &&
					mentionComplementIndex < mentionComplementList.length - 1
				) {
					mentionComplementIndex++;
				}
				if (
					shortcode !== undefined &&
					shortcodeComplementIndex < shortcodeComplementList.length - 1
				) {
					shortcodeComplementIndex++;
				}
				break;
			}
			case 'Tab':
			case 'Enter': {
				e.preventDefault();
				if (mention !== undefined) {
					replaceMentionComplement(mentionComplementList[mentionComplementIndex]);
				}
				if (shortcode !== undefined) {
					replaceShortcodeComplement(shortcodeComplementList[shortcodeComplementIndex]);
				}
				break;
			}
		}
	}

	async function onInput(inputEvent: Event) {
		if (textarea === undefined) {
			return;
		}

		const { selectionStart, selectionEnd } = textarea;
		console.debug('[complement input]', inputEvent, content, selectionStart, selectionEnd);
		if (!(inputEvent instanceof InputEvent)) {
			console.warn('[complement input type]', typeof inputEvent);
			return;
		}

		adjustHeight(textarea);

		// Mention complement
		const mentionMatches = textarea.value.matchAll(/(?<=@)\S+/g);
		mention = [...mentionMatches].find(
			({ index, 0: mention }) =>
				index <= selectionStart && selectionStart <= index + mention.length
		)?.[0];

		// Mention complement
		const shortcodeMatches = textarea.value.matchAll(/(?<=:)[^\s:]+/g);
		shortcode = [...shortcodeMatches].find(
			({ index, 0: mention }) =>
				index <= selectionStart && selectionStart <= index + mention.length
		)?.[0];
	}

	async function replaceMentionComplement(metadata: Metadata): Promise<void> {
		if (mention === undefined || textarea === undefined) {
			return;
		}

		console.debug('[complement mention replace]', metadata);
		const { selectionStart } = textarea;
		const index = content.substring(0, selectionStart).lastIndexOf('@');
		const before = content.substring(0, index);
		const after = content.substring(index + '@'.length + mention.length);
		content =
			before +
			(before === '' || before.endsWith(' ') ? '' : ' ') +
			'nostr:' +
			nip19.npubEncode(metadata.event.pubkey) +
			(after.startsWith(' ') ? '' : ' ') +
			after;
		const cursor = content.length - after.length + (after.startsWith(' ') ? 1 : 0);
		console.debug('[complement]', after, content.length, cursor);
		await tick();
		textarea.setSelectionRange(cursor, cursor);
		textarea.focus();
		mention = undefined;
	}

	async function selectMentionComplement(event: MouseEvent, metadata: Metadata): Promise<void> {
		event.stopPropagation();
		await replaceMentionComplement(metadata);
	}

	async function onEmojiPick(emoji: PickerEmoji): Promise<void> {
		if (composerLocked || pendingPoll !== undefined || textarea === undefined) {
			return;
		}

		console.debug('[emoji pick]', emoji);
		const shortcode = emoji.id.replaceAll('+', '_');
		const { selectionStart, selectionEnd } = textarea;
		const before = content.substring(0, selectionStart);
		const after = content.substring(selectionEnd);
		content = before + (emoji.native ?? `:${shortcode}:`) + after;
		if (
			emoji.native === undefined &&
			emoji.src !== undefined &&
			!emojiTags.some(([, s]) => s === shortcode)
		) {
			const emojiTag = ['emoji', shortcode, emoji.src];
			const address = findCustomEmojiSetAddress(`:${shortcode}:`, emoji.src);
			if (address !== undefined) {
				emojiTag.push(address);
			}
			emojiTags.push(emojiTag);
		}
		await tick();
		const cursor = content.length - after.length;
		textarea.setSelectionRange(cursor, cursor);
	}

	async function selectShortcodeComplement(event: MouseEvent, emoji: Emoji): Promise<void> {
		event.stopPropagation();
		await replaceShortcodeComplement(emoji);
	}

	function returnToPollDraft(): void {
		if (pendingPoll === undefined) {
			return;
		}
		const message =
			pendingPoll.relay === undefined
				? 'poll.create.edit_unconfirmed'
				: 'poll.create.edit_published';
		if (!confirm($_(message))) {
			return;
		}
		pendingPoll = undefined;
		pollError = undefined;
	}

	async function sendPollAndQuote(): Promise<void> {
		if (pendingPoll === undefined) {
			return;
		}
		const signer = auth.signer;
		try {
			const result = await publishPoll(pendingPoll, signer);
			if (result !== undefined) {
				pollError =
					result === 'poll' ? 'poll.create.publish_failed' : 'poll.create.quote_failed';
				return;
			}
		} finally {
			posting = false;
		}
		clearComposer();
		onSent?.();
		if (!continuePosting) {
			await afterPost();
		}
	}

	async function postNote() {
		if (posting) {
			return;
		}
		if (pendingPoll !== undefined) {
			posting = true;
			pollError = undefined;
			await sendPollAndQuote();
			return;
		}
		const poll =
			pollDraft === undefined
				? undefined
				: getValidPollDraft(pollDraft, Math.floor(Date.now() / 1000));
		if (
			pollDraft !== undefined &&
			(!canCreatePoll || content.trim() === '' || poll === undefined)
		) {
			pollError = 'poll.create.invalid';
			return;
		}
		const responseRelays =
			poll === undefined ? [] : getPublicWriteRelaysWithoutKnownRestrictions();
		if (poll !== undefined && responseRelays.length === 0) {
			pollError = 'poll.create.no_response_relays';
			return;
		}
		if (
			content === '' &&
			!localAttachments.hasAttachments &&
			!confirm($_('editor.post.empty'))
		) {
			return;
		}
		if (containsNsec && !confirm($_('editor.post.nsec'))) {
			return;
		}
		const replyTarget = replyTo;
		const replyEvent = $state.snapshot(replyTarget?.event);
		posting = true;
		const contentTarget = content;
		const recipients = notifications.recipients;
		const uploadedUrls = await localAttachments.upload();
		if (uploadedUrls === undefined) {
			posting = false;
			return;
		}
		const finalContent = appendUrls(contentTarget, uploadedUrls);

		const signer = auth.signer;
		const event =
			signer === undefined
				? null
				: await compose(
						(template) => signer.signEvent(template),
						poll !== undefined
							? Kind.Poll
							: replyEvent?.kind === Kind.ChannelMessage
								? Kind.ChannelMessage
								: Kind.ShortTextNote,
						Content.replaceNip19(finalContent),
						[
							...applyNotificationRecipients(
								replyTags(finalContent, replyEvent),
								recipients
							),
							...hashtags(finalContent),
							...(await createEmojiTags(finalContent, $state.snapshot(emojiTags))),
							...contentWarningTags(contentWarningReason),
							...(poll === undefined
								? []
								: pollTags(poll.options, responseRelays, poll.type, poll.endsAt))
						]
					);

		if (event === null) {
			posting = false;
			return;
		}
		if (poll !== undefined) {
			mention = undefined;
			shortcode = undefined;
			pendingPoll = { event };
			await sendPollAndQuote();
			return;
		}
		console.log('[rx-nostr send to]', rxNostr.getAllRelayStatus());
		const sendToRelays = Object.entries(rxNostr.getDefaultRelays())
			.filter(([, { write }]) => write)
			.map(([url]) => url);
		const sentRelays = new Map<string, boolean>();
		rxNostr.send(event).subscribe({
			next: async (packet) => {
				console.log('[rx-nostr send next]', packet);
				sentRelays.set(packet.from, packet.ok);
				if (packet.ok && posting) {
					posting = false;
					clearComposer();
					onSent?.();
					if (!continuePosting) {
						await afterPost();
					}
				}
			},
			complete: () => {
				console.log('[rx-nostr send complete]');
			},
			error: (error) => {
				console.error(
					'[rx-nostr send error]',
					error,
					sendToRelays.filter((url) => !sentRelays.has(url))
				);
				posting = false;
			}
		});

		if (replyEvent === undefined) {
			return;
		}

		RelayList.fetchEvents(
			filterTags('p', replyEvent.tags).filter((p) => p !== auth.pubkey)
		).then((relayListEventsMap) => {
			if (relayListEventsMap.size === 0) {
				return;
			}

			const readRelays = [...relayListEventsMap]
				.flatMap(([, relayListEvent]) => getReadRelays(parseRelayList(relayListEvent.tags)))
				.filter((url) => isPublicRelayUrl(url) && !sendToRelays.includes(url));
			console.log('[rx-nostr send addition]', readRelays, relayListEventsMap);
			if (readRelays.length === 0) {
				return;
			}
			rxNostr.send(event, { relays: [...new Set(readRelays)] }).subscribe((packet) => {
				console.log('[rx-nostr send additional next]', packet);
			});
		});
	}

	async function paste(event: ClipboardEvent) {
		console.log('[paste]', event.type, event.clipboardData);

		if (composerLocked || pendingPoll !== undefined || event.clipboardData === null) {
			return;
		}

		const files = filesFromDataTransferItems(event.clipboardData.items);
		addAttachments(files);
	}

	function dragover(event: DragEvent): void {
		event.preventDefault();
		console.log('[dragover]');
		onDrag = true;
	}

	async function drop(event: DragEvent) {
		console.log('[drop]', event.type, event.dataTransfer);
		event.preventDefault();

		if (composerLocked || event.dataTransfer === null) {
			return;
		}

		const files = filesFromDataTransferItems(event.dataTransfer.items);
		addAttachments(files);
	}

	function mediaPicked(files: FileList): void {
		console.log('[media picked]', files);
		addAttachments(files);
	}

	export function addAttachments(files: FileList | File[]): void {
		if (composerLocked || pendingPoll !== undefined) {
			return;
		}
		localAttachments.add(files);
	}

	function removeAttachment(attachment: LocalAttachment): void {
		if (composerLocked) {
			return;
		}
		localAttachments.remove(attachment);
	}

	function clearAttachments(): void {
		localAttachments.clear();
	}

	async function retryAttachment(attachment: LocalAttachment): Promise<void> {
		if (composerLocked) {
			return;
		}
		await localAttachments.retry(attachment);
	}

	async function addAttachmentUrls(): Promise<void> {
		if (composerLocked) {
			return;
		}
		const uploadedUrls = await localAttachments.upload();
		if (uploadedUrls === undefined) {
			return;
		}
		content = appendUrls(content, uploadedUrls);
		clearAttachments();
	}
</script>

<svelte:body
	ondragstart={preventDragDefault}
	ondragend={clearDragState}
	ondragover={openDialogOnDragOver}
	ondrop={clearDragState}
	ondragleave={clearDragState}
/>

<article class="note-composer" inert={composerLocked} aria-busy={composerLocked}>
	{#if replyTo}
		<article class="reply-to">
			<Note item={replyTo} readonly={true} full={true} />
		</article>
	{/if}
	<div class="content">
		<div>
			{#if auth.pubkey !== undefined}
				<ProfileIcon pubkey={auth.pubkey} width="40px" height="40px" />
			{/if}
		</div>
		<div class="input">
			<textarea
				placeholder={$_(
					pollDraft === undefined ? 'editor.content.placeholder' : 'poll.create.question'
				)}
				class:dropzone={onDrag}
				class:poll-question={pollDraft !== undefined}
				bind:value={content}
				bind:this={textarea}
				readonly={composerLocked || pendingPoll !== undefined}
				onkeydown={onKeydown}
				oninput={onInput}
				onpaste={paste}
				ondragover={dragover}
				ondrop={drop}></textarea>
			{#if containsNsec}
				<div class="warning">{$_('editor.warning.nsec')}</div>
			{/if}

			{#if mentionComplementList.length > 0 && textarea !== undefined}
				<ul class="complement card" use:complementPosition={textarea}>
					{#each mentionComplementList as metadata, i}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
						<li
							class="mention-complement"
							class:selected={i === mentionComplementIndex}
							onclick={async (event) =>
								await selectMentionComplement(event, mentionComplementList[i])}
						>
							<span class="mention-profile">
								<OnelineProfile pubkey={metadata.event.pubkey} />
							</span>
							{#if metadata.normalizedNip05 && metadata.normalizedNip05 !== metadata.displayName}
								<span class="mention-nip05">{metadata.normalizedNip05}</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			{#if shortcodeComplementList.length > 0 && textarea !== undefined}
				<ul class="complement card" use:complementPosition={textarea}>
					{#each shortcodeComplementList as emoji, i}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
						<li
							class:selected={i === shortcodeComplementIndex}
							onclick={async (event) =>
								await selectShortcodeComplement(event, shortcodeComplementList[i])}
						>
							{#if emoji.url !== undefined}
								<CustomEmoji text={emoji.shortcode} url={emoji.url} />
								<span>:{emoji.shortcode}:</span>
							{:else}
								<span class="emoji">{emoji.native}</span>
								<span>{emoji.shortcode}</span>
							{/if}
						</li>
					{/each}
					<li class="add-custom-emojis">
						<ExternalLink link={new URL(emojiEditorUrl)}>
							{$_('preferences.emoji.custom')}
						</ExternalLink>
					</li>
				</ul>
			{/if}
		</div>
	</div>

	{#if pollDraft !== undefined}
		<PollFields
			bind:draft={pollDraft}
			disabled={pendingPoll !== undefined || composerLocked}
			onRemove={togglePoll}
		/>
	{/if}
	{#if pollError !== undefined}
		<div class="poll-error">
			<div class="warning" role="alert">{$_(pollError)}</div>
			{#if pendingPoll !== undefined}
				<button type="button" class="button-outlined" onclick={returnToPollDraft}>
					{$_('poll.create.edit')}
				</button>
			{/if}
		</div>
	{/if}

	<MediaAttachments
		attachments={localAttachments.attachments}
		disabled={composerLocked || pendingPoll !== undefined}
		onRetry={retryAttachment}
		onRemove={removeAttachment}
		onAddUrls={addAttachmentUrls}
	/>

	<div class="notification-options">
		<NotificationRecipients
			selection={notifications}
			disabled={pendingPoll !== undefined || composerLocked}
		/>
	</div>
	<div class="actions">
		<div class="options" inert={pendingPoll !== undefined}>
			<MediaPicker
				multiple={true}
				disabled={composerLocked || pendingPoll !== undefined}
				onPick={mediaPicked}
			/>
			<EmojiPicker
				containsDefaultEmoji={false}
				autoClose={false}
				inComposer={true}
				onPick={onEmojiPick}
			/>
			<button
				type="button"
				class="clear composer-option poll-toggle"
				aria-label={$_('poll.create.title')}
				title={$_('poll.create.title')}
				aria-pressed={pollDraft !== undefined}
				disabled={!canCreatePoll}
				onclick={togglePoll}
			>
				<IconChartBar size="20" />
			</button>
			<button class="clear composer-option advanced" {...collapsible.trigger}>
				{$_('editor.options.advanced')}
			</button>
		</div>
		<div>
			<button
				title="{$_('editor.post.button')} (Ctrl + Enter)"
				class="active"
				onclick={postNote}
				disabled={auth.signer === undefined ||
					(pendingPoll === undefined &&
						(pollDraft === undefined
							? content === '' && !localAttachments.hasAttachments
							: !validPoll)) ||
					posting ||
					localAttachments.uploading}
			>
				{$_('editor.post.button')}
			</button>
		</div>
	</div>
	{#if collapsible.open}
		<div class="advanced-options" {...collapsible.content} inert={pendingPoll !== undefined}>
			<ContinuePosting bind:continuePosting />
			<ContentWarning bind:reason={contentWarningReason} />
		</div>
	{/if}
	{#if quotes.length > 0}
		{#each quotes as quote}
			<EventComponent item={new EventItem(quote)} readonly={true} />
		{/each}
	{/if}
	{#if localAttachments.uploading}
		<div class="uploading">
			<Loading />
		</div>
	{/if}
	{#if content !== '' || localAttachments.hasAttachments}
		<section class="preview card">
			<ContentComponent content={Content.replaceNip19(content)} {tags} {localMedia} />
			{#if $preferences?.via}
				<div>
					<Via tags={[createViaTag()]} />
				</div>
			{/if}
		</section>
	{/if}
</article>

<style>
	.reply-to {
		max-height: 10rem;
		overflow-y: auto;
	}

	.content {
		display: flex;
		flex-direction: row;
		gap: 0.5rem;
		margin: 0.5rem 1rem;
	}

	.input {
		width: 100%;
	}

	textarea {
		width: 100%;
		padding: 0.25rem 0.5rem;
		--input-font-size: calc(1rem * var(--content-font-scale));
		line-height: 1;
		/* 5 to 20 lines plus vertical padding */
		min-height: calc(5em + 0.5rem);
		max-height: calc(20em + 0.5rem);
		resize: none;
	}

	textarea.poll-question {
		min-height: calc(2em + 0.5rem);
	}

	div.warning {
		font-size: 0.75rem;
		color: var(--red);
		margin: 0.25rem auto;
	}

	.poll-error {
		margin: 0.5rem 1rem;
	}

	.dropzone {
		background-image:
			linear-gradient(to right, #000, #000 3px, transparent 3px, transparent 8px),
			linear-gradient(to bottom, #000, #000 3px, transparent 3px, transparent 8px),
			linear-gradient(to left, #000, #000 3px, transparent 3px, transparent 8px),
			linear-gradient(to top, #000, #000 3px, transparent 3px, transparent 8px);
		background-size:
			8px 2px,
			2px 8px,
			8px 2px,
			2px 8px;
		background-position:
			left top,
			right top,
			right bottom,
			left bottom;
		background-repeat: repeat-x, repeat-y, repeat-x, repeat-y;
	}

	button {
		user-select: none;
	}

	button:not(.composer-option) {
		padding: 0.4rem 1rem;
	}

	button:disabled {
		color: lightgray;
	}

	.notification-options {
		margin: 0 1rem;
	}

	.actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.5rem;
		border-top: var(--default-border);
	}

	ul {
		list-style: none;
		padding: 0;
		color: var(--foreground);
	}

	.preview {
		font-size: calc(1rem * var(--content-font-scale));
		--applied-content-font-scale: var(--content-font-scale);
		margin: 1rem;
		max-height: 30rem;
		overflow-y: auto;
	}

	.options {
		display: flex;
		height: 30px;
		align-items: center;
	}

	.poll-toggle[aria-pressed='true'] {
		background-color: var(--accent-surface-low);
	}

	.options .advanced {
		color: var(--accent);
		background-color: inherit;
		height: 36px;
		width: inherit;
		padding: 0 8px;
	}

	.advanced-options {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding: 1rem;
	}

	.uploading {
		text-align: center;
		padding-bottom: 0.7em;
	}

	ul.complement {
		list-style: none;
		margin: 0.5rem 1rem;
		padding: 0.5rem 0;
		position: fixed;
	}

	ul.complement li {
		padding: 0.3rem;
	}

	ul.complement li.selected {
		border: solid 1px var(--accent-surface);
		background-color: var(--accent-foreground);
	}

	ul.complement li.mention-complement {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		min-width: 0;
	}

	.mention-profile,
	.mention-nip05 {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mention-profile {
		flex: 1;
		min-width: 0;
	}

	.mention-nip05 {
		color: var(--accent-gray);
		font-size: 0.8rem;
		max-width: 50%;
	}

	ul.complement li.add-custom-emojis {
		text-align: center;
	}

	:global(.options > *) {
		height: inherit;
	}
</style>
