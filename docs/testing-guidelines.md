# Testing Guidelines

This document defines the guidelines for designing, implementing, and maintaining tests in nostter.

See [CONTRIBUTING.md](../CONTRIBUTING.md) for development environment setup and test commands.

## General principles

- Test meaningful behavior and regressions.
- Avoid tests that only verify library behavior or implementation details that do not affect observable behavior.
- Add tests based on requirements and regressions worth preventing.
- Do not increase test coverage or test counts for their own sake.
- Remove tests that are no longer relevant after requirements change.

## Test selection

### Unit tests

- Use unit tests for pure functions, Nostr protocol logic, data transformations, and application logic.
- Prefer unit tests for behavior that does not require a browser.

### End-to-end tests

- Use end-to-end tests for behavior that requires verification through the application, such as user interactions, navigation, browser state management, and interactions between features.
- Do not exhaustively repeat combinations of conditions that are adequately covered by unit tests.

## Test implementation

- Name tests according to the behavior they verify.
- Ensure assertions directly correspond to the requirements being tested.
- Do not reproduce the implementation under test in the test code.
- Avoid unnecessary changes to production code solely to facilitate testing.
- Avoid duplicating shared setup and cleanup across tests.
- Do not introduce helpers or abstractions solely for the sake of reuse.

## Mocking

- Use the actual implementation for the behavior under test.
- Mock external services and other dependencies only as needed to control the test environment.
- Do not replace the behavior under test with mocks.
- Assert mock call counts and arguments only when they are part of the contract being tested.

## Test isolation

- Do not depend on test execution order or the results of other tests.
- Prevent unintended state sharing between tests.
- Control external communication, time, and other sources of variability as needed.
- Do not use real user data or private keys.

## End-to-end test stability

- Do not depend on the availability of public relays or external services.
- Use existing test relays, mocks, and fixtures where appropriate.
- Wait for the required application state rather than using fixed delays.
- Prefer locators based on user-visible names and accessible roles where practical.
- Investigate the causes of flaky tests rather than merely increasing timeouts or retry counts.

## UI screenshots

### Screenshot coverage

- Capture screens and UI states that are worth monitoring for visual regressions.
- Do not attempt to cover every possible combination of screens and UI states.
- Do not add permanent screenshot tests solely for one-time design reviews.

### Screenshot capture

- Use the existing desktop and mobile Playwright projects.
- Wait until the intended UI state is ready, including relevant data and images, before capturing screenshots.
- Use the screenshot test's shared image readiness assertions for expected images and Robohash avatars; wait for actual decoding or canvas drawing rather than only element visibility. Do not wait for images deliberately excluded from the screenshot.
- Two visually identical consecutive screenshots are not proof that asynchronous rendering has completed.
- Control time, test data, external images, animations, and other sources of unintended visual differences as needed.
- Ensure hover, focus, dialog, and other interaction states match the intended screenshot.
- Use descriptive filenames that identify the captured screen and UI state.

### Screenshot comparison

- Review the results of the UI screenshot comparison workflow.
- Ensure the comparison corresponds to the commit under review.
- When differences are detected, inspect the baseline, current, and diff images.
- Do not judge visual correctness solely by the presence or absence of differences or the number of changed pixels.
- Verify that intentional changes produce appropriate visual results.
- Check for unintended effects on surrounding UI elements.
- Do not treat images that could not be inspected as verified.

## Running tests

- Run tests and checks relevant to the changes.
- Determine the scope of testing based on the impact of the changes.
- Running every CI check locally is not required for every change.

See [CONTRIBUTING.md](../CONTRIBUTING.md) for test commands and environment setup.
