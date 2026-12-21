import type { ValidationSeverity, ValidationIssue } from './issues'
import type { ValidateEncodingOptions } from './shared'
import { check_alternates } from './alternates'
import { check_noun_list } from './noun_list'
import { check_concept_level } from './concept_level'
import { check_case_frames } from './case_frames'
import { check_phrase_structure } from './phrase_structure'
import { check_brackets } from './brackets'
import { check_unset_features } from './unset_features'

export type ValidationResult = {
	errors: ValidationIssue[]
	warnings: ValidationIssue[]
}

const SEVERITY_BY_CHECK: Record<ValidationIssue['check'], ValidationSeverity> = {
	bracket: 'error',
	unset_feature: 'error',
	phrase_structure: 'error',
	case_frame: 'warning',
	alternate: 'warning',
	noun_list: 'warning',
	concept_level: 'warning',
}

export function validate_encoding({ source_entities, senses }: ValidateEncodingOptions): ValidationResult {
	const issues: ValidationIssue[] = [
		...check_brackets({ source_entities }),
		...check_unset_features({ source_entities }),
		...check_phrase_structure({ source_entities }),
		...check_case_frames({ source_entities, senses }),
		...check_alternates({ source_entities }),
		...check_noun_list({ source_entities }),
		...check_concept_level({ source_entities, senses }),
	]

	return {
		errors: issues.filter(({ check }) => SEVERITY_BY_CHECK[check] === 'error'),
		warnings: issues.filter(({ check }) => SEVERITY_BY_CHECK[check] === 'warning'),
	}
}
