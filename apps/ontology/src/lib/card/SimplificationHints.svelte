<script lang="ts">
	import Icon from '@iconify/svelte'
	import { page } from '$app/state'
	import { how_to_field_labels, is_unused_term } from '#lib/how_to/how_to.js'
	import type { Concept } from '#lib/types.js'

	type Props = {
		concept: Concept
	}

	let { concept }: Props = $props()

	let can_edit = $derived(page.data.user?.permissions.has_protected_access)
	let new_entry_label = $derived(page.data.user?.permissions.can_update ? 'Add how-to entry' : 'Suggest new how-to entry')
	let unused_term = $derived(is_unused_term(concept))
	let labels = $derived(how_to_field_labels(concept))
	let column_count = $derived((unused_term ? 2 : 3) + (can_edit ? 1 : 0))
	let new_entry_params = $derived(new URLSearchParams({ stem: concept.stem, sense: concept.sense, part_of_speech: concept.part_of_speech }))
</script>

<!-- The indent sits on a wrapper: a margin on the full-width table pushes it past the card's edge -->
<div class="pl-8">
	<table class="table">
		<thead>
			<tr>
				<th>{labels.structure}</th>
				{#if !unused_term}
					<th>{labels.pairing}</th>
				{/if}
				<th>{labels.explication}</th>
				{#if can_edit}
					<th><span class="sr-only">Edit</span></th>
				{/if}
			</tr>
		</thead>
		<tbody>
			{#each concept.how_to_hints as { id, structure, pairing, explication }}
				<tr>
					<td>{structure || '–'}</td>
					{#if !unused_term}
						<td>{pairing || '–'}</td>
					{/if}
					<td>{explication || '–'}</td>
					{#if can_edit}
						<td class="w-px">
							<a title="Edit this how-to entry" href="/protected/how_to/update?id={id}" class="btn btn-xs btn-ghost not-prose">
								<Icon icon="mdi:edit-outline" class="h-4 w-4" />
							</a>
						</td>
					{/if}
				</tr>
			{:else}
				<tr>
					<td colspan={column_count}>No hints available at this time.</td>
				</tr>
			{/each}
			{#if can_edit}
				<tr>
					<td colspan={column_count} class="py-1">
						<a href="/protected/how_to/create?{new_entry_params}" class="btn btn-xs btn-ghost not-prose">
							<Icon icon="material-symbols:add" class="h-4 w-4" />
							{new_entry_label}
						</a>
					</td>
				</tr>
			{/if}
		</tbody>
	</table>
</div>
