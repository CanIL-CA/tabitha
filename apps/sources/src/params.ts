import { defineParams } from '@sveltejs/kit/params'
import { find_source_text, parse_reference_number } from '@tabitha/domain'

export const params = defineParams({
	// Returns the registry's spelling, so routes and queries always see `Bible`, even for `/bible`.
	source_text: param => find_source_text(param),
	reference_number: parse_reference_number,
})
