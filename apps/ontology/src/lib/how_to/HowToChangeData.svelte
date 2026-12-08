<script lang="ts">
	import { HOW_TO_FIELD_LABELS, HOW_TO_FIELDS } from './how_to.js'
	import type { HowToChange } from '#lib/types.js'

	let { change }: { change: Pick<HowToChange, 'action' | 'data'> } = $props()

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
			<span class="font-semibold">{HOW_TO_FIELD_LABELS[field]}</span>:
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
