<script lang="ts">
	import { parseSet4Url, renderCat } from '@nostter/robohash';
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
	let external = $derived(cat ? undefined : picture || undefined);
	let identity = $derived([pubkey, picture]);

	function loadCat(img: HTMLImageElement) {
		const options = cat;
		const author = pubkey;
		let observer: IntersectionObserver | undefined;
		let active = true;
		let objectUrl: string | undefined;

		function observe() {
			img.removeEventListener('error', observe);
			observer = new IntersectionObserver(([entry]) => {
				if (entry.isIntersecting) {
					observer?.disconnect();
					void generate();
				}
			});
			observer.observe(img);
		}

		async function generate() {
			try {
				const canvas = await renderCat(options ?? { seed: npubEncode(author) });
				if (active) {
					canvas.toBlob((blob) => {
						if (blob && active) {
							objectUrl = URL.createObjectURL(blob);
							img.src = objectUrl;
						}
					});
				}
			} catch {
				// An unavailable part leaves the avatar blank.
			}
		}

		if (external && !(img.complete && img.naturalWidth === 0)) {
			img.addEventListener('error', observe, { once: true });
		} else {
			observe();
		}

		return () => {
			active = false;
			img.removeEventListener('error', observe);
			observer?.disconnect();
			if (objectUrl) {
				URL.revokeObjectURL(objectUrl);
			}
		};
	}
</script>

{#key identity}
	<img
		src={external}
		{alt}
		{title}
		class={className}
		style="width: {width}; height: {height};"
		loading="lazy"
		decoding="async"
		{@attach loadCat}
	/>
{/key}

<style>
	img {
		border-radius: 50%;
		object-fit: cover;
		vertical-align: text-bottom;
	}
</style>
