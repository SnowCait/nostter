# @nostter/nostr-protocol

NIP-based protocol logic for Nostr.

This ESM package supports Node.js and browsers and includes TypeScript declarations.

For application-independent utilities, see [@nostter/nostr-kit](https://github.com/SnowCait/nostter/blob/main/packages/nostr-kit/README.md).

## Installation

```sh
npm install @nostter/nostr-protocol
```

## Public API

### Event templates

`validateEventTemplate(event: unknown): event is EventTemplate` checks the structure of an unsigned event using the `EventTemplate` type from `nostr-tools/pure`. It requires numeric `kind` and `created_at` fields, a string `content` field, and a `tags` array of string arrays. It ignores additional fields.

```ts
import { validateEventTemplate } from '@nostter/nostr-protocol';

if (validateEventTemplate(input)) {
	const { kind, content, tags, created_at } = input;
	await signer.signEvent({ kind, content, tags, created_at });
}
```

### Event replacement

```ts
import { shouldReplaceCurrentEvent } from '@nostter/nostr-protocol';
import type { Event } from 'nostr-tools';

declare const candidate: Event;
declare const current: Event | undefined;

if (shouldReplaceCurrentEvent(candidate, current)) {
	// Store candidate as the current event for this replacement key.
}
```

`shouldReplaceCurrentEvent(candidate: Event, current: Event | undefined): boolean` applies the replacement ordering from [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md#kinds), using `nostr-tools`' `compareEvents`.
It returns `true` if there is no current event or the candidate is newer. If timestamps match, the lexicographically smaller ID wins. Comparing an event with itself returns `false`.

The function works for both replaceable and addressable events. Callers must compare events sharing the same replacement key:

- Replaceable events: `pubkey` + `kind`.
- Addressable events: `pubkey` + `kind` + `d` tag value.

Grouping events by key is the caller's responsibility. The function does not validate keys, kinds, tags, signatures, or events.

### NIP-46 connection invitations and client metadata

```ts
import {
	parseNip46ClientMetadata,
	parseNostrConnectURI,
	type ClientMetadata,
	type NostrConnectParams
} from '@nostter/nostr-protocol';

const invitation: NostrConnectParams | undefined = parseNostrConnectURI(connectionUri);
const metadata: ClientMetadata | undefined = parseNip46ClientMetadata(connectParams[3]);
```

[NIP-46](https://github.com/nostr-protocol/nips/blob/master/46.md) defines `nostrconnect:` invitations with a client public key, one or more relays, and a secret. `parseNostrConnectURI(uri: string)` returns a `NostrConnectParams` object from `nostr-tools/nip46`, or `undefined` when validation fails. It checks for a 64-character lowercase hexadecimal public key and a non-empty secret.

The parser accepts an empty invitation path or a single slash, and rejects credentials, ports, and non-empty fragments on the invitation URL. Relay URLs must use `ws:` or `wss:` and cannot contain credentials or non-empty fragments. The parser preserves relay order, duplicates, and the original relay strings. It reads optional `name`, `url`, and `image` values, splits optional `perms` on commas, and ignores unknown parameters.

`parseNip46ClientMetadata(json: string)` reads the fourth argument of a NIP-46 `connect` request. It returns a `ClientMetadata` object from `nostr-tools/nip46` with the string-valued `name`, `url`, and `image` fields, or `undefined` for invalid JSON or when no recognized string field is present.

Both parsers leave authorization, permission interpretation, and URL checks for metadata to callers. Parsing does not connect to relays or enforce reachability or network policy.

### NIP-47 pay_invoice responses

```ts
import { parsePayInvoiceResponse } from '@nostter/nostr-protocol';

const decryptedJson = JSON.stringify({
	result_type: 'pay_invoice',
	error: null,
	result: { preimage: 'a'.repeat(64) }
});
const response = parsePayInvoiceResponse(decryptedJson);

if (response.status === 'success') {
	console.log('Payment succeeded');
} else if (response.status === 'failed') {
	console.error(response.message);
} else {
	console.error('Invalid response');
}
```

`parsePayInvoiceResponse(json: string): PayInvoiceResponse` accepts a JSON string and parses and validates a NIP-47 `pay_invoice` response. It returns `{ status: 'success' }` for a successful payment, `{ status: 'failed', message: string }` for a wallet-reported failure, or `{ status: 'invalid' }` when the JSON or response structure is invalid or unexpected.

### NIP-05 identifiers

```ts
import {
	parseNip05Identifier,
	buildNip05QueryUrl,
	type Nip05Identifier
} from '@nostter/nostr-protocol';

const identifier: Nip05Identifier | undefined = parseNip05Identifier('Alice@Example.com');
if (identifier) {
	const url = buildNip05QueryUrl(identifier);
	// https://example.com/.well-known/nostr.json?name=Alice
}
```

`parseNip05Identifier(value: string): Nip05Identifier | undefined` parses a [NIP-05](https://github.com/nostr-protocol/nips/blob/master/05.md) identifier using `nostr-tools`' `NIP05_REGEX`. It preserves casing and uses `_` as the local-part for domain-only identifiers. Unparseable input returns `undefined`; parsing does not add stricter format validation.

`Nip05Identifier` contains `localPart: string` and `domain: string`. `buildNip05QueryUrl(identifier: Nip05Identifier): string` builds an HTTPS URL for `/.well-known/nostr.json`, encoding the local-part as the `name` parameter. The standard `URL` API normalizes the hostname; local-part casing is preserved. Invalid URLs throw.

Both functions are pure and do not make HTTP requests.

### NIP-57 invoice URLs

`buildZapInvoiceUrl(callback: string | URL, amount: number, zapRequestEvent: Event): URL` builds an invoice request URL with an amount in millisatoshis and a signed Zap request event. It replaces existing `amount` and `nostr` parameters, preserves other parameter values, and leaves the callback URL unchanged. Query encoding is normalized by `URLSearchParams`.

```ts
import { buildZapInvoiceUrl } from '@nostter/nostr-protocol';

const invoiceUrl = buildZapInvoiceUrl(callback, 21000, signedZapRequest);
```

## Development and distribution

From the repository root:

```sh
npm ci
npm run build -w @nostter/nostr-protocol
npm test -w @nostter/nostr-protocol
npm run lint -w @nostter/nostr-protocol
npm pack -w @nostter/nostr-protocol --dry-run
```

From the package directory, use `npm run build` and `npm test`.
The `prepare` hook builds the package during installation and packaging. Rebuild after source changes; do not commit `dist`.
The npm package includes only JavaScript, declarations, README, LICENSE, and package.json.

## License

MIT. See [LICENSE](./LICENSE).
