<script lang="ts">
	import { nip19 } from 'nostr-tools';
	import { _ } from 'svelte-i18n';
	import Cropper from 'svelte-easy-crop';
	import { goto } from '$app/navigation';
	import { getMediaUploader } from '$lib/media/Uploader';
	import { appName } from '$lib/app';
	import { profileState, saveProfile } from '$lib/features/profile/application/profile.svelte';
	import type { Content } from 'nostr-typedef';
	import { metadataStore } from '$lib/cache/Events';
	import MediaPicker from '$lib/components/MediaPicker.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import ProfileImage from '$lib/components/profile/ProfileImage.svelte';
	import ModalDialog from '$lib/components/ModalDialog.svelte';
	import { auth } from '$lib/auth.svelte';
	import { toast } from '$lib/components/toast';
	import { copy } from '$lib/components/clipboard';
	import IconCopy from '@tabler/icons-svelte-runes/icons/copy';

	//#region Cropper

	type Pixels = { height: number; width: number; x: number; y: number };

	let draft = $state<Content.Metadata>();
	let draftPubkey: string | undefined;
	let remoteRevision = profileState.remoteRevision;
	let metadata = $derived($metadataStore.get(auth.pubkey ?? ''));

	let open = $state(false);
	let url = $state('');
	let pixels: Pixels | undefined;
	let complete: (value: Blob | PromiseLike<Blob | undefined> | undefined) => void;

	$effect(() => {
		if (auth.isReady && auth.pubkey === undefined) {
			goto('/');
		} else if (auth.pubkey !== undefined) {
			const latestRevision = profileState.remoteRevision;
			if (draftPubkey !== auth.pubkey) {
				draft = structuredClone(metadata?.content ?? {});
				draftPubkey = auth.pubkey;
				remoteRevision = latestRevision;
			} else if (remoteRevision !== latestRevision) {
				draft = structuredClone(metadata?.content ?? {});
				remoteRevision = latestRevision;
				toast.add({
					title: $_('profile.updated.title'),
					description: $_('profile.updated.description')
				});
			}
		}
	});

	async function crop(file: File): Promise<Blob | undefined> {
		console.debug('[profile picture crop]', file);
		return new Promise((resolve) => {
			complete = resolve;
			const reader = new FileReader();
			reader.addEventListener('load', () => {
				console.debug('[profile picture data url]', reader.result);
				if (typeof reader.result === 'string') {
					url = reader.result;
					open = true;
				}
			});
			reader.readAsDataURL(file);
		});
	}

	function onCropComplete(event: { pixels: Pixels }): void {
		pixels = event.pixels;
	}

	function applyCrop(e: SubmitEvent): void {
		console.debug('[profile picture apply]', pixels);
		e.preventDefault();
		const image = new Image();
		image.addEventListener('load', () => {
			console.debug('[profile picture apply load]', image);
			const canvas = document.createElement('canvas');
			const ctx = canvas.getContext('2d');
			if (ctx === null || pixels === undefined) {
				complete(undefined);
				return;
			}
			canvas.width = image.width;
			canvas.height = image.height;
			ctx.drawImage(image, 0, 0);
			const data = ctx.getImageData(pixels.x, pixels.y, pixels.width, pixels.height);
			canvas.width = pixels.width;
			canvas.height = pixels.height;
			ctx.putImageData(data, 0, 0);
			ctx.canvas.toBlob((file) => {
				complete(file ?? undefined);
				open = false;
			});
		});
		image.src = url;
	}

	function close(): void {
		console.debug('[profile picture crop close]');
		complete(undefined);
		url = '';
		pixels = undefined;
	}

	//#endregion

	async function picturePicked(files: FileList): Promise<void> {
		const pickedDraft = draft;
		console.log('[profile picture]', files);
		if (files.length !== 1) {
			console.error('[profile picture error]', files);
		}

		const file = files[0];
		const croppedFile = await crop(file);
		if (croppedFile === undefined) {
			// Cancelled
			return;
		}
		if (draft !== pickedDraft) {
			return;
		}

		console.debug('[profile picture cropped file]', croppedFile);

		try {
			const media = getMediaUploader();
			const { url } = await media.upload(croppedFile);
			if (url && pickedDraft && draft === pickedDraft) {
				pickedDraft.picture = url;
			}
		} catch (error) {
			console.error('[media upload error]', error);
			alert($_('media.upload.failed'));
		}
	}

	async function bannerPicked(files: FileList): Promise<void> {
		const pickedDraft = draft;
		console.log('[profile banner]', files);
		if (files.length !== 1) {
			console.error('[profile banner error]', files);
		}

		const file = files[0];
		try {
			const media = getMediaUploader();
			const { url } = await media.upload(file);
			if (url && pickedDraft && draft === pickedDraft) {
				pickedDraft.banner = url;
			}
		} catch (error) {
			console.error('[media upload error]', error);
			alert($_('media.upload.failed'));
		}
	}

	async function save(e: SubmitEvent): Promise<void> {
		console.log('[save metadata]', draft);
		e.preventDefault();

		if (draft === undefined) {
			console.error('[save failed]');
			return;
		}

		const accountPubkey = auth.pubkey;
		if (accountPubkey === undefined) {
			throw new Error('Not authenticated');
		}

		try {
			await saveProfile($state.snapshot(draft), accountPubkey);
			await goto(`/${nip19.npubEncode(accountPubkey)}`);
		} catch (error) {
			console.error('[save metadata failed]', error);
			alert('Failed to update profile.');
		}
	}
</script>

