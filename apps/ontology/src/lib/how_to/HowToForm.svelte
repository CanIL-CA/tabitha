<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import { Toast } from '@tabitha/ui'
	import { parts_of_speech } from '#lib/lookups.js'
	import { how_to_field_labels, is_unused_term } from './how_to.js'
	import { ontology_search_url } from '@tabitha/domain/urls'
	import type { HowToFields, SaveResult } from '#lib/types.js'

	type Props = {
		fields: HowToFields
		// the entry being edited; a new entry has none
		id?: number
		// whether the term is already settled: an existing entry's, or the concept's a new entry was started from.
		// A new entry whose term isn't settled is for an unused term: one in the Ontology starts from its concept.
		term_locked: boolean
	}

	let { fields, id, term_locked }: Props = $props()

	// svelte-ignore state_referenced_locally
	let entry = $state({ ...fields })
	let unused_term = $derived(is_unused_term(fields))
	let labels = $derived(how_to_field_labels(fields))
	let is_dirty = $derived(JSON.stringify(entry) !== JSON.stringify(fields))
	let part_of_speech_options = $derived(parts_of_speech.includes(fields.part_of_speech) ? parts_of_speech : [...parts_of_speech, fields.part_of_speech])
	// a user who can't update concepts records a suggestion, for someone who can to review
	let is_suggestion = $derived(!page.data.user?.permissions.can_update)
	let action = $derived(is_suggestion ? 'Suggest' : 'Save')
	let delete_label = $derived(action === 'Save' ? 'Delete' : 'Suggest deleting')

	let comment = $state('')
	let saving = $state(false)
	let error_message = $state('')
	let delete_dialog = $state<HTMLDialogElement>()

	async function handle_submit(event: SubmitEvent) {
		event.preventDefault()
		await send({ url: '/protected/how_to/submit', body: { ...$state.snapshot(entry), id, comment: is_suggestion ? comment : undefined } })
	}

	async function handle_delete() {
		delete_dialog?.close()
		await send({ url: '/protected/how_to/delete', body: { id, comment: is_suggestion ? comment : undefined } })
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
				<legend class="fieldset-legend font-semibold">{labels.stem}</legend>
				<input name="stem" required bind:value={entry.stem} class="input input-bordered w-56" />
			</fieldset>

			<fieldset class="fieldset">
				<legend class="fieldset-legend font-semibold">{labels.part_of_speech}</legend>
				<select name="part_of_speech" bind:value={entry.part_of_speech} class="select select-bordered w-44">
					{#each part_of_speech_options as part_of_speech (part_of_speech)}
						<option value={part_of_speech}>{part_of_speech}</option>
					{/each}
				</select>
			</fieldset>
		</div>
	{/if}

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{labels.structure}</legend>
		<input name="structure" bind:value={entry.structure} class="input input-bordered w-full" />
	</fieldset>

	{#if !unused_term}
		<fieldset class="fieldset">
			<legend class="fieldset-legend font-semibold">{labels.pairing}</legend>
			<input name="pairing" bind:value={entry.pairing} class="input input-bordered w-full max-w-md" />
		</fieldset>
	{/if}

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{labels.explication}</legend>
		<textarea name="explication" bind:value={entry.explication} class="textarea textarea-bordered field-sizing-content w-full" rows="2"></textarea>
	</fieldset>

	<fieldset class="fieldset">
		<legend class="fieldset-legend font-semibold">{labels.notes}</legend>
		<textarea name="notes" bind:value={entry.notes} class="textarea textarea-bordered field-sizing-content w-full" rows="2"></textarea>
	</fieldset>

	{#if is_suggestion}
		<fieldset class="fieldset">
			<legend class="fieldset-legend font-semibold">Comment for the reviewer</legend>
			<p id="comment-hint" class="label text-xs text-accent">optional - why you're suggesting this</p>
			<textarea name="comment" bind:value={comment} aria-describedby="comment-hint" class="textarea textarea-bordered field-sizing-content w-full" rows="2"></textarea>
		</fieldset>
	{/if}

	<div class="flex gap-2">
		<button type="submit" disabled={!is_dirty || saving} class="btn btn-primary">
			{#if saving}
				<span class="loading loading-spinner loading-xs"></span>
			{/if}
			{action}
		</button>
		<a href={ontology_search_url({ base_url: '', q: fields.stem })} class="btn btn-ghost">Cancel</a>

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
		{#if is_suggestion}
			<label for="delete-comment" class="font-semibold">Comment for the reviewer</label>
			<p id="delete-comment-hint" class="text-xs text-accent">optional - why you're suggesting deleting it</p>
			<textarea id="delete-comment" bind:value={comment} aria-describedby="delete-comment-hint" class="textarea textarea-bordered field-sizing-content w-full mt-1" rows="2"></textarea>
		{/if}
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
