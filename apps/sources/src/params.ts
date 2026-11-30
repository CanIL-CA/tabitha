import { defineParams } from '@sveltejs/kit/params'
import { find_source_text } from '@tabitha/types/source'

// Returns the registry's spelling, so routes and queries always see `Bible`, even for `/bible`.
export const params = defineParams({
	source_text: param => find_source_text(param),
})
