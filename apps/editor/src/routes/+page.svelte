<script lang="ts">
	import type { EditorCheckResult } from '@tabitha/types'
	import BackTranslation from '#lib/BackTranslation.svelte'
	import CopyButton from '#lib/CopyButton.svelte'
	import { SaveButton, save_state } from '#lib/save/index.js'
	import { Tokens } from '#lib/tokens/index.js'
	import { check_text, remove_auto_fix } from '#lib/check.js'
	import { is_submit_shortcut } from '#lib/submit_shortcut.js'
	import { set_remove_auto_fix } from '#lib/tokens/auto_fix_context.js'
	import { initial_text } from '#lib/initial_text.js'
	import { text_link } from '#lib/text_link.js'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import Icon from '@iconify/svelte'
	import { onMount } from 'svelte'

	let textarea: HTMLTextAreaElement
	let entered_text = $state(save_state.value)
	let checking = $state(false)
	let check_response = $state<EditorCheckResult>({
		status: 'ok',
		tokens: [],
		back_translation: '',
	})

	async function show_checked(pending_check: Promise<{ text: string; result: EditorCheckResult }>) {
		checking = true
		const { text, result } = await pending_check
		entered_text = text
		check_response = result
		checking = false
	}

	onMount(() => {
		const { text, run_check } = initial_text({
			url_text: page.url.searchParams.get('text'),
			saved_text: save_state.value,
		})
		entered_text = text
		if (run_check) show_checked(check_text(text))
	})

	// the link no longer describes the box once it's edited, so a reload shouldn't reset it
	function drop_text_param() {
		if (!page.url.searchParams.has('text')) return
		const url = new URL(page.url.href)
		url.searchParams.delete('text')
		goto(url, { state: page.state, shallow: true, replace: true })
	}

	set_remove_auto_fix(auto_fix => {
		drop_text_param()
		return show_checked(remove_auto_fix({ text: entered_text, auto_fix }))
	})

	function submit_check(event: SubmitEvent) {
		event.preventDefault()
		if (checking) return
		show_checked(check_text(entered_text))
	}

	function submit_on_shortcut(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		if (!is_submit_shortcut(event)) return
		event.preventDefault()
		event.currentTarget.form?.requestSubmit()
	}

	function clear() {
		drop_text_param()
		entered_text = ''
		check_response = { status: 'ok', tokens: [], back_translation: '' }
		textarea.focus()
	}
</script>

<form onsubmit={submit_check} class="grid justify-items-center">
	<!-- svelte-ignore a11y_autofocus -->
	<textarea
		bind:this={textarea}
		bind:value={entered_text}
		oninput={drop_text_param}
		onkeydown={submit_on_shortcut}
		rows="5"
		autofocus
		class="textarea textarea-bordered textarea-lg w-4/5"></textarea>

	<div class="w-4/5 mt-8 grid grid-cols-3">
		<!-- first in the DOM so Tab reaches Check first; the grid keeps it on the right -->
		<div class="col-start-3 row-start-1 justify-self-end">
			<button
				type="submit"
				disabled={checking}
				class="btn btn-primary">
				Check

				<Icon icon="mdi:format-list-checks" class="h-6 w-6" />
			</button>
		</div>

		<div class="flex flex-row flex-wrap col-span-2 col-start-1 row-start-1">
			<button type="button" onclick={clear} class="btn btn-secondary">
				Clear

				<Icon icon="mdi:clear-bold" class="h-6 w-6" />
			</button>

			<CopyButton content={entered_text} classes="ms-4">
				Copy Phase 1
			</CopyButton>

			<CopyButton content={text_link({ page_url: page.url.href, text: entered_text })} icon="mdi:link-variant" classes="ms-4">
				Copy link
			</CopyButton>

			<SaveButton content={entered_text} classes="ms-4" />
		</div>
	</div>
</form>

{#if checking}
	<div class="divider my-12 divider-warning">
		<Icon
			icon="line-md:loading-twotone-loop"
			class="h-16 w-16 text-warning" />
	</div>
{:else}
	{@const { status, tokens, back_translation } = check_response}

	{#if tokens.length === 0}
		<div class="divider my-12"></div>
	{:else if status === 'ok'}
		<div class="divider divider-success my-12">
			<Icon icon="mdi:check-circle" class="h-16 w-16 text-success" />
		</div>
	{:else if status === 'error'}
		<div class="divider divider-error my-12">
			<Icon icon="mdi:close-circle" class="h-16 w-16 text-error" />
		</div>
	{:else if status === 'warning'}
		<div class="divider divider-warning my-12">
			<Icon icon="mdi:alert-circle" class="h-16 w-16 text-warning" />
		</div>
	{/if}

	<section class="flex flex-wrap items-center justify-center gap-x-4 gap-y-8">
		<Tokens {tokens} />
	</section>

	<BackTranslation {back_translation} />
{/if}

<style lang="postcss">
	@reference '#lib/app.css';

	/* had to override daisyui's sizing so I could make the line bigger */
	.divider::before,
	.divider::after {
		@apply h-2;
	}
</style>
