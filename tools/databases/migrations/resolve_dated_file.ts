import { Glob } from 'bun'
import { parse_dated_name, sort_by_run } from '@tabitha/domain/patterns'
import { create_logger } from './log'

const log = create_logger('File resolution')

/**
 * Resolves a dated file by exact match first (`{dir}/{prefix}_{run}.{ext}`), falling back to the
 * latest run's `{dir}/{prefix}_<run>.{ext}` file when this run has none. Returns undefined if no
 * file of `{prefix}` exists at all.
 */
export async function resolve_dated_file({ dir, prefix, run, ext, silent = false }: {
	dir: string
	prefix: string
	run: string
	ext: string
	silent?: boolean
}): Promise<string | undefined> {
	const exact_path = `${dir}/${prefix}_${run}.${ext}`
	if (await Bun.file(exact_path).exists()) return exact_path

	const latest = latest_dated_file({ dir, family: prefix, ext })
	if (!latest) return undefined

	if (!silent) log.warn(`Exact file ${prefix}_${run}.${ext} not found in ${dir}. Using fallback: ${latest}`)
	return `${dir}/${latest}`
}

/**
 * The latest run's `{family}_<run>.{ext}` filename in `dir`, skipping `except_run`. Matching the
 * parsed family, not a prefix, keeps `Sources` from ever matching `Sources_Complex_<run>`.
 */
export function latest_dated_file({ dir, family, ext, except_run }: {
	dir: string
	family: string
	ext: string
	except_run?: string
}): string | undefined {
	// Scanning from `dir` (rather than baking it into the pattern) keeps each match a bare filename:
	// Bun's Glob otherwise returns the traversed directory with the OS-native separator, which broke
	// on Windows (backslash) despite a forward-slash pattern.
	const files = Array.from(new Glob(`${family}_*.${ext}`).scanSync(dir)).filter(file => {
		const parsed = parse_dated_name(file)
		return parsed?.family === family && parsed.extension === ext && parsed.run !== except_run
	})
	return sort_by_run(files).pop()
}
