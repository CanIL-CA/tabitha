<script lang="ts">
	import Icon from '@iconify/svelte'
	import { Toast } from '@tabitha/ui'
	import { page } from '$app/state'
	import { get_edit_history } from '#lib/edit/history.svelte.js'
	import { encode_source_entities } from '#lib/encoding/semantic_encoding.ts'
	import { save_source, type SaveResult } from './save'
	import ChangeBatchDialog from '#lib/ChangeBatchDialog.svelte'
	import type { Phase1 } from '#lib/edit/phase1.svelte.js'
	import type { Validation } from '#lib/edit/validation.svelte.js'
	import type { SourceBatchEditableData, SourceChangeSubmission } from '#lib/types.js'
	import type { Reference } from '@tabitha/types'

	type Props = {
		reference: Reference
		phase1: Phase1
		validation: Validation
	}
	let { reference, phase1, validation }: Props = $props()

	const edit_history = get_edit_history()

	let saving = $state(false)
	let save_result = $state<SaveResult | null>(null)
	let can_save = $state(page.data.user?.permissions.can_update ?? false)

	let batch_dialog_open = $state(false)
	let batch_data = $state<SourceBatchEditableData>({ name: '', comment: '' })

	function validate() {
		validation.show()
		if (validation.errors.length) {
			save_result = { applied: false, error: 'Must fix the encoding errors before saving.' }
			return false
		} else if (validation.warnings.length === 0) {
			validation.hide()
		}
		return true
	}

	function trigger_save() {
		if (!validate()) return

		// Currently we only allow single-change batches, so we always need to get a new batch name/comment
		batch_data = { name: '', comment: '' }
		batch_dialog_open = true
	}

	async function batch_dialog_onclose() {
		batch_dialog_open = false

		if (batch_data.name.length > 0) {
			await save()
		}
	}

	async function save() {
		if (saving || !validate()) return

		saving = true
		save_result = null

		try {
			const submission: SourceChangeSubmission = {
				phase_1_encoding: phase1.text,
				semantic_encoding: encode_source_entities(edit_history().current.source_entities),
				notes: '',
				batch_name: batch_data.name,
				batch_comment: batch_data.comment,
			}

			save_result = await save_source({ reference, submission })

		} catch {
			save_result = { applied: false, error: 'Could not save' }
		} finally {
			saving = false
		}
	}

	function dismiss_save_toast() {
		save_result = null
	}

	function handle_keyboard_shortcut(event: KeyboardEvent) {
		if (!event.ctrlKey && !event.metaKey) return
		if (event.shiftKey) return

		if (event.key.toLowerCase() === 's') {
			event.preventDefault()
			trigger_save()
		}
	}
</script>

<svelte:window onkeydown={handle_keyboard_shortcut} />

<button
	onclick={trigger_save}
	disabled={!can_save || saving}
	title="Save (Ctrl+S)"
	class="btn btn-sm btn-primary min-w-30"
>
	Save
	<Icon icon="mdi:content-save-outline" class="h-5 w-5" />
</button>

{#if batch_dialog_open}
	<ChangeBatchDialog bind:data={batch_data} onclose={batch_dialog_onclose} />
{/if}

{#if save_result?.applied}
	<Toast variant='success' on_dismiss={dismiss_save_toast}>
		Successfully saved
	</Toast>
{:else if save_result !== null && !save_result.applied}
	<Toast variant='error' on_dismiss={dismiss_save_toast}>
		Could not save: {save_result.error}
	</Toast>
{/if}
