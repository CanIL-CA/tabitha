<script lang="ts">
	import { get_ontology_senses } from '#lib/data/ontology_senses_context.svelte.js'
	import HoverPopup from './HoverPopup.svelte'
	import type { ConceptKey } from '@tabitha/types'
	import { Level } from '@tabitha/ui'

	let { data }: { data: ConceptKey } = $props()

	const ontology_senses = get_ontology_senses()

	let ontology_data = $derived(ontology_senses.sense_of(data))
</script>

<HoverPopup>
	{#snippet button_content()}
		{#if data.sense === 'A'}
			{data.stem}
		{:else}
			{data.stem}-{data.sense}
		{/if}
	{/snippet}
	{#snippet dropdown_content()}
		{@const { level, gloss } = ontology_data}
		<div class="text-base-content">
			<p>
				<Level {level} size="sm" />
				<span>{gloss}</span>
			</p>
		</div>
	{/snippet}
</HoverPopup>
