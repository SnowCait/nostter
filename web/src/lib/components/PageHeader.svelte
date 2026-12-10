<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
		left?: Snippet;
		right?: Snippet;
		content?: Snippet;
	}

	let { children, left, right, content }: Props = $props();
</script>

<header>
	<div class="bar">
		{#if left}
			{@render left()}
		{/if}
		<h1>{@render children()}</h1>
		{#if right}
			<div class="right">{@render right()}</div>
		{/if}
	</div>
	{#if content}
		<div class="content">{@render content()}</div>
	{/if}
</header>

<style>
	header {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		flex-direction: column;
		max-height: 100dvh;
		background: var(--background);
	}

	.bar {
		flex: none;
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.right {
		position: absolute;
		right: 0;
	}

	.content {
		min-height: 0;
		overflow-y: auto;
	}

	h1 {
		margin: 0.67em 0;
		flex: 1;
	}

	@media screen and (max-width: 600px) {
		header {
			max-height: calc(100dvh - var(--app-shell-mobile-bottom-offset));
		}

		.bar {
			min-height: 50px;
			padding-inline: 0.5rem;
		}

		.right {
			right: 0.5rem;
		}

		h1 {
			margin: 0;
		}
	}
</style>
