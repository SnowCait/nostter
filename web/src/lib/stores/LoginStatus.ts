import { writable } from 'svelte/store';
import type { LoginMethod } from '$lib/auth.svelte';

export type LoginStatusLevel = 'info' | 'success' | 'error';

export type LoginStatus = {
	key: string;
	level: LoginStatusLevel;
	loginMethod?: LoginMethod;
};

export const loginStatus = writable<LoginStatus | null>(null);

export function setLoginStatus(
	key: string,
	level: LoginStatusLevel = 'info',
	loginMethod?: LoginMethod
): void {
	loginStatus.set({ key, level, loginMethod });
}

export function clearLoginStatus(): void {
	loginStatus.set(null);
}
