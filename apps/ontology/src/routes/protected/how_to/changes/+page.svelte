<script lang="ts">
	import { invalidateAll } from '$app/navigation'
	import { page } from '$app/state'
	import Icon from '@iconify/svelte'
	import { Toast } from '@tabitha/ui'
	import HowToChangeData from '#lib/how_to/HowToChangeData.svelte'
	import { format_datetime } from '#lib/format.js'
	import type { HowToChange, HowToChangeAction } from '#lib/types.js'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()

	const ACTION_LABELS: Record<HowToChangeAction, string> = {
		create: 'Add',
		update: 'Edit',
		delete: 'Delete',
	}

	let approving_id = $state<number>()
	let error_message = $state('')

	async function approve(change: HowToChange) {
		approving_id = change.id
		error_message = ''

		try {
			const response = await fetch(`/protected/how_to/changes/${change.id}/approve`, { method: 'POST' })
			if (!response.ok) {
				const { message } = await response.json()
				error_message = message ?? 'Failed to approve the change.'
				return
			}
			await invalidateAll()
		} finally {
			approving_id = undefined
		}
	}
</script>

{#if error_message}
	<Toast variant="error" on_dismiss={() => error_message = ''}>{error_message}</Toast>
{/if}

{#if page.state.save_result}
	<div role="status" class="alert {page.state.save_result === 'applied' ? 'alert-success' : 'alert-info'}">
		{#if page.state.save_result === 'applied'}
			Saved. Your change is live now.
		{:else}
			Saved. Your suggestion is waiting for approval.
		{/if}
	</div>
{/if}

<div class="pt-2 w-full">
	<section class="pb-4">
		<a href="/protected/how_to/create" class="btn btn-accent">
			<Icon icon="material-symbols:add" class="w-4 h-4" />
			{data.user?.permissions.can_update ? 'Add' : 'Suggest'} How-To Entry
		</a>
	</section>

	<div class="prose">
		<h3>How-to changes</h3>
	</div>

	{#if data.changes.length > 0}
		<table class="table w-full">
			<thead>
				<tr>
					<th>Action</th>
					<th>Entry</th>
					<th>Change</th>
					<th>Suggested</th>
					<th>Approved</th>
					<th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.changes as change (change.id)}
					{@const { stem, sense, part_of_speech } = change.entry}
					<tr>
						<td>{ACTION_LABELS[change.action]}</td>
						<td>
							<div class="flex items-center gap-1">
								<a href="/?q={encodeURIComponent(stem)}" target="_blank" class="link link-hover">
									{stem}{sense ? `-${sense}` : ''} ({part_of_speech})
								</a>
								{#if change.how_to_id !== null && change.action !== 'delete'}
									<a title="Edit how-to entry" href="/protected/how_to/update?id={change.how_to_id}" class="btn btn-xs btn-ghost btn-square">
										<Icon icon="mdi:edit-outline" class="h-4 w-4" />
									</a>
								{/if}
							</div>
						</td>
						<td>
							<HowToChangeData {change} />
						</td>
						<td>
							{#if change.suggested_by}
								<div class="flex flex-col gap-0.5">
									<span>{format_datetime({ date: change.suggested_by.date, ...data })}</span>
									<span class="text-xs opacity-75 font-mono">{change.suggested_by.name}</span>
								</div>
							{/if}
						</td>
						<td>
							{#if change.approved_by}
								<div class="flex flex-col gap-0.5">
									<span>{format_datetime({ date: change.approved_by.date, ...data })}</span>
									<span class="text-xs opacity-75 font-mono">{change.approved_by.name}</span>
								</div>
							{:else}
								Awaiting approval
							{/if}
						</td>
						<td>
							{#if change.can_approve}
								<button onclick={() => approve(change)} disabled={approving_id !== undefined} class="btn btn-sm btn-primary">
									{#if approving_id === change.id}
										<span class="loading loading-spinner loading-xs"></span>
									{:else}
										Approve
									{/if}
								</button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		No changes to show.
	{/if}
</div>
