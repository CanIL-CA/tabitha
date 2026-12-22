import { audience_numbers } from '@tabitha/domain/target'
import { SEGMENTS, type Segment } from './engine'
import { SOURCE_TEXTS_BY_INDEX } from '@tabitha/domain'

export type GenerateJob = {
	source: number
	book: number
	chapter: number
	verse: number
	encoding: string
	previous_encoding: string
	audience: number
	segment: Segment
}

type ParseResult = { job: GenerateJob } | { error: string }

type BatchParseResult = { jobs: GenerateJob[] } | { error: string }

// A warm engine takes well under 100 ms a verse, and a fresh one about 5 s of CPU to start, so a full
// batch stays well inside the Worker's 30 s CPU limit.
export const MAX_BATCH_JOBS = 100

function is_positive_integer(value: unknown): value is number {
	return Number.isInteger(value) && (value as number) > 0
}

function is_segment(value: unknown): value is Segment {
	return typeof value === 'string' && Object.hasOwn(SEGMENTS, value)
}

const AUDIENCE_NUMBERS = audience_numbers('English')

export function parse_generate_request(body: unknown): ParseResult {
	if (typeof body !== 'object' || body === null) return { error: 'Expected a JSON object' }
	const { source, book, chapter, verse, encoding, previous_encoding = '', audience = 1, segment = 'last' } = body as Record<string, unknown>

	if (!is_positive_integer(source) || !SOURCE_TEXTS_BY_INDEX[Number(source)]) return { error: 'source must be a valid positive integer' }
	if (!is_positive_integer(book) || !is_positive_integer(chapter) || !is_positive_integer(verse)) return { error: 'book, chapter and verse must be positive integers' }
	if (typeof encoding !== 'string' || encoding.trim() === '') return { error: 'encoding must be a non-empty string' }
	if (typeof previous_encoding !== 'string') return { error: 'previous_encoding must be a string' }
	if (!AUDIENCE_NUMBERS.includes(audience as number)) return { error: `audience must be one of ${AUDIENCE_NUMBERS.join(', ')}` }
	if (!is_segment(segment)) return { error: `segment must be one of ${Object.keys(SEGMENTS).join(', ')}` }

	return { job: { source, book, chapter, verse, encoding, previous_encoding, audience: audience as number, segment } }
}

/** Many verses in one call: a request can reach only 32 Workers through service bindings, so callers can't make one call a verse. */
export function parse_generate_batch_request(body: unknown): BatchParseResult {
	const jobs = (body as { jobs?: unknown } | null)?.jobs
	if (!Array.isArray(jobs) || jobs.length === 0) return { error: 'Expected { jobs: [...] } with at least one job' }
	if (jobs.length > MAX_BATCH_JOBS) return { error: `At most ${MAX_BATCH_JOBS} jobs per batch` }

	const parsed_jobs: GenerateJob[] = []
	for (const [index, job] of jobs.entries()) {
		const parsed = parse_generate_request(job)
		if ('error' in parsed) return { error: `jobs[${index}]: ${parsed.error}` }
		parsed_jobs.push(parsed.job)
	}
	return { jobs: parsed_jobs }
}
