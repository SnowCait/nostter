<script lang="ts">
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { _ } from 'svelte-i18n';
	import ZapButton from '$lib/components/ZapButton.svelte';
	import { gitSha } from '$lib/build';
	import { auth } from '$lib/auth.svelte';
	import type { Signer } from '$lib/nostr/signing/signer';

	async function signEvent(template: Parameters<Signer['signEvent']>[0]) {
		const signer = auth.signer;
		if (signer === undefined) {
			throw new Error('Cannot sign an event without a signing session');
		}

		return signer.signEvent(template);
	}
</script>

<PageHeader>{$_('about.title')}</PageHeader>
<section class="page-section">
	<div>
		<span>GitHub:</span>
		<a href="https://github.com/SnowCait/nostter" target="_blank" rel="noopener noreferrer">
			SnowCait/nostter
		</a>
	</div>
	<div class="user">
		<span>Author:</span>
		<a href="/npub1s02jksmr6tgmcksf3hnmue7pyzlm0sxwarh7lk8tdeprw2hjg6ysp7fxtw">@SnowCait</a>
		<ZapButton
			pubkey="83d52b4363d2d1bc5a098de7be67c120bfb7c0cee8efefd8eb6e42372af24689"
			{signEvent}
		/>
	</div>
	<div class="user">
		<span>UI:</span>
		<a href="/npub194qhhn5vzzyrsqaugfms8c7ycqjyvhyguurra450nhlweatfzxkqy8tgkd">@kaiji</a>
		<ZapButton
			pubkey="2d417bce8c10883803bc427703e3c4c024465c88e7063ed68f9dfeecf56911ac"
			{signEvent}
		/>
	</div>
	<div class="user">
		<span>Logo:</span>
		<a href="/npub1njty7prjt49kju6c3mjjlxvm0hjymf5s2qlfcyjqg5e0k8kftp3s4dpsn5">@apco</a>
		<ZapButton
			pubkey="9c964f04725d4b6973588ee52f999b7de44da690503e9c12404532fb1ec95863"
			{signEvent}
		/>
	</div>
	<div class="user">
		<span>Illustration:</span>
		<a href="/npub1e09suzmq9mp6nt0ud9ttl03790qjx70wzwlc2pwwghcusvwju54qs0c800">@stok33</a>
		<ZapButton
			pubkey="cbcb0e0b602ec3a9adfc6956bfbe3e2bc12379ee13bf8505ce45f1c831d2e52a"
			{signEvent}
		/>
	</div>
	<div>
		Cat avatars by
		<a href="https://www.peppercarrot.com/extras/html/2016_cat-generator/README.php"
			>David Revoy</a
		>
		(<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, resized)
	</div>
	<div>
		<span>Build:</span>
		{#if gitSha}
			<a
				href={`https://github.com/SnowCait/nostter/commit/${gitSha}`}
				target="_blank"
				rel="noopener noreferrer"
			>
				{gitSha.slice(0, 7)}
			</a>
		{:else}
			-
		{/if}
	</div>
	<img
		src="https://nostpic.com/media/83d52b4363d2d1bc5a098de7be67c120bfb7c0cee8efefd8eb6e42372af24689/2d4a1909792c29dbecb225735d9509161bb0eeae1ce943f10c56e0b27ae30829.webp"
		alt=""
	/>
</section>

<h2>{$_('about.others')}</h2>
<section class="page-section">
	<div>
		<a href="/qrcode">{$_('qrcode.scan')}</a>
	</div>
</section>

<style>
	h2 {
		margin-top: 1rem;
	}

	div {
		margin-bottom: 1rem;
	}

	img {
		width: 50%;
		border: 1px solid lightgray;
		border-radius: 10px;
	}

	a {
		text-decoration: underline;
	}

	.user {
		display: flex;
		align-items: center;
	}

	.user * {
		margin-right: 0.2rem;
	}
</style>
