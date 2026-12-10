<script lang="ts">
	import { auth } from '$lib/auth.svelte';
	import { resolveLandingPath } from '$lib/post-login-navigation';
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

	let initialized = false;
	$effect(() => {
		if (!auth.isReady || initialized) {
			return;
		}
		initialized = true;
		if (resolveLandingPath() === '/public') {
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

<div use:melt={$root}>
	<PageHeader>
		<span class="home-title">{$_('layout.header.home')}</span>
		<a
			class="mobile-logo logo-icon"
			href={auth.pubkey === undefined
				? '/'
				: auth.followees.filter((x) => x !== auth.pubkey).length > 0
					? '/home'
					: '/public'}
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
	{#if $open}
		<div use:melt={$content} transition:slide class="filter">
			<section>
				<h2>{$_('preferences.timeline_filter.title')}</h2>
				<TimelineFilter />
			</section>

			{#if auth.isAuthenticated}
				<section>
					<h2>{$_('about.others')}</h2>
					<ul>
						<li>
							<a href="/latest">{$_('pages.latest')}</a>
						</li>
						<li>
							<a href="/replay/home">{$_('replay.title')}</a>
						</li>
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
	{/if}
</div>

{#if auth.isReady}
	<div class="timeline">
		<Timeline {timeline} scrollToTopTarget="/home" />
	</div>
{/if}

<style>
	.mobile-logo {
		display: none;
	}

	.options-button {
		background: initial;
		color: var(--foreground);
		height: 2rem;
		width: 2rem;
		font-size: 0;
	}

	.filter {
		display: flex;
		flex-direction: column;
		margin: 0.5rem 0;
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
			display: block;
			position: absolute;
			left: 50%;
			top: 50%;
			translate: -50% -50%;
			width: 30px;
			height: 30px;
			color: var(--accent);
		}
	}
</style>
