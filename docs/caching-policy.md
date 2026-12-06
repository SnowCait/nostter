# Caching Policy

This document defines the default caching policy for the nostter web application. Exceptions should be justified by feature-specific requirements.

## Objectives

- Reduce loading times and unnecessary network traffic.
- Reuse previously retrieved data across page loads and sessions where beneficial.
- Keep cached data usable when the network is slow or unavailable.

## Acquisition

- Cache data retrieved during normal application usage.
- Do not prefetch data solely to populate a cache.
- Do not introduce additional network requests when existing requests are sufficient.

## Reading and Updating

- Prefer cached data when available.
- Do not delay rendering while waiting for network requests when usable cached data is available.
- Update cached data when newer data is received.
- Determine revalidation requirements based on the nature of the data.
- Avoid unnecessary periodic requests and revalidation on every access.

## Expiration and Eviction

- Do not impose a uniform expiration period across different types of data.
- Retain cached data while it remains useful.
- Remove entries that are no longer relevant to the caching scope.
- Prevent unbounded cache growth.
- Preserve compatible caches across application updates.

## Storage

- Prefer browser-native caching mechanisms and existing storage infrastructure.
- Introduce additional caching mechanisms only when existing mechanisms cannot meet the requirements.
- Do not persist data unnecessarily.
- Prefer client-side caching unless server-side caching has a specific benefit.

## Failure Handling

- Treat caches as optional and recoverable.
- Cache misses, eviction, and storage failures should not prevent normal application functionality.
- Cached data must not replace the authoritative data source.

## Nostr Events

- Apply the relevant NIP semantics when storing, selecting, updating, and invalidating events.
- Reuse events by their event ID where applicable.
- For replaceable and addressable events, retain the latest applicable event according to NIP-01.
- Do not overwrite newer cached events with older events.
- Do not discard cached events solely because of their age when they remain useful.

## Account and Followee Data

- Prioritize persistent caching of data belonging to the active account and followed users.
- Restore available cached data without waiting for network retrieval when possible.
- Keep cached data consistent with the applicable account and follow list.
- Remove entries that are no longer within the caching scope.

## External Resources

- Prefer the browser's HTTP cache for external resources.
- Introduce application-managed caching when the HTTP cache is insufficient for the requirements.
- Treat a changed resource URL as a different resource.
- Provide an appropriate update strategy for resources whose contents may change without a URL change.
