import { is_boundary_end, is_boundary_start } from '#lib/encoding/entity_filters.js'
import type { PageSourceEntity } from '#lib/types.js'
import type { AlternateIssue } from './issues'
import { get_feature_value, type ClauseOptions } from './shared'

function is_clause_start(entity: PageSourceEntity): boolean {
	return entity.category === 'Clause' && is_boundary_start(entity)
}

type AlternateRule = {
	previous?: string[]
	next?: string[]
}

const RHETORICAL_QUESTIONS = [
	'Content Rhetorical Question',
	"Accusatory Yes-No Question Expects 'Yes'",
	"Emphatic Yes-No Question Expects 'Yes'",
	"Instructional Yes-No Question Expects 'Yes'",
	"Reflective Yes-No Question Expects 'Yes'",
	"Assertive Yes-No Question Expects 'Yes'",
	"Persuasive Yes-No Question Expects 'Yes'",
	"Yes-No Question Expects 'No'",
]

const RHETORICAL_QUESTION_RULES: Record<string, AlternateRule> = {
	...Object.fromEntries(RHETORICAL_QUESTIONS.map(value => [value, { next: ['Equivalent Statement'] }])),
	'Equivalent Statement': { previous: RHETORICAL_QUESTIONS },
}

const ALTERNATIVE_ANALYSIS_RULES: Record<string, AlternateRule> = {
	'Primary Analysis': { next: ['First Alternative Analysis'] },
	'First Alternative Analysis': { previous: ['Primary Analysis'] },
	'Second Alternative Analysis': { previous: ['First Alternative Analysis'] },
	'Third Alternative Analysis': { previous: ['Second Alternative Analysis'] },
	'Fourth Alternative Analysis': { previous: ['Third Alternative Analysis'] },
	'Fifth Alternative Analysis': { previous: ['Fourth Alternative Analysis'] },
	'Literal Alternate': { next: ['Dynamic Alternate'] },
	'Dynamic Alternate': { previous: ['Literal Alternate'] },
	'Biblical Units': { next: ['Contemporary Units'] },
	'Contemporary Units': { previous: ['Biblical Units'] },
}

// A complex version comes first, then its simple version. Each version is either a Single sentence or a sequence of First, Coordinate and Last sentences.
// The number of simple clauses is unrelated to the number of complex ones, so a complex version can be followed by either kind of simple version.
const COMPLEX_SINGLE = 'Single Sentence - Complex Vocabulary Alternate'
const COMPLEX_FIRST = 'First Sentence - Complex Vocabulary Alternate'
const COMPLEX_COORDINATE = 'Coordinate Sentence - Complex Vocabulary Alternate'
const COMPLEX_LAST = 'Last Sentence - Complex Vocabulary Alternate'
const SIMPLE_SINGLE = 'Single Sentence - Simple Vocabulary Alternate'
const SIMPLE_FIRST = 'First Sentence - Simple Vocabulary Alternate'
const SIMPLE_COORDINATE = 'Coordinate Sentence - Simple Vocabulary Alternate'
const SIMPLE_LAST = 'Last Sentence - Simple Vocabulary Alternate'

const COMPLEX_VERSION_ENDINGS = [COMPLEX_SINGLE, COMPLEX_LAST]
const SIMPLE_VERSION_STARTS = [SIMPLE_SINGLE, SIMPLE_FIRST]

const VOCABULARY_ALTERNATE_RULES: Record<string, AlternateRule> = {
	[COMPLEX_SINGLE]: { next: SIMPLE_VERSION_STARTS },
	[COMPLEX_FIRST]: { next: [COMPLEX_COORDINATE, COMPLEX_LAST] },
	[COMPLEX_COORDINATE]: { previous: [COMPLEX_FIRST, COMPLEX_COORDINATE], next: [COMPLEX_COORDINATE, COMPLEX_LAST] },
	[COMPLEX_LAST]: { previous: [COMPLEX_FIRST, COMPLEX_COORDINATE], next: SIMPLE_VERSION_STARTS },
	[SIMPLE_SINGLE]: { previous: COMPLEX_VERSION_ENDINGS },
	[SIMPLE_FIRST]: { previous: COMPLEX_VERSION_ENDINGS, next: [SIMPLE_COORDINATE, SIMPLE_LAST] },
	[SIMPLE_COORDINATE]: { previous: [SIMPLE_FIRST, SIMPLE_COORDINATE], next: [SIMPLE_COORDINATE, SIMPLE_LAST] },
	[SIMPLE_LAST]: { previous: [SIMPLE_FIRST, SIMPLE_COORDINATE] },
}

const ALTERNATE_RULES_BY_FEATURE: Record<string, Record<string, AlternateRule>> = {
	'Alternative Analysis': ALTERNATIVE_ANALYSIS_RULES,
	'Vocabulary Alternate': VOCABULARY_ALTERNATE_RULES,
	'Rhetorical Question': RHETORICAL_QUESTION_RULES,
}

function find_next_sibling_clause({ source_entities, clause }: ClauseOptions): PageSourceEntity | undefined {
	const end_id = source_entities.findIndex(entity => is_boundary_end(entity) && entity.parent_id === clause.id)
	if (end_id < 0) return undefined

	const candidate = source_entities[end_id + 1]
	if (!candidate) return undefined
	if (!is_clause_start(candidate)) return undefined

	return candidate.parent_id === clause.parent_id ? candidate : undefined
}

function find_previous_sibling_clause({ source_entities, clause }: ClauseOptions): PageSourceEntity | undefined {
	const candidate = source_entities[clause.id - 1]
	if (!candidate) return undefined
	if (!is_boundary_end(candidate)) return undefined

	const opener = source_entities[candidate.parent_id]
	if (!opener) return undefined
	if (!is_clause_start(opener)) return undefined

	return opener.parent_id === clause.parent_id ? opener : undefined
}

function find_clause_alternate_issues({ source_entities, clause }: ClauseOptions): AlternateIssue[] {
	const next = find_next_sibling_clause({ source_entities, clause })
	const previous = find_previous_sibling_clause({ source_entities, clause })

	return Object.entries(ALTERNATE_RULES_BY_FEATURE).flatMap(([feature_name, rules_by_value]) => {
		const value = get_feature_value({ entity: clause, feature_name })
		const { previous: expected_previous, next: expected_next } = rules_by_value[value] ?? {}

		const neighbor_value = (neighbor: PageSourceEntity | undefined) =>
			neighbor ? get_feature_value({ entity: neighbor, feature_name }) : ''

		const issues: AlternateIssue[] = []
		if (expected_previous && !expected_previous.includes(neighbor_value(previous))) {
			issues.push({ check: 'alternate', entity_id: clause.id, feature_name, value, expected: { direction: 'before', values: expected_previous } })
		}
		if (expected_next && !expected_next.includes(neighbor_value(next))) {
			issues.push({ check: 'alternate', entity_id: clause.id, feature_name, value, expected: { direction: 'after', values: expected_next } })
		}
		return issues
	})
}

export function check_alternates({ source_entities }: { source_entities: PageSourceEntity[] }): AlternateIssue[] {
	return source_entities
		.filter(is_clause_start)
		.flatMap(clause => find_clause_alternate_issues({ source_entities, clause }))
}