<svelte:head>
	<title>{appName} - {$_('pages.profile_edit')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<PageHeader>{$_('pages.profile_edit')}</PageHeader>

{#if draft}
	{@const currentDraft = draft}
	{#if metadata !== undefined && metadata.content === undefined}
		<aside class="invalid-profile" role="alert">
			<div class="invalid-profile-message">
				<p class="invalid-profile-title">{$_('profile.invalid.title')}</p>
				<p>{$_('profile.invalid.description')}</p>
			</div>
			<details>
				<summary>{$_('profile.invalid.details')}</summary>
				<div class="invalid-profile-code">
					<pre>{metadata.event.content}</pre>
					<button
						class="clear composer-option active invalid-profile-copy"
						type="button"
						aria-label={$_('profile.invalid.copy')}
						onclick={() => copy(metadata.event.content)}
					>
						<IconCopy size={18} aria-hidden="true" />
					</button>
				</div>
			</details>
		</aside>
	{/if}
	<ModalDialog bind:open onclose={close}>
		<div class="crop">
			<Cropper image={url} aspect={1} maxZoom={10} oncropcomplete={onCropComplete} />
		</div>

		<form class="apply" onsubmit={applyCrop}>
			<input type="submit" value={$_('media.upload.apply')} />
		</form>
	</ModalDialog>

	<form class="page-section" onsubmit={save}>
		<div class="banner">
			<label for="banner">{$_('profile.banner')}</label>
			<div>
				<input
					type="url"
					id="banner"
					placeholder="https://example.com/banner.webp"
					bind:value={draft.banner}
				/>
				<MediaPicker onPick={bannerPicked} />
			</div>
			{#if draft.banner}
				<img src={draft.banner} alt="preview" />
			{/if}
		</div>
		<div class="picture">
			<label for="picture">{$_('profile.picture')}</label>
			<div>
				<input
					type="url"
					id="picture"
					placeholder="https://example.com/picture.png"
					bind:value={draft.picture}
				/>
				<MediaPicker onPick={picturePicked} />
			</div>
			{#if auth.pubkey}
				<ProfileImage
					pubkey={auth.pubkey}
					picture={draft.picture}
					class="preview"
					width="128px"
					height="128px"
					alt="preview"
				/>
			{/if}
		</div>
		<div class="display-name">
			<label for="display-name">{$_('profile.display_name')}</label>
			<input
				type="text"
				id="display-name"
				placeholder="Display Name"
				bind:value={draft.display_name}
			/>
		</div>
		<div class="name">
			<label for="name">{$_('profile.name')}</label>
			<input type="text" id="name" placeholder="name" bind:value={draft.name} />
		</div>
		<div class="nip05">
			<label for="nip05">{$_('profile.nip05.title')}</label>
			<input type="text" id="nip05" placeholder="name@example.com" bind:value={draft.nip05} />
		</div>
		<div class="website">
			<label for="website">{$_('profile.website')}</label>
			<input
				type="url"
				id="website"
				placeholder="https://example.com"
				bind:value={draft.website}
			/>
		</div>
		<div class="lud16">
			<label for="lud16">{$_('profile.lud16')}</label>
			<input
				type="text"
				id="lud16"
				placeholder="satoshi@bitcoin.org"
				bind:value={draft.lud16}
			/>
		</div>
		<div class="about">
			<label for="about">{$_('profile.about')}</label>
			<textarea id="about" bind:value={draft.about}></textarea>
		</div>
		<div class="bot">
			<label for="bot">
				<input
					type="checkbox"
					id="bot"
					checked={draft.bot === true}
					onchange={(event) => {
						if (event.currentTarget.checked) {
							currentDraft.bot = true;
						} else {
							delete currentDraft.bot;
						}
					}}
				/>
				{$_('profile.bot')}
			</label>
		</div>
		{#if auth.signer !== undefined}
			<div>
				<input type="submit" value={$_('profile.save')} />
			</div>
		{/if}
	</form>
{/if}

<style>
	div {
		margin-bottom: 1rem;
	}

	input[type='url'],
	input[type='text'],
	textarea {
		width: 100%;
	}

	.picture div,
	.banner div {
		display: flex;
		margin-top: 0;
		margin-bottom: 1rem;
	}

	.picture input,
	.banner input {
		width: calc(100% - 50px);
		margin-right: 10px;
	}

	.picture :global(.preview) {
		max-width: 100%;
		border: 4px solid var(--surface);
		background-color: var(--surface);
	}

	textarea {
		height: 20rem;
		border: var(--default-border);
	}

	.invalid-profile {
		padding: 1rem;
		border: var(--default-border);
		border-radius: var(--radius);
		background-color: var(--accent-surface-low);
		margin-bottom: 1rem;
	}

	.invalid-profile-message {
		margin-bottom: 1rem;
	}

	.invalid-profile-message p {
		margin: 0;
	}

	.invalid-profile-message p + p {
		margin-top: 0.25rem;
	}

	.invalid-profile-title {
		font-weight: 600;
	}

	.invalid-profile-code {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 52px;
		margin: 0.75rem 0 0;
	}

	.invalid-profile pre {
		grid-column: 1 / -1;
		grid-row: 1;
		max-width: 100%;
		max-height: 20rem;
		margin: 0;
		padding: 0.8rem 3.5rem 0.8rem 0.8rem;
		border: var(--default-border);
		border-radius: var(--radius);
		background-color: var(--surface);
		overflow: auto;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.invalid-profile-copy {
		grid-column: 2;
		grid-row: 1;
		align-self: start;
		justify-self: start;
		display: grid;
		place-items: center;
		margin-top: 1px;
		width: 44px;
		height: 44px;
		padding: 0;
		color: var(--accent);
	}

	.invalid-profile-copy:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}

	img {
		max-width: 100%;
		max-height: 10rem;
	}

	.crop {
		position: relative;
		width: 300px;
		height: 300px;
	}

	.apply {
		text-align: center;
	}
</style>
