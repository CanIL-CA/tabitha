<script lang="ts">
	import Icon from '@iconify/svelte'
	import HowToForm from '#lib/how_to/HowToForm.svelte'
	import HowToChangeData from '#lib/how_to/HowToChangeData.svelte'
	import { format_how_to_term } from '#lib/how_to/how_to.js'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<article class="card bg-base-200 mx-auto w-[80%]">
	<div class="card-body">
		<h1 class="card-title">Edit how-to entry for {format_how_to_term(data.fields)}</h1>

		{#if data.pending_changes.length > 0}
			<section role="alert" class="alert alert-warning alert-soft flex flex-col items-start gap-2">
				<div class="flex items-center gap-2">
					<Icon icon="mdi:alert-outline" class="h-5 w-5" />
					<span>This entry already has suggested changes waiting for approval. Check your edit doesn't conflict with them.</span>
				</div>
				{#each data.pending_changes as change (change.id)}
					<div class="pl-7">
						<HowToChangeData {change} />
					</div>
				{/each}
			</section>
		{/if}

		<HowToForm fields={data.fields} id={data.id} term_locked />
	</div>
</article>
