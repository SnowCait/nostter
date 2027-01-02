<script lang="ts">
	import { catSize, parseSet4Url, renderCat } from '@nostter/robohash';
	import { npubEncode } from 'nostr-tools/nip19';

	interface Props {
		pubkey: string;
		picture?: string;
		width?: string;
		height?: string;
		title?: string;
		alt?: string;
		class?: string;
	}

	let {
		pubkey,
		picture,
		width = '100%',
		height = '100%',
		title,
		alt = '',
		class: className
	}: Props = $props();

	let cat = $derived(picture ? parseSet4Url(picture) : undefined);
	let identity = $derived({ pubkey, picture });
	let failed = $state.raw<typeof identity>();
	let external = $derived(cat || failed === identity ? undefined : picture || undefined);

	function checkImage(img: HTMLImageElement) {
		// An SSR image can fail before its error handler is attached.
		if (img.complete && img.naturalWidth === 0) {
			failed = identity;
		}
	}

	function loadCat(canvas: HTMLCanvasElement) {
		const options = cat;
		const author = pubkey;
		const observer = new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) {
				observer.disconnect();
				void renderCat(options ?? { seed: npubEncode(author) }, canvas).catch(() => {
					// An unavailable part leaves the avatar blank.
				});
			}
		});
		observer.observe(canvas);
		return () => observer.disconnect();
	}
</script>

{#key identity}
	{#if external}
		<img
			src={external}
			{alt}
			{title}
			class={className}
			style:width
			style:height
			loading="lazy"
			decoding="async"
			onerror={() => (failed = identity)}
			{@attach checkImage}
		/>
	{:else}
		<canvas
			width={catSize}
			height={catSize}
			aria-label={alt || undefined}
			aria-hidden={alt ? undefined : true}
			{title}
			class={className}
			style:width
			style:height
			{@attach loadCat}
		>
			{alt}
		</canvas>
	{/if}
{/key}

<style>
	img,
	canvas {
		border-radius: 50%;
		object-fit: cover;
		vertical-align: text-bottom;
	}
</style>
