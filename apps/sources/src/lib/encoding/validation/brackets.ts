import { is_boundary_end, is_boundary_start } from '#lib/encoding/entity_filters.js'
import type { PageSourceEntity } from '#lib/types.js'
import type { BracketIssue } from './issues'

const CLOSING_BRACKET_BY_OPENING: Record<string, string> = { '{': '}', '[': ']', '(': ')' }

// The brackets are matched on their own, without the structure, since structure_entities pairs them by order and ignores their kind.
export function check_brackets({ source_entities }: { source_entities: PageSourceEntity[] }): BracketIssue[] {
	const open_brackets: PageSourceEntity[] = []
	const issues: BracketIssue[] = []

	for (const entity of source_entities) {
		if (is_boundary_start(entity)) {
			open_brackets.push(entity)
		} else if (is_boundary_end(entity)) {
			const opener = open_brackets.pop()
			if (!opener) {
				issues.push({ check: 'bracket', reason: 'unmatched', entity_id: entity.id, bracket: entity.value })
			} else if (CLOSING_BRACKET_BY_OPENING[opener.value] !== entity.value) {
				issues.push({ check: 'bracket', reason: 'mismatched', entity_id: entity.id, bracket: entity.value, opened_with: opener.value })
			}
		}
	}

	const unclosed = open_brackets.map((opener): BracketIssue => ({ check: 'bracket', reason: 'unclosed', entity_id: opener.id, bracket: opener.value }))
	return [...issues, ...unclosed]
}
