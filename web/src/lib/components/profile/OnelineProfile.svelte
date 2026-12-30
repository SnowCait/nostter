<script lang="ts">
	import ProfileIcon from './ProfileIcon.svelte';
	import ProfileName from './ProfileName.svelte';

	interface Props {
		pubkey: string;
	}

	let { pubkey }: Props = $props();
</script>

<span class="profile">
	<ProfileIcon {pubkey} width="1.2rem" height="1.2rem" />
	<ProfileName {pubkey} />
</span>

<style>
	.profile {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		max-width: 100%;
		vertical-align: text-bottom;
	}

	.profile > :global(img),
	.profile > :global(canvas) {
		flex-shrink: 0;
	}
</style>
