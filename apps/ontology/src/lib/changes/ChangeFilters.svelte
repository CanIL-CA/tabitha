<script lang="ts">
	import { page } from '$app/state'
	import { goto } from '$app/navigation'
	import { format_concept } from '#lib/format.js'
	import { format_concept_key } from '@tabitha/domain/ontology'
	import { AFFECTED_FIELD_LABELS, STATUS_LABELS, to_change_filter_params, type ChangeFilterValues, type ChangeStatus } from '#lib/changes/change_filters.js'
	import { parts_of_speech } from '#lib/lookups.js'
	import type { OntologyChange } from '#lib/types.js'

	type Props = {
		changes: OntologyChange[]
		filters: ChangeFilterValues
		defaults: ChangeFilterValues
		// the Status options offered
		statuses: ChangeStatus[]
		onchange: () => void
	}

	let { changes, filters = $bindable(), defaults, statuses, onchange }: Props = $props()

	// Shallow routing: updates the address bar without rerunning the page's load
	function handle_change() {
		const url = new URL(page.url.href)
		url.search = to_change_filter_params({ filters, defaults }).toString()
		goto(url, { state: page.state, shallow: true, replace: true })
		onchange()
	}

	let all_versions = $derived(new Set(changes.map(change => change.version).filter(version => version && version !== 'Failed')))
	let all_concepts = $derived([...new Map(changes.map(({ concept }) => [format_concept_key(concept), concept]))].toSorted(([a], [b]) => a.localeCompare(b)))
	let changed_parts_of_speech = $derived(parts_of_speech.filter(pos => changes.some(change => change.concept.part_of_speech === pos)))
</script>

<section class="flex flex-col py-2">
	<form onchange={handle_change} class="flex gap-4 bg-info text-info-content px-4 pt-2 pb-3.5 flex-wrap rounded-box">
		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Status</legend>

			<select bind:value={filters.status} class="select text-base-content">
				<option value="all">All</option>
				{#each statuses as status}
					<option value={status}>{STATUS_LABELS[status]}</option>
				{/each}
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Since</legend>

			<select bind:value={filters.since} class="select text-base-content">
				<option value="all">All</option>
				{#each all_versions as version}
					<option value={version}>{version}</option>
				{/each}
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Before</legend>

			<select bind:value={filters.before} class="select text-base-content">
				<option value="all">All</option>
				{#each all_versions as version}
					<option value={version}>{version}</option>
				{/each}
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Action</legend>

			<select bind:value={filters.action_type} class="select text-base-content">
				<option value="all">All</option>
				<option value="create">Add</option>
				<option value="update">Edit</option>
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Affected field</legend>

			<select bind:value={filters.affected_field} class="select text-base-content">
				<option value="all">All</option>
				{#each Object.entries(AFFECTED_FIELD_LABELS) as [field, label]}
					<option value={field}>{label}</option>
				{/each}
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Part of speech</legend>

			<select bind:value={filters.part_of_speech} class="select text-base-content">
				<option value="all">All</option>
				{#each changed_parts_of_speech as pos}
					<option value={pos}>{pos}</option>
				{/each}
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Concept</legend>

			<select bind:value={filters.concept_key} class="select text-base-content">
				<option value={null}>All</option>
				{#each all_concepts as [key, concept] (key)}
					<option value={key}>{format_concept(concept)}</option>
				{/each}
			</select>
		</fieldset>
	</form>
</section>
