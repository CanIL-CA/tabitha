<script lang="ts">
	import Icon from '@iconify/svelte'
	import { onMount } from 'svelte'
	import { view_settings, set_settings } from './settings.svelte.js'

	onMount(() => {
		const setting_json = localStorage.getItem('source_view_settings')
		if (setting_json) {
			set_settings(JSON.parse(setting_json))
		}
	})

	function store_settings() {
		const setting_json = JSON.stringify(view_settings)
		localStorage.setItem('source_view_settings', setting_json)
	}

	let details_element = $state<HTMLDetailsElement>()
	let is_open = $state(false)

	function close_if_outside(event: PointerEvent) {
		if (details_element?.contains(event.target as Node)) return
		is_open = false
	}
</script>

<svelte:window onpointerdowncapture={close_if_outside} />

<details bind:this={details_element} bind:open={is_open} class="dropdown dropdown-end">
	<summary class="btn btn-sm px-2">
		<Icon icon="material-symbols:settings" class="h-5 w-5" />
	</summary>
	<div class="menu dropdown-content bg-base-100 rounded-box w-52 p-2 shadow-sm">
		<label>
			<input type="checkbox" bind:checked={view_settings.show_hover_popups} onchange={store_settings} />
			Show hover popups
		</label>
		<label>
			<input type="checkbox" bind:checked={view_settings.show_boundary_labels} onchange={store_settings} />
			Show boundary labels
		</label>
		<label>
			<input type="checkbox" bind:checked={view_settings.show_feature_codes} onchange={store_settings} />
			Show feature codes
		</label>
		<label>
			<input type="checkbox" bind:checked={view_settings.show_brief_gloss} onchange={store_settings} />
			Show brief gloss
		</label>
	</div>
</details>