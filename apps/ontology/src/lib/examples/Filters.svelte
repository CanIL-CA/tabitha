<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity'
	import { fade } from 'svelte/transition'
	import { count_examples_by_source, default_source, derive_filters } from '.'
	import { get_grouping, PRIMARY_ID_GROUPINGS, type SourceText } from '@tabitha/domain/source'
	import BibleFilter from './BibleFilter.svelte'
	import Filter from './Filter.svelte'
	import SourceFilter from './SourceFilter.svelte'
	import { filter_description } from './filter_descriptions'
	import type { Concept, FilterMap, Option } from '#lib/types.js'
	import type { ContextArgumentName, ConceptExample } from '@tabitha/types'

	type Props = {
		concept: Concept
		examples: ConceptExample[]
		ondatafiltered?: (filtered_examples: ConceptExample[]) => void
	}

	let { concept, examples, ondatafiltered }: Props = $props()

	const FADE_CHARACTERISTICS = {
		delay: 100,
		duration: 700,
	}

	let source_counts = $derived(count_examples_by_source(examples))
	let selected_source = $derived(default_source(source_counts))
	let source_examples = $derived(examples.filter(({ reference }) => reference.type === selected_source))

	let filters: FilterMap = $derived(derive_filters({ concept, examples: source_examples }))
	let selected_filters = new SvelteMap<ContextArgumentName, Option>()

	let filtered_examples = $derived(apply_filters({ examples_list: source_examples, filter_rules: selected_filters }))

	$effect(() => {
		ondatafiltered?.(filtered_examples)
	})

	// Another text has its own sections and contexts, so a choice made for the last one would match nothing.
	function select_source(source: SourceText) {
		selected_source = source
		selected_filters.clear()
	}

	function apply_filters({ examples_list = [], filter_rules }: { examples_list?: ConceptExample[], filter_rules: Map<ContextArgumentName, Option> }): ConceptExample[] {
		return examples_list.filter(is_a_match)

		function is_a_match(example: ConceptExample): boolean {
			for (const [name, option] of filter_rules.entries()) {
				if (option === 'Any') continue
				if (example.context[name] === option) continue
				if (example.reference.id_primary === option) continue
				if (get_grouping(example.reference) === option) continue
				if (option === 'Present' && example.context[name]) continue
				if (option === 'Not present' && !example.context[name]) continue
				return false
			}
			return true
		}
	}
</script>

<section class="flex flex-col">
	<form class="flex flex-wrap gap-x-4 bg-info text-info-content px-4 pt-2 pb-3.5 rounded-box">
		{#if source_counts.length > 0}
			<SourceFilter {source_counts} selected={selected_source} onselect={select_source} />
		{/if}

		{#each filters as [name, options]}
			{#if name === 'Book' && PRIMARY_ID_GROUPINGS[selected_source]}
				<BibleFilter
					{options}
					selected={selected_filters.get(name)}
					onselect={option => selected_filters.set(name, option)}
				/>
			{:else if name === 'Book'}
				<Filter
					name="Section"
					{options}
					selected={selected_filters.get(name)}
					onselect={option => selected_filters.set(name, option)}
				/>
			{:else}
				<Filter
					{name}
					description={filter_description({ part_of_speech: concept.part_of_speech, name })}
					{options}
					selected={selected_filters.get(name)}
					onselect={option => selected_filters.set(name, option)}
				/>
			{/if}
		{/each}
	</form>

	{#if filtered_examples.length > 0 && filtered_examples.length < source_examples.length}
		<aside transition:fade={FADE_CHARACTERISTICS} class="alert alert-info mt-2">
			<span>
				Matched
				<span class="font-mono">{filtered_examples.length}</span>
				{filtered_examples.length === 1 ? 'example' : 'examples'}
			</span>
		</aside>
	{/if}
</section>
