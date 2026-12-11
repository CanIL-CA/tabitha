<script lang="ts">
	import ConceptKey from './ConceptKey.svelte'
	import { Level } from '@tabitha/ui'
	import Occurrences from './Occurrences.svelte'
	import PendingChange from '#lib/changes/PendingChange.svelte'
	import type { Concept } from '#lib/types.js'

	let { concept }: { concept: Concept } = $props()

	let pending_change = $derived(concept.pending_changes.find(change => change.data.level))
</script>

<div class="prose max-w-none">
	<ConceptKey {concept} />
</div>

<aside class="flex flex-col items-center gap-1 self-start">
	<div class="flex flex-row items-center gap-1">
		<Level level={concept.level} size="lg" include_tooltip />
		{#if pending_change}
			<PendingChange change={pending_change}>
				<Level level={pending_change.data.level!.value} size="lg" include_tooltip />
			</PendingChange>
		{/if}
	</div>

	<Occurrences {concept} />
</aside>
