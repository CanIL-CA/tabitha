<script lang="ts">
	import { invalidateAll } from '$app/navigation'
	import { page } from '$app/state'
	import Icon from '@iconify/svelte'
	import { Toast } from '@tabitha/ui'
	import { HOW_TO_EDITABLE_FIELDS, HOW_TO_FIELD_LABELS, format_how_to_term, is_unused_term } from '#lib/how_to/how_to.js'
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
					<th>Term</th>
					{#each HOW_TO_EDITABLE_FIELDS as field (field)}
						<th>{HOW_TO_FIELD_LABELS[field]}</th>
					{/each}
					<th>Suggested</th>
					<th>Approved</th>
					<th><span class="sr-only">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each data.changes as change (change.id)}
					<tr>
						<td>{ACTION_LABELS[change.action]}</td>
						<td>
							<a href="/?q={encodeURIComponent(change.entry.stem)}" target="_blank" class="link link-hover">
								{format_how_to_term(change.entry)}
							</a>
							{#if is_unused_term(change.entry)}
								<span class="badge badge-error badge-sm whitespace-nowrap">Unused term</span>
							{/if}
						</td>
						{#each HOW_TO_EDITABLE_FIELDS as field (field)}
							{@const field_change = change.data[field]}
							<td>
								{#if change.action === 'update' && field_change}
									<del class="opacity-60">{field_change.old || '(empty)'}</del> → {field_change.value || '(empty)'}
								{:else if change.action === 'update' && field === 'structure'}
									<!-- an unchanged structure still shows, since it identifies the entry -->
									{change.entry.structure}
								{:else if change.action === 'delete' && field_change}
									<del>{field_change.old}</del>
								{:else if field_change}
									{field_change.value}
								{/if}
							</td>
						{/each}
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
							<div class="flex items-center gap-1">
								{#if change.how_to_id !== null && change.action !== 'delete'}
									<a title="Edit this how-to entry" href="/protected/how_to/update?id={change.how_to_id}" class="btn btn-sm btn-ghost btn-square">
										<Icon icon="mdi:edit-outline" class="h-4 w-4" />
									</a>
								{/if}
								{#if change.can_approve}
									<button onclick={() => approve(change)} disabled={approving_id !== undefined} class="btn btn-sm btn-primary">
										{#if approving_id === change.id}
											<span class="loading loading-spinner loading-xs"></span>
										{:else}
											Approve
										{/if}
									</button>
								{/if}
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		No changes to show.
	{/if}
</div>
