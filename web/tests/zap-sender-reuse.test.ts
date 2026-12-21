import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compile, compileModule } from 'svelte/compiler';
import { nip19 } from 'nostr-tools';

const root = fileURLToPath(new URL('..', import.meta.url));
const pubkey = 'a'.repeat(64);

test('clears the sender when a reused Zap has no description', async ({ page }) => {
	const mocks: Record<string, string> = {
		'$lib/features/event-deletion/application/deletion-state':
			"import { writable } from 'svelte/store'; export const deletedEventIdsByPubkey = writable(new Map());",
		'$lib/timelines/MainTimeline':
			'export const getSeenOnRelays = () => []; export const metadataReqEmit = () => {};',
		'$lib/cache/Events': `
			import { writable } from 'svelte/store';
			export const metadataStore = writable(new Map([['${pubkey}', { event: { pubkey: '${pubkey}' } }]]));
			export const eventItemStore = writable(new Map());
		`,
		'$lib/stores/Author': 'export const isMuteEvent = () => false;',
		'$lib/stores/Preference':
			"import { writable } from 'svelte/store'; export const developerMode = writable(false);"
	};
	const entry = compileModule(
		`
		import { mount } from 'svelte';
		import Zap from './src/lib/components/items/Zap.svelte';
		const event = { id: 'b'.repeat(64), pubkey: 'c'.repeat(64), kind: 9735, created_at: 1, content: '', tags: [] };
		const props = $state({ item: { event: { ...event, tags: [['description', JSON.stringify({ pubkey: '${pubkey}', content: '' })]] } }, readonly: true });
		mount(Zap, { target: document.body, props });
		window.switchZap = () => { props.item = { event }; };
		`,
		{ filename: 'zap-reuse.svelte.js', generate: 'client' }
	).js.code;
	const result = await build({
		stdin: { contents: entry, resolveDir: root, loader: 'js' },
		bundle: true,
		write: false,
		format: 'esm',
		conditions: ['browser'],
		plugins: [
			{
				name: 'zap-test',
				setup(builder) {
					builder.onResolve({ filter: /^\$lib\// }, ({ path }) =>
						path === '$lib/Items'
							? { path: `${root}/src/lib/Items.ts` }
							: { path, namespace: 'mock' }
					);
					builder.onResolve({ filter: /\.svelte$/ }, ({ path, importer }) =>
						importer.endsWith('/Zap.svelte') && path.startsWith('.')
							? { path, namespace: 'component-mock' }
							: undefined
					);
					builder.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({
						contents: mocks[path],
						resolveDir: root,
						loader: 'js'
					}));
					builder.onLoad({ filter: /.*/, namespace: 'component-mock' }, () => ({
						contents: compile('<span></span>', { generate: 'client' }).js.code,
						resolveDir: root,
						loader: 'js'
					}));
					builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
						contents: compile(await readFile(path, 'utf8'), {
							filename: path,
							generate: 'client',
							css: 'injected'
						}).js.code,
						loader: 'js'
					}));
				}
			}
		]
	});

	await page.setContent('<html><body></body></html>');
	await page.addScriptTag({ type: 'module', content: result.outputFiles[0].text });
	const profile = page.locator('article .profile');
	await expect(profile.locator('a')).toHaveAttribute('href', `/${nip19.npubEncode(pubkey)}`);
	await page.evaluate(() => (window as Window & { switchZap: () => void }).switchZap());
	await expect(profile.locator('a')).toHaveCount(0);
	await expect(profile).toHaveText('-');
});
