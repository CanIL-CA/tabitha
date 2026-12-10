<script lang="ts">
	import Icon from '@iconify/svelte'
	import { onMount } from 'svelte'
	import type { SourceBatchEditableData } from './types'

	type Props = {
		data: SourceBatchEditableData
		onclose: () => void
	}
	let { data = $bindable(), onclose }: Props = $props()

	let dialog: HTMLDialogElement

	let tried_to_submit = $state(false)
	let name_message = $derived(tried_to_submit && data.name.length === 0 ? 'Please enter a name or description.' : '')

	onMount(() => {
		dialog.showModal()
	})

	function onsubmit() {
		tried_to_submit = true
		if (name_message.length) return
		onclose()
	}

</script>

<!-- https://daisyui.com/components/modal -->
<dialog bind:this={dialog} {onclose} class="modal">
	<section class="modal-box max-w-none w-3/4">
		<form method="dialog">
			<button class="btn btn-circle btn-ghost btn-sm absolute right-2 top-2">
				<Icon icon="material-symbols:close" class="h-4 w-4" />
			</button>
		</form>

		<article class="card">
			<main class="card-body">
				<h2 class="card-title">Describe the change you are saving</h2>

				<section class="prose max-w-none">
					<fieldset class="fieldset">
						<legend class="fieldset-legend font-semibold">Name/Description</legend>
						<input name="name" bind:value={data.name} class="input" />
						{#if name_message}
							<span class="text-error">{name_message}</span>
						{/if}
					</fieldset>

					<fieldset class="fieldset">
						<legend class="fieldset-legend font-semibold">Comment (optional)</legend>
						<textarea name="comment" bind:value={data.comment} class="textarea textarea-bordered field-sizing-content w-full" rows="2"></textarea>
					</fieldset>
				</section>

				<section class="card-actions mt-4 justify-end">
					<button onclick={onsubmit} class="btn btn-primary btn-md">
						OK
					</button>
					<form method="dialog">
						<button class="btn btn-secondary btn-md">
							CANCEL
						</button>
					</form>
				</section>
			</main>
		</article>
	</section>

	<form method="dialog" class="modal-backdrop">
		<button>Close</button>
	</form>
</dialog>