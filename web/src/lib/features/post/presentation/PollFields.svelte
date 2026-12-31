<script lang="ts">
	import IconPlus from '@tabler/icons-svelte-runes/icons/plus';
	import IconX from '@tabler/icons-svelte-runes/icons/x';
	import { _ } from 'svelte-i18n';
	import type { PollDraft } from '../domain/poll-draft';

	interface Props {
		draft: PollDraft;
		disabled: boolean;
		onRemove: () => void;
	}

	let { draft = $bindable(), disabled, onRemove }: Props = $props();
</script>

<fieldset class="poll-fields" aria-label={$_('poll.create.title')} {disabled}>
	{#each draft.options as option, index (index)}
		<div class="option" class:removable={draft.options.length > 2}>
			<input
				type="text"
				aria-label={$_('poll.create.option', { values: { number: index + 1 } })}
				placeholder={$_('poll.create.option', { values: { number: index + 1 } })}
				value={option}
				oninput={(e) => (draft.options[index] = e.currentTarget.value)}
				required
			/>
			{#if draft.options.length > 2}
				<button
					type="button"
					class="clear option-button"
					aria-label={$_('poll.create.remove_option', { values: { number: index + 1 } })}
					title={$_('poll.create.remove_option', { values: { number: index + 1 } })}
					onclick={() => draft.options.splice(index, 1)}
				>
					<IconX size="20" />
				</button>
			{/if}
			{#if index === draft.options.length - 1}
				<button
					type="button"
					class="clear option-button"
					aria-label={$_('poll.create.add_option')}
					title={$_('poll.create.add_option')}
					onclick={() => draft.options.push('')}
				>
					<IconPlus size="20" />
				</button>
			{/if}
		</div>
	{/each}
	<label class="multiple-choice">
		<input
			type="checkbox"
			checked={draft.type === 'multiplechoice'}
			onchange={(event) =>
				(draft.type = event.currentTarget.checked ? 'multiplechoice' : 'singlechoice')}
		/>
		<span>{$_('poll.create.allow_multiple')}</span>
	</label>
	<div>
		<span>{$_('poll.create.duration')}</span>
		<div class="duration">
			<label>
				<span>{$_('poll.create.days')}</span>
				<input type="number" min="0" step="1" bind:value={draft.days} />
			</label>
			<label>
				<span>{$_('poll.create.hours')}</span>
				<input type="number" min="0" step="1" bind:value={draft.hours} />
			</label>
			<label>
				<span>{$_('poll.create.minutes')}</span>
				<input type="number" min="0" step="1" bind:value={draft.minutes} />
			</label>
		</div>
	</div>
	<button type="button" class="clear remove-poll" onclick={onRemove}>
		{$_('poll.create.remove')}
	</button>
</fieldset>

<style>
	fieldset {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
		margin: 0.5rem 1rem;
		padding: 0.75rem;
		border: var(--default-border);
		border-radius: var(--radius);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
	}
	.option {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 36px;
		align-items: center;
		gap: 0.5rem;
	}
	.option.removable {
		grid-template-columns: minmax(0, 1fr) 36px 36px;
	}
	input[type='text'],
	input[type='number'] {
		width: 100%;
		min-width: 0;
	}
	.multiple-choice {
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
	}
	.option-button {
		width: 36px;
		height: 36px;
		color: var(--accent);
	}
	.duration {
		display: grid;
		margin-top: 0.25rem;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.5rem;
	}
	.remove-poll {
		width: 100%;
		padding-top: 0.5rem;
		border-top: var(--default-border);
		border-radius: 0;
		color: var(--foreground);
	}
</style>
