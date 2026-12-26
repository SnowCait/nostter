import { get, writable } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import {
	initializeMediaUploaderPreference,
	mediaUploaderPreferenceValue,
	setMediaUploaderPreference,
	type AccountLocalPreferences
} from './AccountLocalPreferences';

describe('account-local media uploader preferences', () => {
	it('initializes from the existing NIP-78 uploader', () => {
		const store = writable<AccountLocalPreferences>({ via: true });
		initializeMediaUploaderPreference(store, 'https://nostr.build');
		expect(get(store).mediaUploader).toEqual({
			type: 'nip96',
			server: 'https://nostr.build'
		});
	});

	it('initializes Blossom only after initialization is requested without a legacy uploader', () => {
		const store = writable<AccountLocalPreferences>({ via: true });
		expect(get(store).mediaUploader).toBeUndefined();
		initializeMediaUploaderPreference(store, undefined);
		expect(get(store).mediaUploader).toEqual({
			type: 'blossom',
			server: 'https://blossom.band'
		});
	});

	it('does not overwrite an existing local uploader', () => {
		const store = writable<AccountLocalPreferences>({
			via: true,
			mediaUploader: { type: 'blossom', server: 'https://cdn.example.com' }
		});
		initializeMediaUploaderPreference(store, 'https://nostr.build');
		expect(get(store).mediaUploader).toEqual({
			type: 'blossom',
			server: 'https://cdn.example.com'
		});
	});

	it('preserves other account preferences when changing uploader', () => {
		const store = writable<AccountLocalPreferences>({
			futurePreference: true,
			via: true
		} as AccountLocalPreferences);
		setMediaUploaderPreference(store, {
			type: 'blossom',
			server: 'https://blossom.band'
		});
		expect(get(store)).toEqual({
			futurePreference: true,
			via: true,
			mediaUploader: { type: 'blossom', server: 'https://blossom.band' }
		});
	});

	it('keeps Blossom and an existing uploader distinct at the same hostname', () => {
		expect(
			mediaUploaderPreferenceValue({ type: 'blossom', server: 'https://blossom.band' })
		).toBe('blossom');
		expect(
			mediaUploaderPreferenceValue({ type: 'nip96', server: 'https://blossom.band' })
		).toBe('nip96:https://blossom.band');
	});
});
