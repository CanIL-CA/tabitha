import { $ } from 'bun'

/**
 * Runs sqlite3 for SQL headed to D1 and returns its output. sqlite3 3.50 and later write control
 * characters (such as line breaks in text) as unistr() calls, which D1 rejects, unless told
 * `--escape off`. Older versions, such as the one on GitHub's Ubuntu runners or from apt, don't know
 * that option and never write unistr().
 */
export async function run_sqlite3_for_d1(args: string[]): Promise<string> {
	const sqlite_version = await $`sqlite3 --version`.text()
	const output = await $`sqlite3 ${escape_off_args(sqlite_version)} ${args}`.text()
	if (output.includes('unistr(')) {
		throw new Error(`sqlite3 ${sqlite_version.split(' ')[0]} wrote unistr() calls, which D1 rejects, for: sqlite3 ${args.join(' ')}`)
	}
	return output
}

export function escape_off_args(sqlite_version: string): string[] {
	const [major, minor] = sqlite_version.split('.').map(Number)
	const supports_escape = major > 3 || major === 3 && minor >= 50
	return supports_escape ? ['--escape', 'off'] : []
}
