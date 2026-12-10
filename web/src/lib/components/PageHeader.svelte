<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
		left?: Snippet;
		right?: Snippet;
	}

	let { children, left, right }: Props = $props();
</script>

<header>
	{#if left}
		{@render left()}
	{/if}
	<h1>{@render children()}</h1>
	{#if right}
		{@render right()}
	{/if}
</header>

<style>
	header {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	h1 {
		margin: 0.67em 0;
		flex: 1;
	}

	@media screen and (max-width: 600px) {
		header {
			min-height: 50px;
			padding-inline: 0.5rem;
		}

		h1 {
			min-height: 30px;
			margin: 0;
		}
	}
</style>
