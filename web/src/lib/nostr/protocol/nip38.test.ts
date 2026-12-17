import { describe, expect, it } from 'vitest';
import { findUserStatusLink } from './nip38';

describe('findUserStatusLink', () => {
	it('returns the URL of the r tag', () => {
		expect(
			findUserStatusLink([
				['d', 'music'],
				['r', 'https://example.com/track']
			])?.href
		).toBe('https://example.com/track');
	});

	it('returns undefined without an r tag', () => {
		expect(findUserStatusLink([['d', 'general']])).toBeUndefined();
	});

	it('skips an r tag that is not a valid URL', () => {
		expect(findUserStatusLink([['r', 'not a url']])).toBeUndefined();
		expect(
			findUserStatusLink([
				['r', 'not a url'],
				['r', 'https://example.com/']
			])?.href
		).toBe('https://example.com/');
	});

	it('skips an r tag without a value', () => {
		expect(findUserStatusLink([['r']])).toBeUndefined();
	});
});
