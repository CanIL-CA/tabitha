<script lang="ts">
	import Icon from '@iconify/svelte'
	import { Toast } from '@tabitha/ui'
	import { get_edit_history, type AppliedAction } from '#lib/edit/history.svelte.js'
	import { get_selected_entity } from '#lib/data/selected_entity.svelte.js'
	import { keyboard_shortcut_handler } from '#lib/keyboard_shortcuts.js'
	import type { Phase1 } from '#lib/edit/phase1.svelte.js'

	const TOAST_DURATION_MS = 5000
	const VERB_BY_KIND = { undo: 'Undid', redo: 'Redid' } as const

	let { phase1 }: { phase1: Phase1 } = $props()

	const edit_history = get_edit_history()
	const selected_entity = get_selected_entity()

	let message = $state<string | null>(null)
	let dismiss_timeout: ReturnType<typeof setTimeout> | undefined

	function dismiss() {
		clearTimeout(dismiss_timeout)
		message = null
	}

	function show({ kind, applied }: { kind: keyof typeof VERB_BY_KIND, applied: AppliedAction }) {
		clearTimeout(dismiss_timeout)
		const details_part = applied.details ? `: ${applied.details}` : ''
		message = `${VERB_BY_KIND[kind]} ${applied.action}${details_part}`
		dismiss_timeout = setTimeout(dismiss, TOAST_DURATION_MS)
	}

	function undo() {
		const applied = edit_history().undo()
		if (!applied) return

		if (applied.action === 'analyze') {
			phase1.clear_analyze_result()
		}
		selected_entity.select_ids({ ids: applied.ids })
		show({ kind: 'undo', applied })
	}

	function redo() {
		const applied = edit_history().redo()
		if (!applied) return

		selected_entity.select_ids({ ids: applied.ids })
		show({ kind: 'redo', applied })
	}

	const shortcuts = {
		'ctrl+z': undo,
		'ctrl+shift+z': redo,
		'ctrl+y': redo,
	}

	$effect(() => dismiss)
</script>

<!-- text fields keep the browser's own text undo -->
<svelte:window onkeydown={keyboard_shortcut_handler({ shortcuts, ignore_in_text_fields: true })} />

<div class="join">
	<button
		onclick={undo}
		disabled={!edit_history().can_undo}
		aria-label="Undo"
		title="Undo (Ctrl+Z)"
		class="btn btn-sm join-item"
	>
		<Icon icon="mdi:undo" class="h-4 w-4" />
	</button>
	<button
		onclick={redo}
		disabled={!edit_history().can_redo}
		aria-label="Redo"
		title="Redo (Ctrl+Shift+Z)"
		class="btn btn-sm join-item"
	>
		<Icon icon="mdi:redo" class="h-4 w-4" />
	</button>
</div>

{#if message}
	<Toast variant="info" on_dismiss={dismiss}>{message}</Toast>
{/if}
