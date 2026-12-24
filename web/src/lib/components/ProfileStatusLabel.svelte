<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();
</script>

<span class="label">
	{@render children()}
</span>

<style>
	.label {
		color: var(--accent);
		background-color: var(--accent-surface);
		font-size: 0.75rem;
		font-weight: 400;
		line-height: 1.4;
		padding: 0 0.375rem;
		border-radius: 0.25rem;
		white-space: nowrap;
	}
</style>
