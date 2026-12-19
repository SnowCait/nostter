import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { addMessages, locale } from 'svelte-i18n';
import en from '$lib/i18n/locales/en.json';
import ja from '$lib/i18n/locales/ja.json';
import { clearLoginStatus, setLoginStatus } from '$lib/stores/LoginStatus';
import LoginStatus from './LoginStatus.svelte';

beforeAll(() => {
	addMessages('en', en);
	addMessages('ja', ja);
});

beforeEach(() => {
	locale.set('en');
	clearLoginStatus();
});

function statusBody(): string {
	return render(LoginStatus).body;
}

describe('LoginStatus', () => {
	it('shows the login method for each method', () => {
		for (const [method, label] of [
			['NIP-07', 'Browser extension'],
			['NIP-46', 'Remote signer'],
			['nsec', 'Private key'],
			['npub', 'Public key']
		] as const) {
			setLoginStatus('fetching_profile', 'info', method);
			expect(statusBody()).toContain(`Fetching profile (${label})`);
		}
	});

	it('omits the method before it is determined', () => {
		setLoginStatus('checking');
		const body = statusBody();
		expect(body).toContain('Checking saved login information');
		expect(body).not.toContain('(');
	});

	it('keeps the method on error statuses', () => {
		setLoginStatus('invalid_key', 'error', 'nsec');
		expect(statusBody()).toContain('Invalid key format (Private key)');
	});

	it('uses Japanese labels and parentheses', () => {
		locale.set('ja');
		setLoginStatus('fetching_profile', 'info', 'NIP-07');
		const body = statusBody();
		expect(body).toContain('プロフィールを取得しています（拡張機能）');
		expect(body).not.toContain('NIP-07');
	});

	it('does not keep the previous method on a later status', () => {
		setLoginStatus('fetching_profile', 'info', 'npub');
		expect(statusBody()).toContain('Fetching profile (Public key)');
		setLoginStatus('checking');
		expect(statusBody()).not.toContain('(');
		setLoginStatus('fetching_profile', 'info', 'NIP-46');
		expect(statusBody()).toContain('Fetching profile (Remote signer)');
	});
});
