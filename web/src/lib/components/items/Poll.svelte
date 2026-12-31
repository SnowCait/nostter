<script lang="ts">
	import { isPublicRelayUrl } from '@nostter/nostr-kit';
	import type { Item } from '$lib/Items';
	import { _ } from 'svelte-i18n';
	import Content from '../Content.svelte';
	import EventMetadata from '../EventMetadata.svelte';
	import { toArray } from 'rxjs';
	import { requestEvents } from '$lib/nostr/relay/event-operations';
	import { countPollResults, pollResponseFilter } from '$lib/nostr/protocol/nip88';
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
	let failed = $state(false);

	$effect(() => {
		if (!showResults) {
			results = undefined;
			return;
		}
		results = undefined;
		failed = relays.length === 0;
		if (relays.length === 0) {
			return;
		}
		const poll = item.event;
		const subscription = requestEvents([pollResponseFilter(poll)], { relays })
			.pipe(toArray())
			.subscribe({
				next: (events) => (results = countPollResults(poll, events)),
				error: () => (failed = true)
			});
		return () => subscription.unsubscribe();
	});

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
				<div>
					{#each optionTags as [, id, label]}
						<div class:with-results={showResults && results !== undefined}>
							<label>
								{#if type === 'multiplechoice'}
									<input type="checkbox" bind:group={selected} value={id} />
								{:else}
									<input type="radio" bind:group={selected} value={id} />
								{/if}
								<span>{label}</span>
							</label>
							{#if showResults && results !== undefined}
								<span class="vote-count"
									>{$_('poll.results.votes', {
										values: { count: results.get(id) ?? 0 }
									})}</span
								>
							{/if}
						</div>
					{/each}
				</div>
				<div>
					<input type="submit" value={$_('poll.vote')} disabled={!votable} />
					{#if endsAt}
						<span>
							{$_('poll.ends_at').replace(
								'%s',
								new Date(Number(endsAt) * 1000).toLocaleString()
							)}
						</span>
					{/if}
				</div>
				<div>
					<button
						type="button"
						class="clear result-link"
						aria-expanded={showResults}
						onclick={() => (showResults = !showResults)}
					>
						{$_(showResults ? 'poll.results.hide' : 'poll.result')}
					</button>
					{#if showResults}
						{#if failed}
							<p role="alert">{$_('poll.results.unavailable')}</p>
						{:else if results === undefined}
							<p role="status">{$_('poll.results.loading')}</p>
						{/if}
					{/if}
				</div>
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

	form > div {
		margin: 0.5rem;
	}

	.with-results {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.with-results label {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.vote-count {
		flex-shrink: 0;
		color: var(--accent-gray);
		font-size: 0.875rem;
	}

	.result-link {
		color: var(--accent-gray);
		text-decoration: underline;
	}

	.result-link:hover {
		color: var(--accent);
	}

	input[type='submit']:disabled {
		opacity: 50%;
	}
</style>
