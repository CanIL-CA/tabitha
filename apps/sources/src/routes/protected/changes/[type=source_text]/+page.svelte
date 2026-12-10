<script lang="ts">
	import type { PageProps } from './$types'
	import { page } from '$app/state'
	import { Header, Footer } from '#lib/index.js'
	import { format_reference, format_datetime } from '@tabitha/domain/format'

	let { data }: PageProps = $props()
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
							{#each batch.references as { type, id_primary, id_secondary, id_tertiary } (`${id_primary}/${id_secondary}/${id_tertiary}`)}
								<a href="/{type}/{id_primary}/{id_secondary}/{id_tertiary}" target="_blank" class="link link-hover">
									{format_reference({ type, id_primary, id_secondary, id_tertiary })}
								</a>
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

<Footer />
