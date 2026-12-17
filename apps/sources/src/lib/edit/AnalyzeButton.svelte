<script lang="ts">
	import Icon from '@iconify/svelte'
	import { get_edit_history } from '#lib/edit/history.svelte.js'
	import { get_ontology_senses } from '#lib/data/ontology_senses_context.svelte.js'
	import type { Phase1 } from '#lib/edit/phase1.svelte.js'

	let { phase1 }: { phase1: Phase1 } = $props()

	const edit_history = get_edit_history()
	const senses = get_ontology_senses()

	async function analyze_text() {
		if (edit_history().current.source_entities.length) {
			if (!confirm('Are you sure you want to re-analyze this verse? The current encoding will get wiped out.')) {
				return
			}
		}

		const analyze_result = await phase1.analyze()

		if (analyze_result.status === 'error') {
			return
		}

		senses.remember(analyze_result.ontology_results)
		edit_history().record({ action: 'analyze', ids_before: [] })
		edit_history().current = { source_entities: analyze_result.source_entities }
	}
</script>

<button
	type="submit"
	onclick={analyze_text}
	disabled={phase1.analyzing}
	class="btn btn-sm btn-secondary min-w-30"
>
	Analyze
	{#if phase1.analyzing}
		<Icon icon="line-md:loading-twotone-loop" class="h-5 w-5" />
	{:else}
		<Icon icon="mdi:magnify" class="h-5 w-5" />
	{/if}
</button>
