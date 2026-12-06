import { expect, it } from 'vitest';
import { parseNip46ClientMetadata } from '../index.js';

it('reads the recognized metadata fields without validating URLs', () => {
	const metadata = { name: 'Example Client', url: 'not a URL', image: 'relative.png' };
	expect(parseNip46ClientMetadata(JSON.stringify({ ...metadata, unknown: 'ignored' }))).toEqual(
		metadata
	);
});

it('keeps string fields and ignores values of other types', () => {
	expect(parseNip46ClientMetadata('{"name":"","url":false,"image":null}')).toEqual({ name: '' });
});

it.each(['{', 'null', '[]', '"name"', '{"name":3,"unknown":"value"}'])(
	'returns undefined for unusable metadata %s',
	(json) => {
		expect(parseNip46ClientMetadata(json)).toBeUndefined();
	}
);
