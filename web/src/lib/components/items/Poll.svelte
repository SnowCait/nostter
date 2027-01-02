<script lang="ts">
	import { isPublicRelayUrl } from '@nostter/nostr-kit';
	import type { Item } from '$lib/Items';
	import { _ } from 'svelte-i18n';
	import Content from '../Content.svelte';
	import EventMetadata from '../EventMetadata.svelte';
	import Loading from '../Loading.svelte';
	import { finalize, type Subscription } from 'rxjs';
	import { onDestroy } from 'svelte';
	import { requestEvents } from '$lib/nostr/relay/event-operations';
	import { createPollResultCounter, pollResponseFilter } from '$lib/nostr/protocol/nip88';
	import { vote } from '$lib/Poll';

	interface Props {
		item: Item;
		createdAtFormat?: 'auto' | 'time';
		full?: boolean;
	}

	let { item, createdAtFormat = 'auto', full = false }: Props = $props();

	let optionTags = $derived(item.event.tags.filter(([tagName]) => tagName === 'option'));
	let relays = $derived(
		item.event.tags
			.filter(([tagName]) => tagName === 'relay')
			.map(([, tagContent]) => tagContent)
			.filter(isPublicRelayUrl)
	);
	let type = $derived(
		item.event.tags
			.filter(([tagName]) => tagName === 'polltype')
			.at(0)
			?.at(1) ?? 'singlechoice'
	);
	let endsAt = $derived(
		item.event.tags
			.filter(([tagName]) => tagName === 'endsAt')
			.at(0)
			?.at(1)
	);

	let selected: string | string[] | undefined = $state();
	let voted = $state(false);
	let optionIds = $derived(!selected ? [] : Array.isArray(selected) ? selected : [selected]);
	let ended = $derived(
		endsAt === undefined || Date.now() > new Date(Number(endsAt) * 1000).getTime()
	);
	let votable = $derived(!ended && optionIds.length > 0 && !voted);

	let showResults = $state(false);
	let results = $state<Map<string, number>>();
	let pendingResults = $state<Map<string, number>>();
	let displayedResults = $derived(pendingResults ?? results);
	let totalVotes = $derived(
		Array.from(displayedResults?.values() ?? []).reduce((total, count) => total + count, 0)
	);
	let loading = $state(false);
	let failed = $state(false);
	let subscription: Subscription | undefined;

	onDestroy(() => subscription?.unsubscribe());

	function loadResults(): void {
		failed = relays.length === 0;
		if (relays.length === 0) {
			return;
		}
		loading = true;
		const poll = item.event;
		const counter = createPollResultCounter(poll);
		subscription = requestEvents([pollResponseFilter(poll)], { relays })
			.pipe(
				finalize(() => {
					loading = false;
					pendingResults = undefined;
				})
			)
			.subscribe({
				next: (event) => {
					counter.add(event);
					pendingResults = counter.counts;
				},
				complete: () => (results = counter.counts),
				error: () => (failed = true)
			});
	}

	function toggleResults(): void {
		showResults = !showResults;
		if (!showResults) {
			subscription?.unsubscribe();
		} else if (results === undefined) {
			loadResults();
		}
	}

	function onSubmit(e: SubmitEvent): void {
		e.preventDefault();

		if (!votable) {
			return;
		}

		voted = true; // Simplified version
		vote(item.event.id, optionIds, relays);
	}
</script>

<EventMetadata {item} {createdAtFormat} {full}>
	{#snippet content()}
		<section>
			<div class="content">
				<Content content={item.event.content} tags={item.event.tags} />
			</div>
			<form onsubmit={onSubmit}>
				<div class="poll-options">
					{#each optionTags as [, id, label]}
						{@const count = displayedResults?.get(id) ?? 0}
						<div class="poll-option">
							<label>
								{#if type === 'multiplechoice'}
									<input type="checkbox" bind:group={selected} value={id} />
								{:else}
									<input type="radio" bind:group={selected} value={id} />
								{/if}
								<span>{label}</span>
							</label>
							{#if showResults && displayedResults !== undefined}
								<span class="vote-count">
									{$_('poll.results.votes', {
										values: { count }
									})}
								</span>
								<div
									class="vote-bar"
									aria-hidden="true"
									style:--vote-share={totalVotes > 0
										? `${(count / totalVotes) * 100}%`
										: '0%'}
								></div>
							{/if}
						</div>
					{/each}
				</div>
				<div>
					<input type="submit" value={$_('poll.vote')} disabled={!votable} />
				</div>
				<div class="poll-footer">
					{#if endsAt}
						<span>
							{$_('poll.ends_at').replace(
								'%s',
								new Date(Number(endsAt) * 1000).toLocaleString(undefined, {
									year: 'numeric',
									month: 'numeric',
									day: 'numeric',
									hour: 'numeric',
									minute: '2-digit'
								})
							)}
						</span>
					{/if}
					<div class="result-actions">
						<button
							type="button"
							class="clear result-link"
							aria-expanded={showResults}
							onclick={toggleResults}
						>
							{$_(showResults ? 'poll.results.hide' : 'poll.result')}
						</button>
						{#if showResults}
							<button
								type="button"
								class="clear result-link"
								onclick={loadResults}
								disabled={loading}
							>
								{$_('poll.results.refresh')}
							</button>
						{/if}
					</div>
				</div>
				{#if showResults}
					{#if failed}
						<p role="alert">{$_('poll.results.unavailable')}</p>
					{:else if loading}
						<div role="status" aria-label={$_('poll.results.loading')}>
							<Loading />
						</div>
					{/if}
				{/if}
			</form>
		</section>
	{/snippet}
</EventMetadata>

<style>
	.content,
	label {
		font-size: calc(15px * var(--content-font-scale));
	}

	.content {
		--applied-content-font-scale: var(--content-font-scale);
	}

	form {
		display: grid;
		gap: 0.75rem;
		margin: 0.5rem;
	}

	.poll-options {
		display: grid;
		gap: 0.25rem;
	}

	.poll-option {
		display: grid;
		grid-template-columns: minmax(0, max-content) 1fr;
		align-items: baseline;
		gap: 0.25rem 0.5rem;
		padding: 0.25rem 0.5rem;
	}

	.vote-bar {
		grid-column: 1 / -1;
		height: 0.375rem;
		border-radius: 0.25rem;
		background: linear-gradient(
			to right,
			color-mix(in srgb, var(--foreground) 35%, var(--accent-surface-low)) var(--vote-share),
			var(--accent-surface-low) var(--vote-share)
		);
	}

	.poll-option label {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.poll-option input {
		margin-inline-end: 0.375rem;
	}

	.vote-count {
		justify-self: end;
		font-size: 0.875rem;
	}

	.poll-footer {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		align-items: baseline;
		gap: 0.5rem 1rem;
		padding-block-start: 0.75rem;
		border-top: var(--default-border);
		font-size: 0.875rem;
		color: var(--accent-gray);
	}

	.result-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		justify-content: flex-end;
		justify-self: end;
	}

	form > p {
		margin: 0;
	}

	.result-link {
		color: var(--accent-gray);
		text-decoration: underline;
	}

	.result-link:hover {
		color: var(--accent);
	}

	.result-link:disabled {
		opacity: 50%;
		cursor: default;
	}

	input[type='submit']:disabled {
		opacity: 50%;
	}
</style>
