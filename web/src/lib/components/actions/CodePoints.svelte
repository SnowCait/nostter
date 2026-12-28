<script lang="ts">
	import type { Metadata } from '$lib/Items';
	import { getCodePoints } from '$lib/String';

	interface Props {
		content: string;
		metadata?: Metadata;
	}
	let { content, metadata }: Props = $props();
</script>

<details>
	<summary class="disclosure-summary">Code Points</summary>
	{#if metadata}
		<h6>display name</h6>
		<p>
			{getCodePoints(metadata.content?.display_name ?? '')
				.map((codePoint) => `0x${codePoint.toString(16)}`)
				.join(' ')}
		</p>
		<h6>@name</h6>
		<p>
			{getCodePoints(metadata.content?.name ?? '')
				.map((codePoint) => `0x${codePoint.toString(16)}`)
				.join(' ')}
		</p>
	{/if}
	<h6>content</h6>
	<p>
		{getCodePoints(content)
			.map((codePoint) => `0x${codePoint.toString(16)}`)
			.join(' ')}
	</p>
</details>

<style>
	h6 {
		font-size: 0.8rem;
		margin-block-start: 0.5rem;
	}
</style>
