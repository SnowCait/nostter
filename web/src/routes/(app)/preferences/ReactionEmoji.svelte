<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { toEmoji, type PickerEmoji } from '$lib/Emoji';
	import { preferencesStore, savePreferences } from '$lib/Preferences';
	import IconHeart from '@tabler/icons-svelte-runes/icons/heart';
	import EmojiPicker from '$lib/components/EmojiPicker.svelte';
	import CustomEmoji from '$lib/components/content/CustomEmoji.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		signEvent: Signer['signEvent'];
	}

	let { signEvent }: Props = $props();

	async function save(pickerEmoji: PickerEmoji) {
		const emoji = toEmoji(pickerEmoji);
		console.log('[reaction emoji save]', emoji, $preferencesStore.reactionEmoji);

		if (
			emoji.content === $preferencesStore.reactionEmoji.content &&
			emoji.url === $preferencesStore.reactionEmoji.url
		) {
			console.log('[reaction emoji not changed]');
			return;
		}

		$preferencesStore.reactionEmoji = emoji;
		savePreferences(signEvent);
	}
</script>

<span>{$_('preferences.emoji.like')}:</span>
<EmojiPicker onPick={save}>
	{#if $preferencesStore.reactionEmoji.content === '+'}
		<IconHeart size={26} color="var(--pink)" />
	{:else if $preferencesStore.reactionEmoji.url !== undefined}
		<CustomEmoji
			url={$preferencesStore.reactionEmoji.url}
			text={$preferencesStore.reactionEmoji.content.replaceAll(':', '')}
		/>
	{:else}
		<span class="emoji">{$preferencesStore.reactionEmoji.content}</span>
	{/if}
</EmojiPicker>

<style>
	.emoji {
		font-size: 20px;
	}
</style>
