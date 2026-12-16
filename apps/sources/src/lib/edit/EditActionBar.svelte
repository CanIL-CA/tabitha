<script lang="ts">
	import { Header, Settings } from '#lib/index.js'
	import Navigation from '#lib/Navigation.svelte'
	import AnalyzeButton from '#lib/edit/AnalyzeButton.svelte'
	import SaveButton from './SaveButton.svelte'
	import HistoryActions from '#lib/edit/HistoryActions.svelte'
	import EncodedTextButton from '#lib/edit/EncodedTextButton.svelte'
	import type { Phase1 } from '#lib/edit/phase1.svelte.js'
	import type { Validation } from '#lib/edit/validation.svelte.js'
	import type { NavData } from '#lib/types.js'

	type Props = {
		nav_data: NavData
		phase1: Phase1
		validation: Validation
	}
	let { nav_data, phase1, validation }: Props = $props()
</script>

<div class="sticky top-0 z-sticky bg-base-100">
	<Header>
		<div class="flex flex-wrap gap-4 ml-4">
			<Navigation {nav_data} for_edit={true} size="sm" />

			{#if phase1.allow_analyze}
				<AnalyzeButton {phase1} />
			{/if}

			<SaveButton reference={nav_data.current} {phase1} {validation} />

			<HistoryActions {phase1} />

			<EncodedTextButton />

			<Settings />
		</div>
	</Header>

	<div class="divider my-0 mx-8"></div>
</div>
