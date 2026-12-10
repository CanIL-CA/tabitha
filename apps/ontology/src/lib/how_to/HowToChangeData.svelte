<script lang="ts">
	import { HOW_TO_FIELDS, how_to_field_labels } from './how_to.js'
	import type { HowToChange } from '#lib/types.js'

	let { change }: { change: Pick<HowToChange, 'entry' | 'action' | 'data'> } = $props()

	let labels = $derived(how_to_field_labels(change.entry))

	// An edit lists what it changed, even to empty; an added or deleted entry skips its empty fields
	let shown_fields = $derived(HOW_TO_FIELDS.filter(field => {
		const field_change = change.data[field]
		return field_change && (change.action === 'update' || field_change.value !== '')
	}))

	function display(value: string | undefined): string {
		return value === '' || value === undefined ? '(empty)' : `'${value}'`
	}
</script>

<ul class="list list-disc">
	{#each shown_fields as field (field)}
		{@const { old, value } = change.data[field]!}
		<li>
			<span class="font-semibold">{labels[field]}</span>:
			{#if change.action === 'update'}
				{display(old)} → {display(value)}
			{:else if change.action === 'delete'}
				<del>{display(old)}</del>
			{:else}
				{display(value)}
			{/if}
		</li>
	{/each}
</ul>
