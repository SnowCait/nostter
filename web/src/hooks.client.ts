import '$lib/platform/browser/polyfills';
import type { ClientInit, HandleClientError } from '@sveltejs/kit';
import { removeLegacyRemoteSignerSettings } from '$lib/features/remote-signer/application/remote-signer-settings';
import {
	observeUnexpectedErrors,
	reportSvelteKitHandleError
} from '$lib/platform/browser/unexpected-error-diagnostics';

export const init: ClientInit = () => {
	removeLegacyRemoteSignerSettings();
	observeUnexpectedErrors();
};

export const handleError: HandleClientError = ({ message }) => {
	reportSvelteKitHandleError();
	return { message };
};
