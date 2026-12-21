const partSize = 120;

// Set4 uses the same order for selection and painting.
const layers = [
	['body', 15],
	['fur', 10],
	['eyes', 15],
	['mouth', 10],
	['accessory', 16]
] as const;

const pathOptions = new Set(['gravatar', 'ignoreext', 'size', 'set', 'bgset', 'color']);
const sets = new Set(['set1', 'set2', 'set3', 'set4', 'set5', 'set6']);
const set1Colors = new Set([
	'blue',
	'brown',
	'green',
	'grey',
	'orange',
	'pink',
	'purple',
	'red',
	'white',
	'yellow'
]);
const backgrounds = new Set(['bg1', 'bg2', 'any']);

export interface Cat {
	seed: string;
	width?: number;
	height?: number;
	opaque?: boolean;
}

export function parseSet4Url(picture: string): Cat | undefined {
	let url: URL;
	let seed: string;
	try {
		url = new URL(picture);
		if (
			(url.protocol !== 'https:' && url.protocol !== 'http:') ||
			url.host !== 'robohash.org' ||
			url.username ||
			url.password ||
			url.pathname === '/' ||
			url.pathname.startsWith('/static/') ||
			url.pathname === '/crossdomain.xml'
		) {
			return;
		}
		// Tornado decodes the captured path once, keeping plus signs literal.
		seed = decodeURIComponent(url.pathname.slice(1).replace(/%(?![\da-f]{2})/gi, '%25'));
	} catch {
		return;
	}

	const query = url.searchParams;
	const overrides = new Map<string, string>();
	const segments = seed.split('/');
	if (segments.length > 1) {
		for (const segment of segments) {
			const [key, value, ...rest] = segment.split('_');
			if (value === undefined || rest.length || !pathOptions.has(key)) {
				continue;
			}
			// The upstream path syntax also passes each option to Python's regex engine.
			// Only translate path options whose removal is equivalent to a literal match.
			if (/[.*+?^${}()|[\]\\]/.test(value)) {
				return;
			}
			overrides.set(key, value);
			seed = seed.replaceAll('/' + segment, '');
		}
	}

	const option = (key: string) => overrides.get(key) ?? query.get(key) ?? '';
	const explicitSets = option('sets')
		.split(',')
		.filter((name) => sets.has(name));
	if (
		(explicitSets.length
			? explicitSets.some((name) => name !== 'set4')
			: option('set') !== 'set4') ||
		backgrounds.has(option('bgset')) ||
		set1Colors.has(option('color')) ||
		['yes', 'hashed'].includes(option('gravatar').toLowerCase())
	) {
		return;
	}

	const size = overrides.get('size') ?? query.get('size') ?? '300x300';
	const dimensions = size.split('x');
	if (
		dimensions.length !== 2 ||
		dimensions.some((value) => !/^[+-]?\d(?:_?\d)*$/.test(value.trim()))
	) {
		return;
	}
	const [width, height] = dimensions.map((value) => {
		const dimension = Number(value.replaceAll('_', ''));
		return dimension < 0 || dimension > 4096 ? 300 : dimension;
	});
	if (!width || !height) {
		return;
	}

	const ignoreExt =
		(overrides.get('ignoreext') ?? query.get('ignoreext') ?? 'true').toLowerCase() === 'true';
	const extension = ignoreExt ? /\.(png|gif|jpe?g|bmp|ppm|datauri|webp)$/i.exec(seed) : null;
	if (extension) {
		seed = seed.slice(0, extension.index);
	}
	const suffix = extension?.[1];
	const format = suffix?.toLowerCase();
	// The upstream handler only flattens lowercase jpeg (and normalizes every jpg spelling).
	if (format === 'datauri' || format === 'ppm' || (format === 'jpeg' && suffix !== 'jpeg')) {
		return;
	}

	return {
		seed,
		width,
		height,
		opaque: format === 'jpg' || format === 'jpeg' || format === 'bmp'
	};
}

export async function selectCatParts(seed: string): Promise<string[]> {
	const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(seed));
	const hex = Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, '0')
	).join('');

	// Robohash divides the hex digest into 11-character blocks and reserves the first four.
	return layers.map(([name, count], layer) => {
		const start = (4 + layer) * 11;
		const index = Number.parseInt(hex.slice(start, start + 11), 16) % count;
		return name + index;
	});
}

export async function renderCat({
	seed,
	width = partSize,
	height = partSize,
	opaque = false
}: Cat): Promise<HTMLCanvasElement> {
	const parts = await selectCatParts(seed);
	const images = await Promise.all(
		parts.map(async (part) => {
			const image = new Image();
			image.src = new URL(`./set4/${part}.webp?no-inline`, import.meta.url).href;
			await image.decode();
			return image;
		})
	);

	const canvas = document.createElement('canvas');
	// Keep the requested proportions within the resolution of the bundled parts.
	const scale = Math.min(1, partSize / Math.max(width, height));
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext('2d', { alpha: !opaque });
	if (!context) {
		throw new Error('Canvas 2D context unavailable');
	}
	for (const image of images) {
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
	}
	return canvas;
}
