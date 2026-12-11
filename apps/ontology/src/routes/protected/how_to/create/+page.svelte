<script lang="ts">
	import HowToForm from '#lib/how_to/HowToForm.svelte'
	import { format_concept } from '#lib/format.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<article class="card bg-base-200 mx-auto w-[80%]">
	<div class="card-body">
		<h1 class="card-title">
			New how-to entry for {data.term_locked ? format_concept(data.fields) : 'an unused term'}
		</h1>

		<HowToForm fields={data.fields} term_locked={data.term_locked} />
	</div>
</article>
