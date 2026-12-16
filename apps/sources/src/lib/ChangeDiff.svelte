<script lang="ts">
	import Icon from '@iconify/svelte'
	import { onMount } from 'svelte'
	import type { Reference } from '@tabitha/types'
	import { format_reference } from '@tabitha/domain/format'
	import { diff_phase_1_encoding, diff_semantic_encoding, simplify_semantic_token, unchanged_semantic_segments, type DiffKind, type DiffSegment } from '#lib/encoding/diff_encodings.js'
	import type { ChangeDiffResult } from '#lib/data/change_diff.js'

	type Props = {
		batch_name: string
		reference: Reference
		result: ChangeDiffResult | null
		onclose: () => void
	}
	let { batch_name, reference, result, onclose }: Props = $props()

	const KIND_CLASSES: Record<DiffKind, string> = {
		same: '',
		added: 'bg-success/25',
		removed: 'bg-error/25 line-through',
	}

	let dialog: HTMLDialogElement

	onMount(() => {
		dialog.showModal()
	})

	let encodings = $derived(result && 'encodings' in result ? result.encodings : null)
	let previous = $derived(encodings?.previous ?? null)

	let phase_1_segments = $derived(encodings && (previous
		? diff_phase_1_encoding({ before: previous.phase_1_encoding, after: encodings.current.phase_1_encoding })
		: [{ kind: 'same', tokens: [encodings.current.phase_1_encoding] } satisfies DiffSegment]))
	let semantic_diff_segments = $derived(encodings && previous
		? diff_semantic_encoding({ before: previous.semantic_encoding, after: encodings.current.semantic_encoding })
		: null)
	let show_semantic_diff = $state(true)
	let semantic_segments = $derived(encodings && (semantic_diff_segments && show_semantic_diff
		? semantic_diff_segments
		: unchanged_semantic_segments(encodings.current.semantic_encoding)))

	const EMPHASIS_CLASSES: Record<DiffKind, string> = {
		same: '',
		added: 'bg-success text-success-content font-bold',
		removed: 'bg-error text-error-content font-bold',
	}

	const is_unchanged = (segments: DiffSegment[]) => segments.every(({ kind }) => kind === 'same')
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
				<h2 class="card-title">{batch_name} — {format_reference(reference)}</h2>

				{#if !result}
					<span class="loading loading-spinner"></span>
				{:else if 'error' in result}
					<p class="text-error">{result.error}</p>
				{:else if phase_1_segments && semantic_segments}
					{#if !previous}
						<p class="text-sm opacity-75">This verse has no earlier change to compare with, so the new encodings are shown as saved.</p>
					{/if}
					<section class="flex flex-col gap-1">
						<h3 class="font-semibold">
							Phase 1 encoding
							{#if previous && is_unchanged(phase_1_segments)}
								<span class="text-sm font-normal opacity-75">(no change)</span>
							{/if}
						</h3>
						<div class="bg-base-200 rounded p-2 font-mono text-xs whitespace-pre-wrap break-all">
							{#each phase_1_segments as { kind, tokens }, segment_index (segment_index)}
								{#each tokens as token, token_index (token_index)}
									<span class={KIND_CLASSES[kind]}>{token}</span>
								{/each}
							{/each}
						</div>
					</section>

					<section class="flex flex-col gap-1">
						<div class="flex items-center justify-between">
							<h3 class="font-semibold">
								Semantic encoding
								{#if semantic_diff_segments && is_unchanged(semantic_diff_segments)}
									<span class="text-sm font-normal opacity-75">(no change)</span>
								{/if}
							</h3>
							{#if previous}
								<label class="label cursor-pointer gap-2 text-sm">
									Show diff
									<input type="checkbox" bind:checked={show_semantic_diff} class="toggle toggle-sm" />
								</label>
							{/if}
						</div>
						<div class="bg-base-200 flex flex-wrap gap-x-3 gap-y-1 rounded p-2 font-mono text-xs break-all">
							{#each semantic_segments as { kind, tokens, token_parts }, segment_index (segment_index)}
								{#each tokens as token, token_index (token_index)}
									<span class={KIND_CLASSES[kind]}>
										{#if token_parts}{#each token_parts[token_index] as { text, is_changed }, part_index (part_index)}<span class={is_changed ? EMPHASIS_CLASSES[kind] : ''}>{text}</span>{/each}{:else}{simplify_semantic_token(token)}{/if}
									</span>
								{/each}
							{/each}
						</div>
					</section>
				{/if}
			</main>
		</article>
	</section>

	<form method="dialog" class="modal-backdrop">
		<button>Close</button>
	</form>
</dialog>
