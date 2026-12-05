<script lang="ts">
	import { browser_engine } from '#lib/generation/browser_engine.svelte.js'
	import { generate_on_server, type GenerationResult } from '#lib/generation/generate_on_server.js'
	import type { VerseGeneration } from '#lib/generation/verse_generation.js'
	import Icon from '@iconify/svelte'
	import { audience_number, AUDIENCES_BY_PROJECT } from '@tabitha/domain/target'

	let { generate_url, generation }: { generate_url: string, generation: VerseGeneration } = $props()

	let audience = $state(1)
	let generating = $state(false)
	let text = $state('')
	let error_message = $state('')

	async function generate_in_browser(): Promise<GenerationResult> {
		if ('error' in generation) return { error: generation.error }
		browser_engine.load()
		return await browser_engine.generate({ job: generation.job, audience })
	}

	// The server generates; the browser engine is only a fallback for when the server can't be
	// reached. It downloads in the background after the first success, so it's ready if the device
	// goes offline later.
	async function generate() {
		generating = true
		text = ''
		error_message = ''
		const server_result = await generate_on_server({ generate_url, audience })
		if (server_result.text) browser_engine.load({ priority: 'low' })
		const result = server_result.unreachable ? await generate_in_browser() : server_result
		text = result.text ?? ''
		// When the fallback fails too, the server's reason is the useful one: in local dev it says
		// how to start the generator.
		error_message = result.text ? '' : server_result.error ?? result.error ?? 'The engine produced no text.'
		generating = false
	}
</script>

<div class="card card-dash relative mb-4 overflow-hidden border-warning bg-warning/10">
	<Icon icon="mdi:flask-outline" class="pointer-events-none absolute -right-6 -bottom-8 h-40 w-40 text-warning opacity-15" aria-hidden="true" />
	<div class="card-body relative gap-3">
		<div class="flex flex-wrap items-center gap-3">
			<Icon icon="mdi:flask-outline" class="h-7 w-7 text-warning" aria-hidden="true" />
			<h2 class="card-title text-base">Generate English text</h2>
			<span class="badge badge-warning">
				<Icon icon="mdi:test-tube" class="h-4 w-4" aria-hidden="true" />
				Experimental
			</span>
			<div class="ms-auto flex flex-wrap items-center gap-2">
				<label class="select select-sm w-auto">
					<span class="label">Audience</span>
					<select bind:value={audience} disabled={generating}>
						{#each AUDIENCES_BY_PROJECT['English'] as name (name)}
							{@const number = audience_number({ project: 'English', name }) ?? -1}
							<option value={number}>{number} · {name}</option>
						{/each}
					</select>
				</label>
				<button onclick={generate} disabled={generating} class="btn btn-primary btn-sm">
					{#if generating}
						<span class="loading loading-spinner loading-xs"></span>
						Generating…
					{:else}
						<Icon icon="mdi:text-box-outline" class="h-4 w-4" />
						Generate
					{/if}
				</button>
			</div>
		</div>

		{#if text}
			<p class="text-lg">{text}</p>
		{:else if error_message}
			<div role="alert" class="alert alert-error alert-soft">
				<Icon icon="mdi:alert-circle-outline" class="h-5 w-5" />
				<span>{error_message}</span>
			</div>
		{:else}
			<p class="text-sm opacity-70">Generates this verse's English text from its encoding with TBTA's engine. The first one can take a few seconds.</p>
		{/if}
	</div>
</div>
