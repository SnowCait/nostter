<script lang="ts">
	import { _ as translate } from 'svelte-i18n';
	import type { PollDraft } from '../domain/poll-draft';

	interface Props {
		draft: PollDraft;
		disabled: boolean;
	}

	let { draft = $bindable(), disabled }: Props = $props();
</script>

<fieldset class="poll-fields" {disabled}>
	<legend>{$translate('poll.create.title')}</legend>
	{#each draft.options as option, index (index)}
		<div class="option">
			<label>
				<span>{$translate('poll.create.option', { values: { number: index + 1 } })}</span>
				<input
					type="text"
					value={option}
					oninput={(e) => (draft.options[index] = e.currentTarget.value)}
					required
				/>
			</label>
			{#if draft.options.length > 2}
				<button
					type="button"
					title={$translate('poll.create.remove_option')}
					onclick={() => draft.options.splice(index, 1)}
				>
					{$translate('poll.create.remove_option')}
				</button>
			{/if}
		</div>
	{/each}
	<button type="button" onclick={() => draft.options.push('')}
		>{$translate('poll.create.add_option')}</button
	>
	<label>
		<span>{$translate('poll.create.type')}</span>
		<select bind:value={draft.type}>
			<option value="singlechoice">{$translate('poll.create.singlechoice')}</option>
			<option value="multiplechoice">{$translate('poll.create.multiplechoice')}</option>
		</select>
	</label>
	<label>
		<span>{$translate('poll.create.ends_at')}</span>
		<input type="datetime-local" bind:value={draft.endsAt} required />
	</label>
	<label>
		<span>{$translate('poll.create.relays')}</span>
		<textarea rows="3" bind:value={draft.relays} required></textarea>
	</label>
	<small>{$translate('poll.create.relays_hint')}</small>
</fieldset>

<style>
	fieldset {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
		margin: 0.5rem 1rem;
		padding: 0.75rem;
		border: var(--border);
		border-radius: var(--radius);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
	}
	.option {
		display: flex;
		align-items: flex-end;
		gap: 0.5rem;
	}
	.option label {
		flex: 1;
	}
	input,
	textarea,
	select {
		width: 100%;
		min-width: 0;
	}
	button {
		align-self: flex-start;
		padding: 0.25rem 0.5rem;
	}
	.option button {
		align-self: flex-end;
	}
</style>
