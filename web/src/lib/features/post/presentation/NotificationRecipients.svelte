<script lang="ts">
	import { Collapsible } from 'bits-ui';
	import IconBell from '@tabler/icons-svelte-runes/icons/bell';
	import IconChevronDown from '@tabler/icons-svelte-runes/icons/chevron-down';
	import { _ } from 'svelte-i18n';
	import OnelineProfile from '$lib/components/profile/OnelineProfile.svelte';
	import type { createNotificationRecipients } from '../application/notification-recipients.svelte';

	let {
		selection,
		disabled = false
	}: {
		selection: ReturnType<typeof createNotificationRecipients>;
		disabled?: boolean;
	} = $props();
	let selectedCount = $derived(selection.recipients.filter(({ selected }) => selected).length);
</script>

{#if selection.recipients.length > 0}
	<Collapsible.Root class="notification-recipients" bind:open={selection.open}>
		<Collapsible.Trigger class="clear recipient-header" {disabled}>
			<IconBell size={18} />
			<span>{$_('editor.notification_recipients.title')}</span>
			<span>
				{$_('editor.notification_recipients.count', {
					values: {
						selected: selectedCount,
						total: selection.recipients.length
					}
				})}
			</span>
			<IconChevronDown size={18} class={selection.open ? 'expanded' : ''} />
		</Collapsible.Trigger>
		<Collapsible.Content class="recipient-list">
			{#each selection.recipients as recipient (recipient.pubkey)}
				<label>
					<input
						type="checkbox"
						checked={recipient.selected}
						disabled={disabled || recipient.required}
						title={recipient.required
							? $_('editor.notification_recipients.reply_author')
							: undefined}
						onchange={(event) =>
							selection.select(recipient.pubkey, event.currentTarget.checked)}
					/>
					<OnelineProfile pubkey={recipient.pubkey} />
				</label>
			{/each}
		</Collapsible.Content>
	</Collapsible.Root>
{/if}

<style>
	:global(.notification-recipients) {
		border: var(--default-border);
		border-radius: var(--radius);
		margin-bottom: 0.5rem;
		overflow: hidden;
	}

	:global(button.clear.recipient-header) {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0.5rem;
		color: var(--accent-gray);
		text-align: left;
	}

	:global(button.recipient-header:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}

	:global(.recipient-header > :last-child) {
		margin-left: auto;
	}

	:global(.recipient-header > .expanded) {
		transform: rotate(180deg);
	}

	:global(.recipient-list) {
		border-top: var(--default-border);
		max-height: 12rem;
		overflow-y: auto;
	}

	label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.5rem;
		min-width: 0;
		cursor: pointer;
	}

	label + label {
		border-top: var(--default-border);
	}

	label:has(input:disabled),
	label input:disabled + :global(span) {
		cursor: default;
	}

	input {
		flex-shrink: 0;
	}
</style>
