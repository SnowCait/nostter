<script lang="ts">
	import { auth } from '$lib/auth.svelte';
	import { goto } from '$app/navigation';
	import SplashScreen from './SplashScreen.svelte';
	import Login from './(app)/Login.svelte';

	$effect(() => {
		if (auth.isAuthenticated) {
			goto('/home');
		}
	});
</script>

{#if auth.isInitializing || auth.isAuthenticated}
	<SplashScreen />
{:else}
	<Login />
{/if}
