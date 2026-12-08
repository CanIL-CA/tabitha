<script lang="ts">
	import HowToForm from '#lib/how_to/HowToForm.svelte'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<article class="card bg-base-200 mx-auto w-[80%]">
	<div class="card-body">
		<h1 class="card-title">New how-to entry</h1>
		<p class="text-sm">A suggestion for how to express a term, often one that isn't in the Ontology.</p>

		<HowToForm fields={data.fields} />
	</div>
</article>
