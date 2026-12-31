<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { _ } from 'svelte-i18n';
	import IconX from '@tabler/icons-svelte-runes/icons/x';
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		children: Snippet;
	}

	let { title, children }: Props = $props();
</script>

<Dialog.Portal>
	<Dialog.Overlay class="thread-activity-overlay" />
	<Dialog.Content class="thread-activity-dialog card" aria-describedby={undefined}>
		<div class="dialog-heading">
			<Dialog.Title level={2} class="activity-title">{title}</Dialog.Title>
			<Dialog.Close class="clear activity-close" aria-label={$_('thread.activity.close')}>
				<IconX size={20} />
			</Dialog.Close>
		</div>
		<div class="dialog-body">
			{@render children()}
		</div>
	</Dialog.Content>
</Dialog.Portal>

<style>
	:global(.thread-activity-overlay) {
		position: fixed;
		inset: 0;
		z-index: 1000;
		background: rgb(0 0 0 / 45%);
	}
	:global(.thread-activity-dialog) {
		position: fixed;
		inset: 50% auto auto 50%;
		transform: translate(-50%, -50%);
		z-index: 1001;
		width: min(30rem, calc(100% - 2rem));
		max-height: min(80dvh, 40rem);
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
	}
	.dialog-heading {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 1rem;
		padding-bottom: 0.75rem;
		border-bottom: var(--default-border);
	}
	.dialog-heading :global(.activity-title) {
		min-width: 0;
		flex: 1;
		font-size: 1rem;
		font-weight: 600;
		line-height: 1.4;
	}
	.dialog-heading :global(.activity-close) {
		flex-shrink: 0;
		width: 2rem;
		height: 2rem;
		display: grid;
		place-items: center;
		color: var(--accent-gray);
	}
	.dialog-body {
		min-height: 0;
		overflow-y: auto;
	}
</style>
