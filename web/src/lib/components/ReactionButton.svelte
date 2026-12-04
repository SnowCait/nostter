<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { kinds as Kind } from 'nostr-tools';
	import type * as Nostr from 'nostr-typedef';
	import { reactionedEvents } from '$lib/author/Action';
	import { deleteReaction, sendReaction } from '$lib/author/Reaction';
	import { preferencesStore } from '$lib/Preferences';
	import { isAprilFool } from '$lib/Helper';
	import { createDropdownMenu, melt } from '@melt-ui/svelte';
	import ReactionIcon from './ReactionIcon.svelte';
	import { IconTrash } from '@tabler/icons-svelte-runes';
	import type { Signer } from '$lib/nostr/signing/signer';

	interface Props {
		event: Nostr.Event;
		iconSize: number;
		signEvent: Signer['signEvent'];
	}

	let { event, iconSize, signEvent }: Props = $props();

	const {
		elements: { menu, item, trigger, overlay, separator }
	} = createDropdownMenu({ preventScroll: false });

	let reactioned = $derived(
		$reactionedEvents.has(event.id) && $reactionedEvents.get(event.id)!.length > 0
	);

	async function onReaction(): Promise<void> {
		console.debug('[reaction]', event);

		await sendReaction(
			signEvent,
			event,
			$preferencesStore.reactionEmoji.content,
			$preferencesStore.reactionEmoji.url
		);
	}

	function onDelete(): void {
		console.debug('[reaction delete]', event);

		deleteReaction(signEvent, event);
	}
</script>

<div class="reaction">
	<button
		class="clear"
		class:paw-pad={$preferencesStore.reactionEmoji.content === '🐾'}
		class:star={$preferencesStore.reactionEmoji.content === '⭐'}
		class:reactioned
		class:hidden={event.kind === Kind.EncryptedDirectMessage}
		class:display-none={!reactioned}
		use:melt={$trigger}
		title={$_('actions.reaction.button')}
		aria-label={$_('actions.reaction.button')}
	>
		<ReactionIcon
			defaultReaction={$preferencesStore.reactionEmoji.content}
			reactioned={true}
			{isAprilFool}
			size={iconSize}
		/>
	</button>
	<button
		class="clear"
		class:paw-pad={$preferencesStore.reactionEmoji.content === '🐾'}
		class:star={$preferencesStore.reactionEmoji.content === '⭐'}
		class:reactioned
		class:hidden={event.kind === Kind.EncryptedDirectMessage}
		class:display-none={reactioned}
		onclick={onReaction}
		title={$_('actions.reaction.button')}
		aria-label={$_('actions.reaction.button')}
	>
		<ReactionIcon
			defaultReaction={$preferencesStore.reactionEmoji.content}
			reactioned={false}
			{isAprilFool}
			size={iconSize}
		/>
	</button>
	<div use:melt={$overlay} class="overlay" class:display-none={!reactioned}></div>
	<div use:melt={$menu} class="menu" class:display-none={!reactioned}>
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div use:melt={$item} onclick={onReaction} class="item">
			<div class="icon">
				<ReactionIcon
					defaultReaction={$preferencesStore.reactionEmoji.content}
					reactioned={false}
					{isAprilFool}
					size={iconSize}
				/>
			</div>
			<div>{$_('actions.reaction.again')}</div>
		</div>
		<div use:melt={$separator} class="separator"></div>
		<div class="text">{$_('menu.caution')}</div>
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div use:melt={$item} onclick={onDelete} class="item">
			<div class="icon"><IconTrash size={iconSize} /></div>
			<div>{$_('actions.reaction.undo')}</div>
		</div>
	</div>
</div>

<style>
	.reaction {
		display: flex;
		align-items: center;
	}

	.hidden {
		visibility: hidden;
	}

	.display-none {
		display: none;
	}

	button {
		color: var(--accent-gray);
	}

	button.reactioned {
		color: var(--pink);
	}

	button.paw-pad.reactioned {
		color: var(--orange);
	}

	button.star.reactioned {
		color: var(--gold);
	}
</style>
