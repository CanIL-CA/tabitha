import { defineParams } from '@sveltejs/kit/params'
import { TARGET_PROJECTS } from '@tabitha/domain/target'
import { parse_reference_number } from '@tabitha/domain'

export function is_book_name(param: string): boolean {
	// covers numbered books, e.g., 1 Chronicles, 3 John
	return /^[a-zA-Z0-3 ]+$/.test(param)
}

export function is_target_project(param: string): boolean {
	return (TARGET_PROJECTS as readonly string[]).includes(param)
}

export const params = defineParams({
	integer: parse_reference_number,
	valid_book: param => is_book_name(param) ? param : undefined,
	valid_project: param => is_target_project(param) ? param : undefined,
})
