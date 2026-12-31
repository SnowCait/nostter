<script lang="ts">
	import { browser } from '$app/environment';
	import { Content } from '$lib/Content';
	import ReferenceNip27 from './content/ReferenceNip27.svelte';
	import Reference from './content/Reference.svelte';
	import Hashtag from './content/Hashtag.svelte';
	import Url from './content/Url.svelte';
	import Text from './content/Text.svelte';
	import EmojiDialog from './content/EmojiDialog.svelte';
	import Ogp from './content/Ogp.svelte';
	import { enablePreview } from '$lib/stores/Preference';
	import { SoundCloud } from '$lib/SoundCloud';
	import { Spotify } from '$lib/Spotify';
	import { Twitter } from '$lib/Twitter';
	import { nicovideoRegexp } from '$lib/Constants';
	import { mediaExtensionRegexp } from '$lib/media/MediaType';
	import { isYouTubeUrl } from '$lib/embeds/youtube';
	import { isSimplexSmpUrl } from '$lib/url';
	import type * as Nostr from 'nostr-typedef';
	import type { LocalMediaPreview } from '$lib/media/LocalAttachment';
	import LocalMedia from './content/LocalMedia.svelte';
	import ExternalLink from './ExternalLink.svelte';

	interface Props {
		content: string;
		tags: string[][];
		event?: Nostr.Event;
		isReaction?: boolean;
		localMedia?: LocalMediaPreview[];
	}

	let { content, tags, event, isReaction = false, localMedia = [] }: Props = $props();

	let tokens = $derived(Content.parse(content, tags));
	let urls = $derived(
		tokens
			.filter((token) => token.type === 'url' && URL.canParse(token.text))
			.map((token) => new URL(token.text))
			.filter((url) => url.protocol === 'https:')
	);
</script>

<p class="content">
	{#each tokens as token}
		{#if token.type === 'reference' && token.text.startsWith('nostr:')}
			<ReferenceNip27 text={token.text} />
		{:else if token.type === 'reference' && token.tagIndex !== undefined && tags.at(token.tagIndex) !== undefined}
			<Reference text={token.text} tag={tags[token.tagIndex]} />
		{:else if token.type === 'hashtag'}
			<Hashtag text={token.text} />
		{:else if token.type === 'emoji'}
			<EmojiDialog
				text={token.text}
				url={token.url}
				address={token.address}
				{event}
				{isReaction}
			/>
		{:else if token.type === 'url'}
			<Url text={token.text} {urls} />
		{:else if token.type === 'relay'}
			<a href="/relays/{encodeURIComponent(token.text)}">
				{token.text}
			</a>
		{:else if token.type === 'nip'}
			{@const link = new URL(
				`https://github.com/nostr-protocol/nips/blob/master/${token.text.substring('NIP-'.length)}.md`
			)}
			<ExternalLink {link}>{token.text}</ExternalLink>
		{:else if token.type === 'text' && event}
			<!-- Capturing the separator puts emojis at odd indices. -->
			{#each token.text.split(/(\p{RGI_Emoji})/v) as text, index}
				{#if index % 2 === 1}
					<EmojiDialog {text} {event} {isReaction} />
				{:else if text}
					<Text {text} />
				{/if}
			{/each}
		{:else}
			<Text text={token.text} />
		{/if}
	{/each}
	{#if $enablePreview && browser}
		{#each urls as url}
			{#if isSimplexSmpUrl(url)}
				<!-- SimpleX SMP -->
			{:else if Twitter.isTweetUrl(url)}
				<!-- Twitter -->
			{:else if Spotify.isSpotifyUrl(url)}
				<!-- Spotify -->
			{:else if SoundCloud.isSoundCloudUrl(url)}
				<!-- SoundCloud -->
			{:else if isYouTubeUrl(url)}
				<!-- YouTube -->
			{:else if url.hostname.endsWith('nicovideo.jp') && nicovideoRegexp.test(url.href)}
				<!-- Niconico -->
			{:else if url.hostname === 'amzn.to' || url.hostname === 'amzn.asia' || /^(.+\.)*amazon\.co\.jp$/s.test(url.hostname)}
				<!-- Amazon -->
			{:else if mediaExtensionRegexp.test(url.pathname)}
				<!-- Media -->
			{:else}
				<Ogp {url} />
			{/if}
		{/each}
	{/if}
	{#if $enablePreview}
		{#each localMedia as media}
			<span class="local-media"><LocalMedia {media} /></span>
		{/each}
	{/if}
</p>

<style>
	.content {
		margin: 0;
		white-space: pre-line;
		word-break: break-word;
	}

	.local-media {
		display: block;
	}
</style>
