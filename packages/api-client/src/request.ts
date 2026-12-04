import { error } from '@sveltejs/kit'

/** What a body parser returns when the body is valid JSON but not the shape its endpoint takes. */
export type BodyProblem = { problem: string }

/**
 * Reads a request's JSON body and hands it to `parse`, which returns the endpoint's typed input or a
 * `BodyProblem`. A body that isn't JSON, or that `parse` rejects, ends the request with a 400 carrying
 * the problem, so a malformed request never reaches the endpoint's logic as a 500.
 */
export async function read_json_body<T>({ request, parse }: { request: Request, parse: (body: unknown) => T | BodyProblem }): Promise<T> {
	const body: unknown = await request.json().catch(() => undefined)
	if (body === undefined) error(400, 'The request body must be JSON')

	const parsed = parse(body)
	if (is_body_problem(parsed)) error(400, parsed.problem)

	return parsed
}

/** Whether `body` is a JSON object (not null, not an array), so a parser can read its fields. */
export function is_json_object(body: unknown): body is Record<string, unknown> {
	return typeof body === 'object' && body !== null && !Array.isArray(body)
}

function is_body_problem<T>(parsed: T | BodyProblem): parsed is BodyProblem {
	return is_json_object(parsed) && 'problem' in parsed
}
