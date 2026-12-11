<script lang="ts">
	import { LEVEL_FUNCTION_WORD, LEVEL_LABELS, LEVEL_NOT_IN_ONTOLOGY } from '@tabitha/domain/ontology'

	type Size = 'xs' | 'sm' | 'md' | 'lg'

	type Props = {
		level: number
		size?: Size
		include_tooltip?: boolean
	}

	let { level, size = 'md', include_tooltip = false }: Props = $props()

	// Written out in full so Tailwind finds them when it scans for class names
	const SIZE_CLASSES: Record<Size, string> = {
		xs: 'badge-xs',
		sm: 'badge-sm',
		md: 'badge-md',
		lg: 'badge-lg',
	}

	type LevelDisplay = {
		text: string
		description: string
		level_class: string
	}

	const UNLEVELED_DISPLAYS = new Map<number, LevelDisplay>([
		[LEVEL_NOT_IN_ONTOLOGY, { text: 'N/A', description: 'Not in the ontology', level_class: 'badge-error' }],
		[LEVEL_FUNCTION_WORD, { text: 'FW', description: 'Function Word', level_class: 'badge-neutral' }],
	])

	const to_level_display = (level: number): LevelDisplay => UNLEVELED_DISPLAYS.get(level) ?? {
		text: `L${level}`,
		description: LEVEL_LABELS.get(level) ?? '',
		level_class: LEVEL_LABELS.has(level) ? `L${level}` : 'badge-neutral',
	}

	let display = $derived(to_level_display(level))
</script>

<span
	data-tip={include_tooltip ? display.description : undefined}
	class={['badge font-mono', SIZE_CLASSES[size], display.level_class, include_tooltip && 'tooltip tooltip-left']}
>
	{display.text}
</span>
