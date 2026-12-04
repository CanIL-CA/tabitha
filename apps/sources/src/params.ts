import { defineParams } from '@sveltejs/kit/params'
import { find_source_text } from '@tabitha/domain'

// Canonical spelling only, so `String(number)` gives back the URL: `010` or `1e1` doesn't match.
const REFERENCE_NUMBER = /^(?:0|[1-9][0-9]*)$/

export function parse_reference_number(param: string): number | undefined {
	return REFERENCE_NUMBER.test(param) ? Number(param) : undefined
}

export const params = defineParams({
	// Returns the registry's spelling, so routes and queries always see `Bible`, even for `/bible`.
	source_text: param => find_source_text(param),
	reference_number: parse_reference_number,
})
