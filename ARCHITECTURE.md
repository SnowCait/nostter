# Architecture

This document defines the target architecture for the nostter web application.

It is a target for new code and incremental refactoring, not a description of the current directory structure. Existing placement is not architectural precedent.

Coding conventions are defined separately in [`docs/coding-guidelines.md`](docs/coding-guidelines.md).
The default caching policy is defined in [`docs/caching-policy.md`](docs/caching-policy.md).

## Structure

```text
web/src/lib/
├─ nostr/
│  ├─ protocol/
│  ├─ relay/
│  ├─ signing/
│  └─ verification/
├─ features/
│  └─ <feature>/
│     ├─ domain/
│     ├─ application/
│     └─ presentation/
├─ embeds/
├─ platform/
│  ├─ storage/
│  └─ browser/
└─ components/
```

Top-level directories under `web/src/lib` should be added only when they represent a clear, independent responsibility that does not naturally belong to an existing area. Do not create them merely to organize files or in anticipation of future growth.

Directories within those areas should likewise represent meaningful responsibilities. Do not create empty layers or abstractions only to match this structure.

## Responsibilities

### `nostr/protocol`

Pure Nostr and NIP semantics, such as parsing, validation, classification, reference generation, and deterministic transformations.

NIP modules belong here and must not depend on Svelte, application state, relay clients, signing implementations, storage, or browser APIs.

### `nostr/relay`

Communication with Nostr relays, including subscriptions, fetching, publishing, and connection handling.

Concrete relay libraries such as `rx-nostr` belong here.

### `nostr/signing`

Nostr signing and cryptographic capabilities, including signer backends and NIP-specific encryption.

### `nostr/verification`

Concrete event verification implementations and services.

### `features/<feature>`

Product behavior is organized by feature.

- `domain`: pure feature rules and transformations
- `application`: use cases, orchestration, and application state
- `presentation`: feature-specific UI and presentation state

State belongs to the feature or capability that owns its meaning. Being a Svelte store is not a reason to place state in a global store directory.

New feature-owned reactive application state should use Svelte runes in `.svelte.ts` modules by default. Do not choose a store solely because state is shared across components or modules.

Use Svelte stores when the store contract itself is required, such as interoperability with store-based APIs, complex asynchronous data streams, or temporary compatibility with legacy consumers.

When migrating legacy stores, keep store-based compatibility projections at the boundary instead of making them the source of truth for new application state.

### `embeds`

Provider-specific semantics for embedding external services, such as recognizing and parsing supported URLs, normalizing provider-specific forms, generating embed URLs, and translating embed parameters.

UI rendering and feature-specific product behavior do not belong here.

### `platform`

Runtime capabilities that are neither Nostr-specific nor feature-specific, such as storage and browser APIs.

### `components`

Reusable UI components that are not owned by a specific feature.

## Dependency direction

Within a feature, dependencies should flow inward:

```text
presentation
    ↓
application
    ↓
domain
```

Feature code may use lower-level capabilities when needed:

```text
domain ─────────→ nostr/protocol

application ────→ nostr/protocol
            ├──→ nostr/relay
            ├──→ nostr/signing
            ├──→ nostr/verification
            └──→ platform/*
```

These dependencies are allowed, not required.

Lower-level modules must not depend on product features or presentation. Domain code must not depend on application or presentation, and application code must not depend on presentation.

Avoid circular dependencies.

## Migration

The current codebase does not need to be reorganized at once.

- New code should follow this architecture where practical.
- Existing code should move toward it through focused refactoring.
- Avoid unrelated large-scale moves.
- Prefer separating architectural changes from behavior changes.
- Do not preserve obsolete boundaries with unnecessary wrappers or re-exports.
