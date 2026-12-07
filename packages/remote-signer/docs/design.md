# Remote Signer Design

## Scope

`@nostter/remote-signer` is an application-independent NIP-46 server for Node.js and browsers, distributed as an ESM package with TypeScript declarations.

The package manages protocol communication, pairing, authorization, sessions, and relays.

The caller manages the signing backend, user accounts, persistence, application lifecycle, and user interfaces.

## Dependencies

- `rx-nostr` v4 for relay communication, subscriptions, publication, and deduplication. Pin prerelease versions.
- `@nostter/nostr-protocol` for pure parsing of NIP-46 client invitations and connect request metadata, event template validation, and the `ClientMetadata` type. The remote signer owns session creation, authorization, and secret management.
- `nostr-tools` for event types, signature verification (`verifyEvent()`), and bunker URL generation (`toBunkerURL()`).

Use the native rx-nostr API without introducing a transport abstraction or v3 compatibility layer.

The choice of rx-nostr v4 is based on its dynamic relay management (`RxRelays`), publication lifecycle management (`Publication.waitFor()` and `Publication.cancel()`), and asynchronous event verification interface.

## Runtime requirements

The package inherits the [runtime requirements of rx-nostr v4](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/rx-nostr/README.md#quickstart).

The caller must load any necessary polyfills before importing the package, as `DisposableStack` is required during module evaluation.

The package does not install global polyfills.

The package additionally requires `crypto.getRandomValues()`.

## Public API

The lifecycle, pairing, and session APIs below are implemented. See [Request processing](#request-processing) for the supported NIP-46 methods.

```ts
import type { ClientMetadata } from '@nostter/nostr-protocol';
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

export type { ClientMetadata } from '@nostter/nostr-protocol';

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
    onRequestReceived?: (eventId: string, clientPubkey: string, method?: string) => void;
    onResponseAccepted?: (eventId: string, clientPubkey: string, requestEventId?: string) => void;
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

The server delegates signing, encryption, and decryption directly to the appropriate supplied signer. RxNostr handles transport and incoming signature verification. The server signs each protocol response through the communication signer and passes the signed event to RxNostr’s `publish()` with a per-operation `NoopSigner`.

Authorization is granted per verified client public key and permits all supported methods. Requested permissions and client metadata do not affect authorization.

Separate authorization decisions from method execution without introducing speculative policy interfaces.

## Pairing

Support both NIP-46 connection flows:

- `createBunkerUrl()` issues an independent pairing invitation.
- `connect(url)` explicitly authorizes the client identified by a valid `nostrconnect://` URL, adds the requested relays to the subscription, and sends the URL secret as the response result.
- Incoming `connect` requests must specify the communication public key. Return `ack` after authorizing a new client or accepting a reconnect from an authorized client.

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

Restore trusted, account-specific session data. Session input and snapshots are detached, including relay arrays and metadata. Internal session state is authoritative.

Notify the caller synchronously through `onSessionsChange` after a change. The caller owns persistence and asynchronous persistence error handling. The server does not wait for persistence. A synchronous callback failure is reported through `onError` and does not roll back the change or interrupt processing.

`revoke(pubkey)` returns whether a session was removed. Revocation affects only the specified client and requires a new pairing.

Revocation applies to subsequent authorization checks. Work that already passed authorization may finish and send its response unless the server is disposed.

An authorized `logout` request takes no parameters and returns `ack` through the relays captured at authorization. After the response attempt finishes, revoke the session whether delivery succeeds or fails. Report delivery failures through `onError` while the server is running. The client must pair again for later requests. Other sessions and unused pairing secrets remain available.

A pending logout applies only to the same registered session on a running server. Relay switching replaces the session's relay list while preserving its identity, so it does not invalidate a pending logout.

## Relays

The caller supplies a non-empty preferred relay list when creating the instance. The list is fixed for the lifetime of the instance. Use it for a forward subscription to kind 24133 events whose `p` tag matches the communication signer’s public key. Enable RxNostr’s local filter matching for this subscription.

RxNostr owns connection and reconnection behavior. Relay connectivity and server lifecycle are independent, and loss of all connections does not terminate the server. Add an API for relay or client connection state when callers need it.

Signer-initiated connections use the preferred relays. Client-initiated connections initially use the supplied client relays.

Subscribe to the union of preferred relays and relays required by authorized sessions. Update this set through `RxRelays` while keeping one forward subscription and its deduplication state.

For an authorized `switch_relays` request with no parameters, compare the session and preferred relays with RxNostr's `RelaySet`. The comparison ignores equivalent URL spellings, order, and duplicates. If the sets match, return the string `"null"` and leave the session and its notification state unchanged.

When the sets differ, return the preferred relay list as a JSON string using its original URL strings. The server already subscribes to the preferred relays and sends the response through the session relays captured at authorization. After `waitFor('any')` succeeds, update the session to the original preferred relay list if the server is still running and both the session and its captured relay list are still current. Then update the subscription and notify the caller. Relays needed by other sessions remain subscribed. If delivery fails, keep the session and report the failure through `onError`.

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

Disposal releases the server’s subscription, dynamic relay set, outstanding publications, and any internally created RxNostr. Both supplied signers and any supplied RxNostr stay under caller ownership and are not disposed by the server. Subscription options apply only to the server’s operation.

## Request processing

Support `connect`, `ping`, `get_public_key`, `sign_event`, `nip04_encrypt`, `nip04_decrypt`, `nip44_encrypt`, `nip44_decrypt`, `switch_relays`, and `logout`. The NIP-04 methods require a user signer with NIP-04 support.

Require the exact parameter count for each non-pairing method. Validate encryption and decryption peer keys as 32-byte lowercase hexadecimal strings and delegate payload handling to the user signer. For `sign_event`, validate the JSON event template and pass only `kind`, `content`, `tags`, and `created_at` to the user signer. Return the signed event as a JSON string.

Verify incoming events and their destinations before deduplication, decryption, validation, authorization, and execution.

Use RxNostr’s `uniq()` to deduplicate by event ID throughout the subscription’s lifetime. Decrypt requests with the communication signer’s NIP-44 implementation.

Call `onRequestReceived` after successful decryption, parsing, and request ID validation, before authorization or dispatch. Pass the request event ID, client public key, and method when it is a string. Decryption failures continue to use `onError`.

Check authorization before invoking protected operations. Suppress pending results after disposal. Operations already delegated to the signer cannot necessarily be canceled.

## Response delivery

Encrypt and sign responses with the communication signer. Publish with an operation-specific `NoopSigner` and `weak: false` so the publication holds the connections it needs. Use `waitFor('any')` to determine success. Continue tracking a publication after the first acceptance until its remaining relay efforts finish, so disposal can cancel them.

- New `bunker://` connections receive responses on all relays in the newly registered session.
- `nostrconnect://` connection responses go to every relay specified in the URL.
- Responses to authorized clients use all session relays captured at authorization, even if the session is revoked before the response is sent.
- Errors for unauthorized clients go to the relay that delivered the request.

Disposal suppresses pending responses.

A failed pairing response leaves the session registered and any consumed secret spent. The server does not retry responses on its own.

Call `onResponseAccepted` after `waitFor('any')` succeeds, with the response event ID, client public key, and request event ID when there is a corresponding request. Client invitations sent with `connect(url)` have no request event ID. The notification confirms that a relay accepted the event and does not indicate client receipt.

Diagnostic callbacks receive no request parameters or response payloads. Report synchronous callback exceptions through `onError` using sanitized messages and continue protocol processing.

## Errors

Return NIP-46 errors for identifiable requests when possible. Discard unverified or unidentifiable requests.

Return a generic error when a user signer operation fails. Report request processing or delivery failures through `onError` when the server cannot handle or send the response.

Individual request failures must not terminate the subscription. Fatal subscription failures terminate the server.

Public API failures are thrown or returned as promise rejections. After startup, background failures are reported as sanitized errors through the provisional `onError` callback. A fatal subscription error or unexpected completion also disposes the server. API errors, temporary relay connection failures, and normal disposal do not invoke `onError`.

Do not expose secrets, private keys, decrypted payloads, or sensitive exception details. Do not write directly to application logs.

## References

- [NIP-46](https://github.com/nostr-protocol/nips/blob/master/46.md)
- [NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)
- [rx-nostr v4 migration guide](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/docs/ja/v4/migration-guide.md)
- [rx-nostr signer and verifier](https://github.com/penpenpng/rx-nostr/blob/00495db/packages/docs/ja/v4/signer-verifier.md)
- [nostr-tools](https://github.com/nbd-wtf/nostr-tools)
