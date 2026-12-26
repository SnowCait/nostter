import { get } from 'svelte/store';
import { applyCustomEmojiListSnapshot } from '$lib/author/CustomEmojis';
import { lastReadAt } from '$lib/author/Notifications';
import { preferencesStore } from '$lib/Preferences';
import { authorChannelsEventStore, storeMetadata } from '$lib/cache/Events';
import { bookmarkEvent, legacyBookmarkEvent } from '$lib/author/Bookmark.svelte';
import { profileBadgesEvent } from '$lib/author/ProfileBadges';
import {
	getAccountLocalPreferences,
	initializeMediaUploaderPreference
} from '$lib/preferences/AccountLocalPreferences';
import { updateBlossomServerList } from '$lib/author/BlossomServerList.svelte';
import type { PreparedAccountState } from './prepare-account-state';
import { followingHashtags } from '$lib/Interest';

export function applyAccountState(pubkey: string, state: PreparedAccountState): void {
	if (state.metadataEvent !== undefined) {
		storeMetadata(state.metadataEvent);
	}

	followingHashtags.set(state.followingHashtags);

	applyCustomEmojiListSnapshot(state.customEmojiListEvent);

	bookmarkEvent.set(state.bookmarkEvent);
	legacyBookmarkEvent.set(state.legacyBookmarkEvent);
	profileBadgesEvent.set(state.profileBadgesEvent);

	if (state.legacyReactionEmojiEvent !== undefined) {
		console.log('[preferences from regacy event]', state.legacyReactionEmojiEvent);
	}
	preferencesStore.set(state.preferences);
	initializeMediaUploaderPreference(
		getAccountLocalPreferences(pubkey),
		state.legacyMediaUploader
	);
	updateBlossomServerList(pubkey, state.blossomServerListEvent);

	lastReadAt.set(state.lastReadAt);
	console.debug('[last read at]', new Date(get(lastReadAt) * 1000));
}

export function applyAccountChannels(state: PreparedAccountState): void {
	authorChannelsEventStore.set(state.channelsEvent);
}
