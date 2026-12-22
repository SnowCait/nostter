import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NEVER, throwError } from 'rxjs';
import type { Event } from 'nostr-tools';

const { signer, storeMetadata, cacheAccountEvent, send } = vi.hoisted(() => ({
	signer: { signEvent: vi.fn() },
	storeMetadata: vi.fn(),
	cacheAccountEvent: vi.fn(),
	send: vi.fn()
}));

vi.mock('$lib/auth.svelte', () => ({ auth: { signer } }));
vi.mock('$lib/cache/Events', () => ({ storeMetadata, cacheAccountEvent }));
vi.mock('$lib/timelines/MainTimeline', () => ({ rxNostr: { send } }));

import { profileState, saveProfile } from './profile.svelte';

const pubkey = 'a'.repeat(64);
const tags = [['client', 'example']];
const metadata = { name: 'Updated', custom: { value: true } };
const signed = {
	id: 'b'.repeat(64),
	pubkey,
	kind: 0,
	content: JSON.stringify(metadata),
	tags,
	created_at: 123,
	sig: 'c'.repeat(128)
} satisfies Event;

beforeEach(() => {
	vi.clearAllMocks();
	profileState.profile = { name: 'Original' };
	profileState.event = { ...signed, tags };
	signer.signEvent.mockResolvedValue(signed);
	cacheAccountEvent.mockResolvedValue(true);
	send.mockReturnValue(NEVER);
});

describe('saveProfile', () => {
	it('updates memory and waits for the cache before sending without a relay response', async () => {
		const cache = Promise.withResolvers<boolean>();
		cacheAccountEvent.mockReturnValue(cache.promise);
		const saving = saveProfile(metadata, pubkey);
		await vi.waitFor(() => expect(cacheAccountEvent).toHaveBeenCalledWith(signed));

		expect(storeMetadata).toHaveBeenCalledWith(signed);
		expect(profileState.profile).toEqual(metadata);
		expect(profileState.event).toBe(signed);
		expect(send).not.toHaveBeenCalled();
		expect(signer.signEvent).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 0, content: JSON.stringify(metadata), tags })
		);

		cache.resolve(true);
		await expect(saving).resolves.toBeUndefined();
		expect(send).toHaveBeenCalledWith(signed);
	});

	it('sends after a cache failure and handles an asynchronous send error', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			cacheAccountEvent.mockRejectedValue(new Error('Cache unavailable'));
			send.mockReturnValue(throwError(() => new Error('Relay unavailable')));
			await expect(saveProfile(metadata, pubkey)).resolves.toBeUndefined();
			expect(send).toHaveBeenCalledWith(signed);
			expect(profileState.profile).toEqual(metadata);
			expect(error).toHaveBeenCalledTimes(2);
		} finally {
			error.mockRestore();
		}
	});

	it('keeps the local update if starting the send throws', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			send.mockImplementationOnce(() => {
				throw new Error('Send failed');
			});
			await expect(saveProfile(metadata, pubkey)).resolves.toBeUndefined();
			expect(profileState.profile).toEqual(metadata);
			expect(error).toHaveBeenCalledOnce();
		} finally {
			error.mockRestore();
		}
	});

	it('does not update or send when signing fails or the signed pubkey differs', async () => {
		signer.signEvent.mockRejectedValueOnce(new Error('Signing failed'));
		await expect(saveProfile(metadata, pubkey)).rejects.toThrow('Signing failed');
		signer.signEvent.mockResolvedValueOnce({ ...signed, pubkey: 'd'.repeat(64) });
		await expect(saveProfile(metadata, pubkey)).rejects.toThrow('pubkey does not match');
		expect(storeMetadata).not.toHaveBeenCalled();
		expect(cacheAccountEvent).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
		expect(profileState.profile).toEqual({ name: 'Original' });
	});
});
