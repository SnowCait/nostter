import type { ClientSession } from '@nostter/remote-signer';
import Dexie, { type EntityTable } from 'dexie';
import { appName } from '$lib/app';

export interface RemoteSignerSettings {
	pubkey: string;
	secretKey: string;
	sessions: ClientSession[];
	labels?: Record<string, string>;
}

// An account has a record only while its server is enabled.
export const remoteSignerDb = new Dexie('remote-signer') as Dexie & {
	accounts: EntityTable<RemoteSignerSettings, 'pubkey'>;
};
remoteSignerDb.version(1).stores({ accounts: 'pubkey' });

export function clearRemoteSignerSettings(): Promise<void> {
	return remoteSignerDb.accounts.clear();
}

// TODO: Remove this cleanup once legacy remote signer settings no longer need to be supported.
export function removeLegacyRemoteSignerSettings(): void {
	try {
		for (const key of Object.keys(localStorage)) {
			if (key.startsWith(`${appName}:remote-signer:`)) {
				localStorage.removeItem(key);
			}
		}
	} catch {
		// Restricted localStorage must not prevent enabling the server.
	}
}
