<script lang="ts">
	import type * as Nostr from 'nostr-typedef';

	interface Props {
		event: Nostr.Event;
		children?: import('svelte').Snippet;
	}

	let { event, children }: Props = $props();

	function getTagContent(tagName: string, tags: string[][]): string {
		const tagContent = tags.find(([n]) => n === tagName)?.at(1);
		return tagContent ?? (tagName === 'd' ? '' : getTagContent('d', tags));
	}

	let name = $derived(getTagContent('name', event.tags));
	let description = $derived(getTagContent('description', event.tags));
	let url = $derived(getTagContent('image', event.tags));
</script>

<article>
	<img src={url} alt="" loading="lazy" decoding="async" />
	<main>
		<h2>{name}</h2>
		<p>{description}</p>
		{@render children?.()}
	</main>
</article>

<style>
	article {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 1rem;
	}

	img {
		flex: none;
		width: 200px;
		max-width: 100%;
		aspect-ratio: 1;
		object-fit: contain;
	}

	main {
		flex: 1 1 15rem;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75rem;
		overflow-wrap: anywhere;
	}

	h2 {
		font-size: 1.125rem;
		line-height: 1.45;
		margin: 0;
	}

	p {
		font-size: 0.9em;
		line-height: 1.5;
		margin: 0;
	}
</style>
