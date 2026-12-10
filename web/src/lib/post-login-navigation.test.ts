import { afterEach, describe, expect, it } from 'vitest';
import { auth } from './auth.svelte';
import { resolveLandingPath } from './post-login-navigation';

const self = 'f'.repeat(64);
const other = 'a'.repeat(64);

afterEach(() => auth.reset());

describe('resolveLandingPath', () => {
	it('preserves the login and logo destinations when only the current user is followed', () => {
		auth.establish({ pubkey: self, followingPubkeys: [self], loginMethod: 'npub' });
		expect(resolveLandingPath()).toBe('/home');
		expect(resolveLandingPath(true)).toBe('/public');
	});

	it('uses Home for both destinations when another user is followed', () => {
		auth.establish({ pubkey: self, followingPubkeys: [self, other], loginMethod: 'npub' });
		expect(resolveLandingPath()).toBe('/home');
		expect(resolveLandingPath(true)).toBe('/home');
	});
});
