import { describe, expect, it } from 'vitest';
import { parseSet4Url, selectCatParts } from './index';

describe('set4 part selection', () => {
	// Generated with Robohash._get_list_of_files at the revision linked in the README.
	it.each([
		['', ['body7', 'fur5', 'eyes13', 'mouth8', 'accessory11']],
		['Bear', ['body4', 'fur2', 'eyes0', 'mouth7', 'accessory10']],
		['猫 + café/%2F', ['body1', 'fur5', 'eyes4', 'mouth8', 'accessory7']],
		['a+b c/d', ['body7', 'fur2', 'eyes10', 'mouth6', 'accessory9']],
		['x.jpg', ['body12', 'fur6', 'eyes0', 'mouth6', 'accessory2']],
		[
			'npub1s02jksmr6tgmcksf3hnmue7pyzlm0sxwarh7lk8tdeprw2hjg6ysp7fxtw',
			['body7', 'fur7', 'eyes8', 'mouth8', 'accessory6']
		]
	])('matches upstream for %j', async (seed, expected) => {
		expect(await selectCatParts(seed)).toEqual(expected);
	});
});

describe('set4 URLs', () => {
	it.each([
		['/Bear.PNG?set=set4&size=120x120', 'Bear', 120, 120, false],
		['/%E7%8C%AB%20+%20caf%C3%A9%2F%252F.png?set=set4', '猫 + café/%2F', 300, 300, false],
		['/a+b%20c/d.webp?set=set4#fragment', 'a+b c/d', 300, 300, false],
		['/x.jpg?set=set4&ignoreext=false', 'x.jpg', 300, 300, false],
		['/x.jpg?set=set4', 'x', 300, 300, true],
		['/x.tar.gz?set=set4&set=set1', 'x.tar.gz', 300, 300, false],
		['/x.png?set=set1&sets=invalid%2Cset4&size=90x5000', 'x', 90, 300, false],
		['/x.png/size_90x75/set_set4?set=set1&size=120x120', 'x', 90, 75, false],
		['/x.png?set=set4&size=+120x%2B120&gravatar=no&bgset=none', 'x', 120, 120, false]
	])('parses %s', (path, seed, width, height, opaque) => {
		expect(parseSet4Url('https://robohash.org' + path)).toEqual({
			seed,
			width,
			height,
			opaque
		});
	});

	it.each([
		'https://robohash.org.example/x?set=set4',
		'https://robohash.org/?set=set4',
		'https://robohash.org/x?set=set1',
		'https://robohash.org/x?set=set4&sets=set4,set5',
		'https://robohash.org/x?set=set4&bgset=any',
		'https://robohash.org/x?set=set4&gravatar=YES',
		'https://robohash.org/x?set=set4&color=grey',
		'https://robohash.org/x?set=set4&size=120',
		'https://robohash.org/x.datauri?set=set4',
		'https://robohash.org/x.JPEG?set=set4'
	])('keeps %s as an external image', (url) => {
		expect(parseSet4Url(url)).toBeUndefined();
	});
});
