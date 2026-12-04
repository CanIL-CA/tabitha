<script lang="ts">
	import Icon from '@iconify/svelte'
	import type { ContextArguments, Reference, SourceStatus } from '@tabitha/types'

	type Props = {
		reference: Reference
		context: ContextArguments
		book_status: SourceStatus
	}

	let { reference, context, book_status }: Props = $props()

	let { id_primary, id_secondary, id_tertiary } = $derived(reference)
</script>

<section class="flex">
	<span class="min-w-1/6 w-1/6 flex-shrink-0 whitespace-nowrap">
		{id_primary} {id_secondary}:{id_tertiary}

		{#if book_status !== 'Ready to Translate'}
			<div class="dropdown dropdown-hover">
				<div role="button" class="-mb-1 text-warning">
					<Icon icon="mdi:alert-outline" class="h-5 w-5" />
				</div>
				<div class="dropdown-content bg-warning text-warning-content text-sm rounded-box z-raised p-2 shadow-sm">
					Source data for this book is still being reviewed, so this usage may not be accurate.
				</div>
			</div>
		{/if}
	</span>

	<aside class="flex flex-wrap gap-y-2">
		{#each Object.entries(context) as [key, value]}
			<span class="badge badge-info p-4 badge-outline ml-2">
				<em>{key}: </em>
				<strong class="ml-2 text-info font font-semibold">{value}</strong>
			</span>
		{/each}
	</aside>
</section>
