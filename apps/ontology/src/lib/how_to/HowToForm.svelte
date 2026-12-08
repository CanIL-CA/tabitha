<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import { Toast } from '@tabitha/ui'
	import { parts_of_speech } from '#lib/lookups.js'
	import { HOW_TO_FIELD_LABELS } from './how_to.js'
	import type { HowToFields, SaveResult } from '#lib/types.js'

	type Props = {
		fields: HowToFields
		// the entry being edited; a new entry has none
		id?: number
		// whether the term is already settled: an existing entry's, or the concept's a new entry was started from
		term_locked: boolean
	}

	let { fields, id, term_locked }: Props = $props()

	// svelte-ignore state_referenced_locally
	let entry = $state({ ...fields })
	let is_dirty = $derived(JSON.stringify(entry) !== JSON.stringify(fields))
	let part_of_speech_options = $derived(parts_of_speech.includes(fields.part_of_speech) ? parts_of_speech : [...parts_of_speech, fields.part_of_speech])
	let action = $derived(page.data.user?.permissions.can_update ? 'Save' : 'Suggest')
	let delete_label = $derived(action === 'Save' ? 'Delete' : 'Suggest deleting')

	let saving = $state(false)
	let error_message = $state('')
	let delete_dialog = $state<HTMLDialogElement>()

	async function handle_submit(event: SubmitEvent) {
		event.preventDefault()
		await send({ url: '/protected/how_to/submit', body: { ...$state.snapshot(entry), id } })
	}

	async function handle_delete() {
		delete_dialog?.close()
		await send({ url: '/protected/how_to/delete', body: { id } })
	}

	async function send({ url, body }: { url: string, body: object }) {
		saving = true
		error_message = ''

		try {
			const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
			const result = await response.json()
			if (!response.ok) {
				error_message = result.message ?? 'Failed to save the how-to entry.'
				return
			}

			const save_result: SaveResult = result.applied ? 'applied' : 'pending'
			goto('/protected/how_to/changes', { state: { save_result } })
		} catch (err: unknown) {
			error_message = err instanceof Error ? err.message : 'Failed to save the how-to entry.'
		} finally {
			saving = false
		}
	}
</script>

{#if error_message}
	<Toast variant="error" on_dismiss={() => error_message = ''}>{error_message}</Toast>
{/if}

<form onsubmit={handle_submit} class="flex flex-col gap-4">
	<p class="italic">Use simple terms in Phase 1, i.e., use pairings or explication for complex terms.</p>

	{#if !term_locked}
		<div class="flex flex-wrap gap-4">
			<fieldset class="fieldset">
				<legend class="fieldset-legend font-semibold">{HOW_TO_FIELD_LABELS.stem}</legend>
				<input name="stem" required bind:value={entry.stem} class="input input-bordered w-56" />
			</fieldset>

			<fieldset class="fieldset">
				<legend class="fieldset-legend font-semibold">
					{HOW_TO_FIELD_LABELS.sense}
					<span id="sense-hint" class="font-normal opacity-70">(a capital letter, or empty)</span>
				</legend>
				<input name="sense" maxlength="1" pattern="[A-Z]?" aria-describedby="sense-hint" bind:value={entry.sense} class="input input-bordered w-20" />
			</fieldset>

			<fieldset class="fieldset">
				<legend class="fieldset-legend font-semibold">{HOW_TO_FIELD_LABELS.part_of_speech}</legend>
				<select name="part_of_speech" bind:value={entry.part_of_speech} class="select select-bordered w-44">
					{#each part_of_speech_options as part_of_speech (part_of_speech)}
						<option value={part_of_speech}>{part_of_speech}</option>
					{/each}
				</select>
			</fieldset>
		</div>
	{/if}

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{HOW_TO_FIELD_LABELS.structure}</legend>
		<input name="structure" bind:value={entry.structure} class="input input-bordered w-full" />
	</fieldset>

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{HOW_TO_FIELD_LABELS.pairing}</legend>
		<input name="pairing" bind:value={entry.pairing} class="input input-bordered w-full max-w-md" />
	</fieldset>

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{HOW_TO_FIELD_LABELS.explication}</legend>
		<textarea name="explication" bind:value={entry.explication} class="textarea textarea-bordered field-sizing-content w-full" rows="2"></textarea>
	</fieldset>

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{HOW_TO_FIELD_LABELS.notes}</legend>
		<textarea name="notes" bind:value={entry.notes} class="textarea textarea-bordered field-sizing-content w-full" rows="2"></textarea>
	</fieldset>

	<div class="flex gap-2">
		<button type="submit" disabled={!is_dirty || saving} class="btn btn-primary">
			{#if saving}
				<span class="loading loading-spinner loading-xs"></span>
			{/if}
			{action}
		</button>
		<a href="/?q={encodeURIComponent(fields.stem)}" class="btn btn-ghost">Cancel</a>

		{#if id !== undefined}
			<button type="button" onclick={() => delete_dialog?.showModal()} disabled={saving} class="btn btn-error btn-outline ml-auto">
				{delete_label}
			</button>
		{/if}
	</div>
</form>

<dialog bind:this={delete_dialog} aria-labelledby="delete-title" class="modal">
	<div class="modal-box">
		<h2 id="delete-title" class="text-lg font-bold">{delete_label} this how-to entry?</h2>
		<p class="py-4">
			{#if action === 'Save'}
				It's removed straight away. The change history keeps a copy of it.
			{:else}
				Someone who can update concepts will need to approve it.
			{/if}
		</p>
		<div class="modal-action">
			<form method="dialog">
				<button class="btn btn-ghost">Cancel</button>
			</form>
			<button type="button" onclick={handle_delete} class="btn btn-error">{delete_label}</button>
		</div>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button>Close</button>
	</form>
</dialog>
