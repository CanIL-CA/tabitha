<script lang="ts">
	import type { ConceptKey } from '@tabitha/types'
	import { format_concept_sense } from '@tabitha/domain/ontology'
	import { ontology_search_url } from '@tabitha/domain/urls'

	let { data, ontology_base_url }: { data: ConceptKey, ontology_base_url: string } = $props()
	let concept = $derived(format_concept_sense(data))
</script>

<span class="text-sm tracking-tight">
	<a href={ontology_search_url({ base_url: ontology_base_url, q: concept })} target="_blank" class="link-hover not-prose">
		{concept}
	</a>
</span>
