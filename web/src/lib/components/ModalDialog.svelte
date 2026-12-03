<script lang="ts">
	interface Props {
		open?: boolean;
		children?: import('svelte').Snippet;
		onclose?: () => void;
	}

	let { open = $bindable(false), children, onclose }: Props = $props();

	let dialog: HTMLDialogElement | undefined = $state();

	$effect(() => {
		if (open) {
			dialog?.showModal();
		} else {
			dialog?.close();
		}
	});

	function tryClose(e: MouseEvent): void {
		const element = (e.target as Element).closest('.dialog-content');
		console.debug('[dialog try close]', element, dialog);
		if (element === null && dialog !== undefined) {
			open = false;
		}
	}

	// For ESC
	function onClose(): void {
		console.debug('[dialog on close]');
		open = false;
		onclose?.();
	}
</script>

<dialog bind:this={dialog} class="card" onclick={tryClose} onclose={onClose}>
	<div class="dialog-content">
		{@render children?.()}
	</div>
</dialog>

<style>
	dialog {
		border: var(--default-border);
		border-radius: var(--radius);
		overflow-y: auto;
	}

	.dialog-content {
		margin: 0.5rem;
	}
</style>
