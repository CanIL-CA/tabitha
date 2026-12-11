<script lang="ts">
	import { page } from '$app/state'
	import { format_count } from '@tabitha/domain/format'
	import { SOURCE_TEXT_NAMES, type SourceText } from '@tabitha/domain/source'
	import type { SourceCount } from './filters'

	type Props = {
		source_counts: SourceCount[]
		selected: SourceText
		onselect: (source: SourceText) => void
	}

	let { source_counts, selected, onselect }: Props = $props()
</script>

<fieldset class="fieldset">
	<legend class="fieldset-legend text-info-content">Source</legend>

	<select
		value={selected}
		onchange={e => onselect(e.currentTarget.value as SourceText)}
		class="select text-base-content"
	>
		{#each source_counts as { source, count }}
			<option value={source}>{SOURCE_TEXT_NAMES[source]} ({format_count({ count, locale: page.data.locale })})</option>
		{/each}
	</select>
</fieldset>
