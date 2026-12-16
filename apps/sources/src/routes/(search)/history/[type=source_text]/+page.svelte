<script lang="ts">
	import type { PageProps } from './$types'
	import { format_datetime, format_reference } from '@tabitha/domain/format'
	import MoreLink from '#lib/MoreLink.svelte'
	import ChangeLogFilters from '#lib/ChangeLogFilters.svelte'
	import { filter_change_batches } from '#lib/change_log_filters.js'
	
	const CHANGES_VISIBLE_BATCH_SIZE = 12

	let { data }: PageProps = $props()

	// svelte-ignore state_referenced_locally
	let filters = $state({ ...data.filters })
	let versions = $derived([...new Set(data.batches.flatMap(({ version }) => version ? [version] : []))])
	let change_batches = $derived(filter_change_batches({ batches: data.batches, ...filters }))

	let visible_count = $state(CHANGES_VISIBLE_BATCH_SIZE)
	let visible_changes = $derived(change_batches.slice(0, visible_count))

	function reset_visible_count() {
		visible_count = CHANGES_VISIBLE_BATCH_SIZE
	}
</script>

<div class="pt-2 w-full">
	<div class="prose">
		<h3>Changes - {data.source}</h3>
	</div>

	<p class="pb-2">
		Current version: <span class="font-mono opacity-75">{data.current_version}</span>
	</p>

	<ChangeLogFilters {versions} bind:filters onchange={reset_visible_count} />

	{#if change_batches.length > 0}
		<table class="table w-full">
			<thead>
				<tr>
					<th>Change</th>
					<th>Verses</th>
					<th>Applied</th>
				</tr>
			</thead>
			<tbody>
				{#each visible_changes as batch (batch.id)}
					<tr>
						<td>
							<div class="flex flex-col gap-0.5">
								<span class="font-semibold">{batch.name}</span>
								{#if batch.comment}
									<span class="text-xs opacity-75">{batch.comment}</span>
								{/if}
							</div>
						</td>
						<td>
							<div class="flex flex-wrap gap-x-2">
								{#each batch.references as reference (format_reference(reference))}
									{format_reference(reference)}
								{/each}
							</div>
						</td>
						<td>
							<div class="flex flex-col gap-0.5">
								<span class="whitespace-nowrap">{format_datetime({ date: batch.applied_date!, ...data })}</span>
								<span class="text-xs opacity-75 font-mono">{batch.version}</span>
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>

		{#if change_batches.length > visible_count}
			<MoreLink remaining={change_batches.length - visible_count} onclick={() => visible_count += CHANGES_VISIBLE_BATCH_SIZE} />
		{/if}
	{:else}
		No changes to show.
	{/if}
</div>