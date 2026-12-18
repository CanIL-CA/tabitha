import { describe, expect, it } from 'bun:test'
import { find_comment_findings } from './check_comments'

function rules_in({ file_path = 'apps/editor/src/lib/example.ts', lines }: { file_path?: string, lines: string[] }) {
	return find_comment_findings({ file_path, content: lines.join('\n') }).map(({ line, rule }) => ({ line, rule }))
}

describe('find_comment_findings', () => {
	it('flags a bare link to general documentation, in script and in markup', () => {
		const lines = [
			'// https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText',
			'await navigator.clipboard.writeText(content)',
			'<!-- https://daisyui.com/components/modal -->',
		]
		expect(rules_in({ file_path: 'apps/editor/src/lib/CopyButton.svelte', lines })).toEqual([
			{ line: 1, rule: 'docs_link' },
			{ line: 3, rule: 'docs_link' },
		])
	})

	it('keeps a link to anything other than general documentation', () => {
		expect(rules_in({ lines: ['// https://github.com/vercel/turborepo/issues/5217'] })).toEqual([])
	})

	it('keeps a docs link that comes with an explanation', () => {
		expect(rules_in({ lines: ['// The fallback MDN describes: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine'] })).toEqual([])
	})

	it('flags @ts-check in a TypeScript file but not in a JavaScript one', () => {
		expect(rules_in({ lines: ['// @ts-check'] })).toEqual([{ line: 1, rule: 'ts_check' }])
		expect(rules_in({ file_path: 'packages/vite-config/index.js', lines: ['// @ts-check'] })).toEqual([])
	})

	it('flags a numbered step title on its own', () => {
		const lines = ['', '// 2. Verify SQLite3 CLI prerequisite', 'await check_sqlite_prerequisite()']
		expect(rules_in({ lines })).toEqual([{ line: 2, rule: 'numbered_step' }])
	})

	it('keeps a numbered step that goes on to give a reason or an example', () => {
		const lines = [
			'// 1. Node.js -- only required on Windows, where db_load.ts shells out to node',
			'const node_required = platform() === "win32"',
			'// 2. Exact match (e.g. Targets_English_2026-07-31.tabitha.sqlite.sql)',
			'const exact = find_exact()',
			'// 3. Install the Claude Code plugins',
			'// that the tracked settings enable',
			'await install_plugins()',
		]
		expect(rules_in({ lines })).toEqual([])
	})

	it('skips files a tool generates', () => {
		expect(rules_in({ file_path: 'apps/sources/worker-configuration.d.ts', lines: ['// @ts-check'] })).toEqual([])
	})
})
