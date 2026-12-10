<script lang="ts">
	import { auth } from '$lib/auth.svelte';
	import { gotoAfterLogin } from '$lib/post-login-navigation';
	import SplashScreen from './SplashScreen.svelte';
	import Login from './(app)/Login.svelte';

	$effect(() => {
		if (auth.isAuthenticated) {
			gotoAfterLogin();
		}
	});
</script>

{#if auth.isInitializing || auth.isAuthenticated}
	<SplashScreen />
{:else}
	<Login />
{/if}
