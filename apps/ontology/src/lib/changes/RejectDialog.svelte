<script lang="ts">
	type Props = {
		// which concept or how-to entry the suggestion is for, e.g. "disciple-A (Noun)"
		term: string
		onreject: (reason: string) => void
		onclose: () => void
	}

	let { term, onreject, onclose }: Props = $props()

	let dialog = $state<HTMLDialogElement>()
	let reason = $state('')
</script>

<!-- Opens as soon as it's shown: showModal() moves focus to the reason box, and closing returns it to the Reject button -->
<dialog bind:this={dialog} {@attach node => node.showModal()} {onclose} aria-labelledby="reject-title" class="modal">
	<form method="dialog" onsubmit={() => onreject(reason)} class="modal-box flex flex-col gap-2">
		<h2 id="reject-title" class="text-lg font-bold">Reject the suggestion for {term}?</h2>

		<label for="reject-reason" class="font-semibold mt-2">Reason (optional)</label>
		<p id="reject-reason-hint" class="text-sm opacity-75">
			Everyone signed in can see this on the Changes page, beside the suggestion, so whoever made it knows why.
		</p>
		<textarea id="reject-reason" bind:value={reason} aria-describedby="reject-reason-hint" rows="3" class="textarea w-full"></textarea>

		<div class="modal-action">
			<button type="button" onclick={() => dialog?.close()} class="btn btn-ghost">Cancel</button>
			<button class="btn btn-error">Reject</button>
		</div>
	</form>
	<form method="dialog" class="modal-backdrop">
		<button>Close</button>
	</form>
</dialog>
