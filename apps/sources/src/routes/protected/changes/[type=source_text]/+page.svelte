<script lang="ts">
	import type { PageProps } from './$types'
	import { page } from '$app/state'
	import { Header, Footer } from '#lib/index.js'
	import ChangeDiff from '#lib/ChangeDiff.svelte'
	import { load_change_diff, type ChangeDiffResult } from '#lib/data/change_diff.js'
	import type { Reference } from '@tabitha/types'
	import { format_reference, format_datetime } from '@tabitha/domain/format'

	let { data }: PageProps = $props()

	let open_diff = $state<{ batch_name: string, reference: Reference, result: ChangeDiffResult | null } | null>(null)

	function close_diff() {
		open_diff = null
	}

	async function show_diff({ reference, batch }: { reference: Reference, batch: { id: number, name: string } }) {
		open_diff = { batch_name: batch.name, reference, result: null }
		const result = await load_change_diff({ reference, batch_id: batch.id })
		open_diff = { batch_name: batch.name, reference, result }
	}
</script>

<Header />

<main class="mx-8 mt-8">
	<div class="prose">
		<h3>Changes — {page.params.type}</h3>
	</div>

	{#if data.batches.length > 0}
		<table class="table w-full">
			<thead>
				<tr>
					<th>Change</th>
					<th>Verses</th>
					<th>Saved by</th>
					<th>Approved</th>
					<th>Applied</th>
					<th>Version</th>
				</tr>
			</thead>
			<tbody>
			{#each data.batches as batch (batch.id)}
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
								<button
									type="button"
									onclick={() => show_diff({ reference, batch })}
									class="link link-hover"
								>
									{format_reference(reference)}
								</button>
							{/each}
						</div>
					</td>
					<td>
						<span class="text-xs opacity-75 font-mono">{batch.user.name}</span>
					</td>
					<td>
						{#if batch.approved_by && batch.approved_date}
							<div class="flex flex-col gap-0.5">
								<span>{format_datetime({ date: batch.approved_date, ...data })}</span>
								<span class="text-xs opacity-75 font-mono">{batch.approved_by.name}</span>
							</div>
						{:else}
							Awaiting approval
						{/if}
					</td>
					<td>
						{#if batch.applied_date}
							{format_datetime({ date: batch.applied_date, ...data })}
						{:else if batch.version === 'Failed'}
							<span class="badge badge-error badge-soft">Failed</span>
						{:else if batch.approved_by}
							Pending
						{/if}
					</td>
					<td>
						{batch.applied_date ? batch.version : ''}
					</td>
				</tr>
			{/each}
			</tbody>
		</table>
	{:else}
		No changes to show.
	{/if}
</main>

{#if open_diff}
	<ChangeDiff batch_name={open_diff.batch_name} reference={open_diff.reference} result={open_diff.result} onclose={close_diff} />
{/if}

<Footer />
