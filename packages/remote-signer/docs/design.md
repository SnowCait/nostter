# Remote Signer Design

## Scope

`@nostter/remote-signer` is an application-independent NIP-46 server for Node.js and browsers, distributed as an ESM package with TypeScript declarations.

The package manages protocol communication, pairing, authorization, sessions, and relays.

The caller manages the signing backend, user accounts, persistence, application lifecycle, and user interfaces.

## Dependencies

- `rx-nostr` v4 for relay communication, subscriptions, publication, and deduplication. Pin prerelease versions.
- `nostr-tools` for event types, signature verification (`verifyEvent()`), and bunker URL generation (`toBunkerURL()`).

Use the native rx-nostr API without introducing a transport abstraction or v3 compatibility layer.

The choice of rx-nostr v4 is based on its dynamic relay management (`RxRelays`), publication lifecycle management (`Publication.waitFor()` and `Publication.cancel()`), and asynchronous event verification interface.

## Public API

```ts
import type { Event, EventTemplate } from 'nostr-tools/pure';
import type { RxNostr } from 'rx-nostr';

export interface Encryption {
    encrypt(pubkey: string, plaintext: string): Promise<string>;
    decrypt(pubkey: string, ciphertext: string): Promise<string>;
}

export interface Signer {
    getPublicKey(): Promise<string>;
    signEvent(event: EventTemplate): Promise<Event>;
    readonly nip04?: Encryption;
    readonly nip44: Encryption;
}

export interface ClientMetadata {
    name?: string;
    url?: string;
    image?: string;
}

export interface ClientSession {
    pubkey: string;
    relays: string[];
    metadata?: ClientMetadata;
}

export interface RemoteSignerOptions {
    signer: Signer;
    relays: readonly string[];
    rxNostr?: RxNostr;
    sessions?: readonly ClientSession[];
    onSessionsChange?: (sessions: ClientSession[]) => void;
    onError?: (error: Error) => void;
}

export declare class RemoteSigner {
    constructor(options: RemoteSignerOptions);

    start(): Promise<void>;
    dispose(): void;

    createBunkerUrl(): string;
    revokeBunkerUrl(url: string): boolean;
    connect(url: string): Promise<void>;

    getSessions(): ClientSession[];
    revoke(pubkey: string): boolean;
}
```

## Identity and authorization

Each instance represents one user identity, using the same key for protocol communication and user event signing.

The signer contract is based on NIP-07. NIP-44 is required; NIP-04 is optional. Direct access to private keys is not required.

Authorization is granted per verified client public key and permits all supported methods. Requested permissions and client metadata do not affect authorization.

Separate authorization decisions from method execution without introducing speculative policy interfaces.

## Pairing

Support both NIP-46 connection flows:

- `createBunkerUrl()` issues an independent pairing invitation.
- `connect(url)` explicitly authorizes the client identified by a `nostrconnect://` URL and publishes the required connection response.

`connect()` resolves when at least one destination relay accepts the response.

### Pairing secrets

Generate cryptographically secure secrets and retain outstanding secrets in memory.

- Multiple outstanding invitations are allowed without fixed limits or expiration.
- Each secret authorizes at most one new session.
- Secret validation, consumption, and session registration are atomic.
- `revokeBunkerUrl()` removes only the corresponding unused invitation and returns whether it existed.
- Consumed secrets are not retained or persisted.
- Already authorized clients can reconnect without consuming another secret.

Commit authorization before publishing the connection response. Publication failure does not restore consumed secrets or roll back authorization, because relay acknowledgement does not establish client receipt.

## Sessions

Identify sessions by client public key.

Restore trusted, account-specific session data through `sessions`. Return detached snapshots from `getSessions()` and notify the caller of committed changes through `onSessionsChange`.

The notification callback is synchronous. The caller is responsible for persistence, including asynchronous storage failures.

If the callback throws, terminate the server without rolling back the committed change. Persisted state must be reconciled before restarting.

`revoke(pubkey)` returns whether a session was removed. Revocation affects only the specified client and requires a new pairing.

For `logout`, reject further protected requests, attempt to publish the acknowledgement, and remove the session regardless of publication success.

## Relays

Require a non-empty caller-supplied preferred relay list.

Signer-initiated connections use the preferred relays. Client-initiated connections initially use the supplied client relays.

Subscribe to the union of preferred relays and relays required by authorized sessions.

For `switch_relays`, advertise the preferred relays when a change is required. Subscribe to destination relays before responding through the existing relays.

Retain previously used session relays until revocation, since the server cannot assume the client applied the new configuration.

Changing preferred relays requires a new instance with restored sessions.

The caller determines whether externally supplied relay URLs are acceptable.

## Lifecycle

The lifecycle is `created → starting → running → disposed`.

- Construction does not initiate communication or cryptographic operations.
- `start()` resolves after subscription initialization, not relay connection. Concurrent calls share initialization; repeated calls while running have no effect.
- Initialization failure disposes the instance.
- Pairing and session operations require a running instance.
- `dispose()` is terminal and idempotent. It cancels server-owned operations and clears outstanding secrets without revoking persisted sessions.

Create an RxNostr instance with actual signature verification when one is not supplied. Externally supplied instances must also verify signatures.

Dispose only internally owned resources. Do not dispose the supplied signer or RxNostr instance, or modify process-wide configuration.

## Request processing

Support all NIP-46 request methods, subject to the signer's available capabilities.

Verify incoming events and their destinations before deduplication, decryption, validation, authorization, and execution.

Deduplicate by event ID throughout the instance's lifetime.

Check authorization before invoking protected operations. Suppress pending results after revocation, reauthorization, or disposal. Operations already delegated to the signer cannot necessarily be canceled.

## Errors

Synchronous API failures throw; asynchronous failures reject their promises.

Return NIP-46 errors for identifiable requests when possible. Discard unverified or unidentifiable requests.

Individual request failures must not terminate the subscription. Fatal subscription failures terminate the server.

Report background failures through `onError`. Do not expose secrets, private keys, decrypted payloads, or sensitive exception details. Do not write directly to application logs.

## References

- [NIP-46](https://github.com/nostr-protocol/nips/blob/master/46.md)
- [NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)
- [rx-nostr v4 migration guide](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/docs/ja/v4/migration-guide.md)
- [rx-nostr signer and verifier](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/docs/ja/v4/signer-verifier.md)
- [nostr-tools](https://github.com/nbd-wtf/nostr-tools)
