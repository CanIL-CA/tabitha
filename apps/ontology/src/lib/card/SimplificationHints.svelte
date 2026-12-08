<script lang="ts">
	import Icon from '@iconify/svelte'
	import { page } from '$app/state'
	import type { Concept } from '#lib/types.js'

	type Props = {
		concept: Concept
	}

	let { concept }: Props = $props()

	let can_edit = $derived(page.data.user?.permissions.has_protected_access)
	let new_entry_params = $derived(new URLSearchParams({ stem: concept.stem, sense: concept.sense, part_of_speech: concept.part_of_speech }))
</script>

<table class="table ml-8">
	<thead>
		<tr>
			<th>Structure</th>
			<th>Pairing</th>
			<th>Explication</th>
			{#if can_edit}
				<th><span class="sr-only">Edit</span></th>
			{/if}
		</tr>
	</thead>
	<tbody>
		{#each concept.how_to_hints as { id, structure, pairing, explication }}
			<tr>
				<td>{structure || '–'}</td>
				<td>{pairing || '–'}</td>
				<td>{explication || '–'}</td>
				{#if can_edit}
					<td>
						<a title="Edit this how-to entry" href="/protected/how_to/update?id={id}" class="btn btn-xs btn-ghost not-prose">
							<Icon icon="mdi:edit-outline" class="h-4 w-4" />
						</a>
					</td>
				{/if}
			</tr>
		{:else}
			<tr>
				<td colspan={can_edit ? 4 : 3}>No hints available at this time.</td>
			</tr>
		{/each}
	</tbody>
</table>

{#if can_edit}
	<a href="/protected/how_to/create?{new_entry_params}" class="btn btn-sm btn-ghost not-prose ml-8">
		<Icon icon="material-symbols:add" class="h-4 w-4" />
		Add how-to entry
	</a>
{/if}
