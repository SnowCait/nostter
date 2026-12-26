<script lang="ts">
	import { auth } from '$lib/auth.svelte';
	import { onMount } from 'svelte';
	import { readAloud } from '$lib/features/read-aloud/application/read-aloud.svelte';
	import { goto } from '$app/navigation';
	import { timeline } from '$lib/timelines/HomeTimeline';
	import { applyTimelieFilter } from '$lib/TimelineFilter';
	import { _ } from 'svelte-i18n';
	import { IconAdjustmentsHorizontal } from '@tabler/icons-svelte-runes';
	import { createCollapsible, melt } from '@melt-ui/svelte';
	import { slide } from 'svelte/transition';
	import TimelineFilter from '../preferences/TimelineFilter.svelte';
	import Timeline from '$lib/components/Timeline.svelte';
	import { developerMode } from '$lib/stores/Preference';
	import ConnectionStates from '$lib/components/ConnectionStates.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import NostterLogoIcon from '$lib/components/logo/NostterLogoIcon.svelte';

	const {
		elements: { root, content, trigger },
		states: { open }
	} = createCollapsible();

	let speechSupported = $state(false);
	onMount(() => {
		speechSupported = readAloud.supported;
	});

	let initialized = false;
	$effect(() => {
		if (!auth.isReady || initialized) {
			return;
		}
		initialized = true;
		if (!auth.isAuthenticated) {
			goto('/public');
			return;
		}

		applyTimelieFilter();
		timeline.older();
	});
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

{#snippet filterContent()}
	<div use:melt={$content} transition:slide class="filter">
		<section>
			<h2>{$_('preferences.timeline_filter.title')}</h2>
			<TimelineFilter />
		</section>

		<section>
			<label>
				<input
					type="checkbox"
					checked={readAloud.enabled}
					disabled={!speechSupported}
					onchange={(event) => readAloud.setEnabled(event.currentTarget.checked)}
				/>
				{$_('timeline.read_aloud')}
			</label>
		</section>

		{#if auth.isAuthenticated}
			<section>
				<h2>{$_('about.others')}</h2>
				<ul>
					<li><a href="/latest">{$_('pages.latest')}</a></li>
					<li><a href="/replay/home">{$_('replay.title')}</a></li>
				</ul>
			</section>
		{/if}

		{#if $developerMode}
			<section>
				<h2>{$_('relay.connection.states')}</h2>
				<ConnectionStates />
			</section>
		{/if}
	</div>
{/snippet}

<div use:melt={$root}>
	<PageHeader content={$open ? filterContent : undefined}>
		<span class="home-title">{$_('layout.header.home')}</span>
		<a
			class="mobile-logo logo-icon"
			href={auth.isAuthenticated ? '/home' : '/'}
			aria-label={$_('layout.header.home')}
		>
			<NostterLogoIcon />
		</a>
		{#snippet right()}
			<button
				class="clear options-button"
				use:melt={$trigger}
				aria-label={$_('preferences.timeline_filter.title')}
			>
				<IconAdjustmentsHorizontal />
			</button>
		{/snippet}
	</PageHeader>

	{#if auth.signer !== undefined && auth.followingPubkeys.length === 0}
		<section class="page-section follow-discovery" aria-labelledby="follow-discovery-title">
			<h2 id="follow-discovery-title">{$_('home.discovery.title')}</h2>
			<p>{$_('home.discovery.description')}</p>
			<a class="rounded-button primary" href="/public">{$_('home.discovery.link')}</a>
		</section>
	{/if}

	{#if auth.isReady}
		<Timeline {timeline} scrollToTopTarget="/home" />
	{/if}
</div>

<style>
	.mobile-logo {
		display: none;
	}

	.options-button {
		color: var(--foreground);
	}

	.follow-discovery {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.follow-discovery h2,
	.follow-discovery p {
		margin: 0;
	}

	.follow-discovery h2 {
		font-size: 1.2rem;
	}

	.filter {
		display: flex;
		flex-direction: column;
		margin: 0.5rem 0;
		padding-inline: 1rem;
		gap: 0.5rem;
	}

	.filter h2 {
		font-size: 1.2rem;
	}

	.filter ul {
		margin-left: 2rem;
	}

	@media screen and (max-width: 600px) {
		.home-title {
			display: none;
		}

		.mobile-logo {
			display: grid;
			place-items: center;
			margin-inline: auto;
			width: 44px;
			height: 44px;
			color: var(--accent);
		}

		.mobile-logo :global(svg) {
			width: 30px;
			height: 30px;
		}
	}
</style>
