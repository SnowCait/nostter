<script lang="ts">
	import { Dialog, DropdownMenu } from 'bits-ui';
	import IconDotsVertical from '@tabler/icons-svelte-runes/icons/dots-vertical';
	import { _ } from 'svelte-i18n';
	import { remoteSigner } from '$lib/features/remote-signer/application/remote-signer-runtime.svelte';

	let { pubkey, name, label }: { pubkey: string; name: string; label?: string } = $props();
	let trigger = $state<HTMLButtonElement | null>(null);
	let open = $state(false);
	let draft = $state('');
	let saving = $state(false);
	let failed = $state(false);

	function edit() {
		draft = label ?? '';
		failed = false;
		open = true;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (saving) {
			return;
		}
		saving = true;
		failed = false;
		try {
			await remoteSigner.setLabel(pubkey, draft);
			open = false;
		} catch {
			failed = true;
		} finally {
			saving = false;
		}
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		bind:ref={trigger}
		class="client-menu-trigger"
		aria-label={$_('remote-signer-service.client-actions', { values: { name: label ?? name } })}
	>
		<IconDotsVertical size={20} aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			class="card remote-client-menu"
			align="end"
			sideOffset={4}
			onCloseAutoFocus={(event) => {
				if (open) {
					event.preventDefault();
				}
			}}
		>
			<DropdownMenu.Item onSelect={edit}
				>{$_('remote-signer-service.edit-label')}</DropdownMenu.Item
			>
			<DropdownMenu.Item onSelect={() => remoteSigner.revoke(pubkey)}>
				{$_('remote-signer-service.revoke')}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="remote-client-overlay" />
		<Dialog.Content
			class="card remote-client-dialog"
			aria-describedby={undefined}
			escapeKeydownBehavior={saving ? 'ignore' : 'close'}
			interactOutsideBehavior={saving ? 'ignore' : 'close'}
			onCloseAutoFocus={(event) => {
				event.preventDefault();
				trigger?.focus();
			}}
		>
			<Dialog.Title level={2}>{$_('remote-signer-service.edit-label')}</Dialog.Title>
			<form onsubmit={save}>
				<label>
					{$_('remote-signer-service.label')}
					<input type="text" bind:value={draft} readonly={saving} />
				</label>
				{#if failed}<p role="alert">{$_('remote-signer-service.label-save-failed')}</p>{/if}
				<div class="actions">
					<Dialog.Close type="button" class="button-outlined" disabled={saving}>
						{$_('cancel')}
					</Dialog.Close>
					<button type="submit" disabled={saving}
						>{$_('remote-signer-service.save-label')}</button
					>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	:global(.client-menu-trigger) {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--accent-gray);
	}
	:global(.client-menu-trigger:focus-visible) {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
	:global(.remote-client-menu) {
		z-index: 1000;
		padding: 0.25rem;
	}
	:global(.remote-client-menu [role='menuitem']) {
		padding: 0.5rem 0.75rem;
		cursor: pointer;
		border-radius: var(--radius);
	}
	:global(.remote-client-menu [data-highlighted]) {
		background: var(--hover-background-color);
	}
	:global(.remote-client-overlay) {
		position: fixed;
		inset: 0;
		z-index: 1000;
		background: rgb(0 0 0 / 45%);
	}
	:global(.remote-client-dialog) {
		position: fixed;
		inset: 50% auto auto 50%;
		transform: translate(-50%, -50%);
		z-index: 1001;
		width: min(24rem, calc(100% - 2rem));
	}
	label {
		display: grid;
		gap: 0.25rem;
		margin-block: 1rem;
	}
	input {
		min-width: 0;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
