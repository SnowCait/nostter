<script lang="ts">
	import { _ } from 'svelte-i18n';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import QrCodeScanner from '$lib/components/QRCodeScanner.svelte';
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<PageHeader>{$_('qrcode.scan')}</PageHeader>
<QrCodeScanner />
