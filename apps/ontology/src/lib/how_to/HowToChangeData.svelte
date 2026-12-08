<script lang="ts">
	import { HOW_TO_FIELD_LABELS, HOW_TO_FIELDS, format_how_to_level } from './how_to.js'
	import type { HowToChange, HowToFields } from '#lib/types.js'

	let { change }: { change: Pick<HowToChange, 'action' | 'data'> } = $props()

	let changed_fields = $derived(HOW_TO_FIELDS.filter(field => change.data[field]))

	function display({ field, value }: { field: keyof HowToFields, value: HowToFields[keyof HowToFields] | undefined }): string {
		if (field === 'level') return format_how_to_level(value as number)
		return value === '' || value === undefined ? '(empty)' : `'${value}'`
	}
</script>

<ul class="list list-disc">
	{#each changed_fields as field (field)}
		{@const { old, value } = change.data[field]!}
		<li>
			<span class="font-semibold">{HOW_TO_FIELD_LABELS[field]}</span>:
			{#if change.action === 'update'}
				{display({ field, value: old })} → {display({ field, value })}
			{:else if change.action === 'delete'}
				<del>{display({ field, value: old })}</del>
			{:else}
				{display({ field, value })}
			{/if}
		</li>
	{/each}
</ul>
