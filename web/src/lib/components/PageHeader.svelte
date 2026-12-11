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
			<div class="left">{@render left()}</div>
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
		background: var(--surface);
		border-bottom: var(--default-border);
	}

	.bar {
		flex: none;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 3.125rem;
		padding: 3px 1rem;
	}

	.left,
	.right {
		flex: none;
	}

	.bar :global(button) {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
	}

	.content {
		min-height: 0;
		overflow-y: auto;
	}

	h1 {
		margin: 0;
		min-width: 0;
		flex: 1;
		overflow-wrap: anywhere;
	}

	@media screen and (max-width: 600px) {
		header {
			max-height: calc(100dvh - var(--app-shell-mobile-bottom-offset));
		}

		.bar {
			padding-inline: 0.5rem;
		}

		.bar:has(.right):not(:has(.left))::before {
			content: '';
			flex: 0 0 44px;
		}
	}
</style>
