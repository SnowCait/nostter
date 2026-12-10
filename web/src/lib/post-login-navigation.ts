import { goto } from '$app/navigation';
import { auth } from '$lib/auth.svelte';

export function resolveLandingPath(excludeSelf = false): '/home' | '/public' {
	return auth.followingPubkeys.some((pubkey) => !excludeSelf || pubkey !== auth.pubkey)
		? '/home'
		: '/public';
}

export async function gotoAfterLogin(): Promise<void> {
	await goto(resolveLandingPath());
}
