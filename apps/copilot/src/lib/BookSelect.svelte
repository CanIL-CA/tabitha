<script lang="ts">
	import { group_primary_ids } from '@tabitha/domain/source'
	import { polished_books } from '#lib/lookups.js'
	import { m } from '#lib/paraglide/messages.js'

	let { book = $bindable(), disabled = false }: { book: string, disabled?: boolean } = $props()

	const GROUP_LABELS: Record<string, () => string> = {
		'Old Testament': m.old_testament,
		'New Testament': m.new_testament,
	}

	const book_groups = group_primary_ids({ type: 'Bible', ids: polished_books })
</script>

{#snippet book_options(books: string[])}
	{#each books as book}
		<option value={book}>{book}</option>
	{/each}
{/snippet}

<select bind:value={book} {disabled} class="select w-60">
	{#each book_groups as [group, books]}
		{#if group}
			<optgroup label={GROUP_LABELS[group]?.() ?? group}>
				{@render book_options(books)}
			</optgroup>
		{:else}
			{@render book_options(books)}
		{/if}
	{/each}
	<!--TODO add info popup explaining the limitation-->
</select>
