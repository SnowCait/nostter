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

## Runtime requirements

The package inherits the [runtime requirements of rx-nostr v4](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/rx-nostr/README.md#quickstart).

The caller must load any necessary polyfills before importing the package, as `DisposableStack` is required during module evaluation.

The package does not install global polyfills.

## Public API

The lifecycle methods and their options are implemented. The pairing and session types, options, and methods below describe the planned API.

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
    communicationSigner?: Signer;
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

Each instance represents one user identity. The caller can supply a separate `communicationSigner` for NIP-46 communication. When omitted, `signer` is used for both roles.

The communication signer supplies the public key for the request subscription and `bunker://` URL, and for checking the destination of a `connect` request. It decrypts request events and encrypts and signs response events.

The user signer handles `get_public_key`, `sign_event`, `nip04_encrypt`, `nip04_decrypt`, `nip44_encrypt`, and `nip44_decrypt`.

The caller generates, stores, and restores the communication key. Retaining existing client connections across restarts requires using the same communication key.

The signer contract is based on NIP-07. NIP-44 is required; NIP-04 is optional. Direct access to private keys is not required.

The server delegates signing, encryption, and decryption directly to the appropriate supplied signer. RxNostr handles transport and incoming signature verification. When response sending is implemented, the server will sign each response through the communication signer and pass the signed event to RxNostr’s `publish()` with a per-operation `NoopSigner`.

Authorization is granted per verified client public key and permits all supported methods. Requested permissions and client metadata do not affect authorization.

Separate authorization decisions from method execution without introducing speculative policy interfaces.

## Pairing

Support both NIP-46 connection flows:

- `createBunkerUrl()` issues an independent pairing invitation.
- `connect(url)` explicitly authorizes the client identified by a `nostrconnect://` URL and publishes the required connection response.

### Pairing secrets

Generate cryptographically secure secrets and retain outstanding secrets in memory.

- Multiple outstanding invitations are allowed without fixed limits or expiration.
- Each secret authorizes at most one new session.
- Secret validation, consumption, and session registration are atomic.
- `revokeBunkerUrl()` removes only the corresponding unused invitation and returns whether it existed.
- Consumed secrets are not retained or persisted.
- Already authorized clients can reconnect without consuming another secret.

## Sessions

Identify sessions by client public key.

Restore trusted, account-specific session data and notify the caller of session changes. Return detached session snapshots. The caller is responsible for persistence.

`revoke(pubkey)` returns whether a session was removed. Revocation affects only the specified client and requires a new pairing.

Support session termination through `logout`.

## Relays

Require a non-empty caller-supplied preferred relay list. Use it for a forward subscription to kind 24133 events whose `p` tag matches the communication signer’s public key. Enable RxNostr’s local filter matching for this subscription.

RxNostr owns connection and reconnection behavior. Relay connectivity and server lifecycle are independent, and loss of all connections does not terminate the server. Add an API for relay or client connection state when callers need it.

Signer-initiated connections use the preferred relays. Client-initiated connections initially use the supplied client relays.

Subscribe to the union of preferred relays and relays required by authorized sessions.

For `switch_relays`, advertise the preferred relays when a change is required. Subscribe to destination relays before responding through the existing relays.

The caller determines whether externally supplied relay URLs are acceptable.

## Lifecycle

The lifecycle is `created → starting → running → disposed`.

- Construction does not initiate communication or cryptographic operations.
- Concurrent calls to `start()` share initialization. Startup completes after obtaining the communication signer’s public key and starting the subscription, without waiting for a relay connection. Calls while running have no effect.
- Startup failure releases server-owned resources, transitions to `disposed`, and rejects `start()`. A disposed instance cannot restart.
- Disposal during startup prevents pending work from starting a subscription or transitioning to running. An already pending signer call may finish, at which point the pending `start()` rejects.
- Pairing and session operations require a running instance.
- `dispose()` is terminal and idempotent. It cancels server-owned operations and clears outstanding secrets without revoking persisted sessions.

Create an RxNostr instance with actual signature verification when one is not supplied. Externally supplied instances must also verify signatures.

Disposal releases the server’s subscription and any internally created RxNostr. Both supplied signers and any supplied RxNostr stay under caller ownership and are not disposed by the server. Subscription options apply only to the server’s operation.

## Request processing

Support all NIP-46 request methods, subject to the signer's available capabilities.

Verify incoming events and their destinations before deduplication, decryption, validation, authorization, and execution.

When request handling is added, use RxNostr’s `uniq()` to deduplicate by event ID throughout the instance’s lifetime.

Check authorization before invoking protected operations. Suppress pending results after disposal. Operations already delegated to the signer cannot necessarily be canceled.

## Errors

Return NIP-46 errors for identifiable requests when possible. Discard unverified or unidentifiable requests.

Individual request failures must not terminate the subscription. Fatal subscription failures terminate the server.

Public API failures are thrown or returned as promise rejections. After startup, a fatal subscription error or unexpected completion disposes the server and reports a sanitized error through the provisional `onError` callback. API errors, temporary relay connection failures, and normal disposal do not invoke `onError`.

Do not expose secrets, private keys, decrypted payloads, or sensitive exception details. Do not write directly to application logs.

## Details for implementation

The following details will be determined during implementation:

- Handling of connection response publication failures.
- Session change notification and handling notification failures.
- The effect of authorization revocation on in-flight requests.
- Session updates and release of old relays during relay switching, and how preferred relays are changed.
- Reporting failures from future request and response operations.

## References

- [NIP-46](https://github.com/nostr-protocol/nips/blob/master/46.md)
- [NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)
- [rx-nostr v4 migration guide](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/docs/ja/v4/migration-guide.md)
- [rx-nostr signer and verifier](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/docs/ja/v4/signer-verifier.md)
- [nostr-tools](https://github.com/nbd-wtf/nostr-tools)
