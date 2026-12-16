<script lang="ts">
	import { page } from '$app/state'
	import { goto } from '$app/navigation'
	import { to_change_log_filter_params, type ChangeLogFilterValues } from '#lib/change_log_filters.js'

	type Props = {
		versions: string[]
		filters: ChangeLogFilterValues
		onchange: () => void
	}

	let { versions, filters = $bindable(), onchange }: Props = $props()

	// Shallow routing: updates the address bar without rerunning the page's load
	function handle_change() {
		const url = new URL(page.url.href)
		url.search = to_change_log_filter_params(filters).toString()
		goto(url, { state: page.state, shallow: true, replace: true })
		onchange()
	}
</script>

<section class="flex flex-col py-2">
	<form onchange={handle_change} class="flex gap-4 bg-info text-info-content px-4 pt-2 pb-3.5 flex-wrap rounded-box">
		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Since</legend>

			<select bind:value={filters.since} class="select text-base-content">
				<option value="all">All</option>
				{#each versions as version (version)}
					<option value={version}>{version}</option>
				{/each}
			</select>
		</fieldset>

		<fieldset class="fieldset">
			<legend class="fieldset-legend text-info-content">Before</legend>

			<select bind:value={filters.before} class="select text-base-content">
				<option value="all">All</option>
				{#each versions as version (version)}
					<option value={version}>{version}</option>
				{/each}
			</select>
		</fieldset>
	</form>
</section>
