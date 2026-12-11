<script lang="ts">
	import { invalidateAll } from '$app/navigation'
	import { page } from '$app/state'
	import Icon from '@iconify/svelte'
	import { Toast } from '@tabitha/ui'
	import RejectDialog from '#lib/changes/RejectDialog.svelte'
	import { HOW_TO_EDITABLE_FIELDS, HOW_TO_FIELD_LABELS, is_unused_term } from '#lib/how_to/how_to.js'
	import { format_concept } from '#lib/format.ts'
	import { format_datetime } from '@tabitha/domain/format'
	import { ontology_search_url } from '@tabitha/domain/urls'
	import type { HowToChange, HowToChangeAction } from '#lib/types.js'
	import type { PageProps } from './$types'
	import { tick } from 'svelte'

	let { data }: PageProps = $props()

	const ACTION_LABELS: Record<HowToChangeAction, string> = {
		create: 'Add',
		update: 'Edit',
		delete: 'Delete',
	}

	// the change being approved or rejected
	let reviewing = $state<{ id: number, decision: 'approve' | 'reject' }>()
	// the suggestion whose Reject dialog is open
	let change_to_reject = $state<HowToChange>()
	let error_message = $state('')
	let reviewed_message = $state('')
	let reviewed_status = $state<HTMLDivElement>()

	const REVIEWED_VERBS = {
		approve: 'Approved',
		reject: 'Rejected',
	}

	async function review({ change, decision, reason }: { change: HowToChange, decision: 'approve' | 'reject', reason?: string }) {
		reviewing = { id: change.id, decision }
		error_message = ''
		reviewed_message = ''

		try {
			const request: RequestInit = decision === 'approve'
				? { method: 'POST' }
				: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) }
			const response = await fetch(`/protected/how_to/changes/${change.id}/${decision}`, request)
			if (!response.ok) {
				const { message } = await response.json()
				error_message = message ?? `Failed to ${decision} the change.`
				return
			}
			await invalidateAll()
		} finally {
			reviewing = undefined
		}

		// the Approve and Reject buttons are gone once the suggestion is reviewed, so focus moves to the outcome
		reviewed_message = `${REVIEWED_VERBS[decision]} the suggestion for ${format_how_to_term(change.entry)}.`
		await tick()
		reviewed_status?.focus()
	}
</script>

{#if error_message}
	<Toast variant="error" on_dismiss={() => error_message = ''}>{error_message}</Toast>
{/if}

{#if reviewed_message}
	<div bind:this={reviewed_status} role="status" tabindex="-1" class="alert alert-success">{reviewed_message}</div>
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
					<th class="min-w-48">Suggested</th>
					<th class="min-w-48">Reviewed</th>
					<th><span class="sr-only">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each data.changes as change (change.id)}
					<tr>
						<td>{ACTION_LABELS[change.action]}</td>
						<td>
							<a href={ontology_search_url({ base_url: '', q: change.entry.stem })} target="_blank" class="link link-hover">
								{format_concept(change.entry)}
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
									<span class="whitespace-nowrap">{format_datetime({ date: change.suggested_by.date, ...data })}</span>
									<span class="text-xs opacity-75 font-mono">{change.suggested_by.name}</span>
								</div>
							{/if}
							{#if change.comment}
								<p class="mt-1 flex items-start gap-1 text-xs italic whitespace-pre-line">
									<Icon icon="mdi:comment-text-outline" class="h-4 w-4 shrink-0" />
									{change.comment}
								</p>
							{/if}
						</td>
						<td>
							{#if change.approved_by}
								<div class="flex flex-col gap-0.5">
									<span class="whitespace-nowrap">{format_datetime({ date: change.approved_by.date, ...data })}</span>
									<span class="text-xs opacity-75 font-mono">{change.approved_by.name}</span>
								</div>
							{:else if change.rejected_by}
								<div class="flex flex-col gap-0.5">
									<span class="badge badge-error badge-soft">Rejected</span>
									<span class="whitespace-nowrap">{format_datetime({ date: change.rejected_by.date, ...data })}</span>
									<span class="text-xs opacity-75 font-mono">{change.rejected_by.name}</span>
								</div>
								{#if change.rejection_reason}
									<p class="mt-1 flex items-start gap-1 text-xs italic whitespace-pre-line">
										<Icon icon="mdi:comment-text-outline" class="h-4 w-4 shrink-0" />
										{change.rejection_reason}
									</p>
								{/if}
							{:else}
								<span class="whitespace-nowrap">Awaiting approval</span>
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
									<button onclick={() => review({ change, decision: 'approve' })} disabled={reviewing !== undefined} class="btn btn-sm btn-primary">
										{#if reviewing?.id === change.id && reviewing.decision === 'approve'}
											<span class="loading loading-spinner loading-xs"></span>
										{:else}
											Approve
										{/if}
									</button>
									<button onclick={() => change_to_reject = change} disabled={reviewing !== undefined} class="btn btn-sm btn-error btn-outline">
										{#if reviewing?.id === change.id && reviewing.decision === 'reject'}
											<span class="loading loading-spinner loading-xs"></span>
										{:else}
											Reject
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

{#if change_to_reject}
	<RejectDialog
		term={format_how_to_term(change_to_reject.entry)}
		onreject={reason => review({ change: change_to_reject!, decision: 'reject', reason })}
		onclose={() => change_to_reject = undefined}
	/>
{/if}
