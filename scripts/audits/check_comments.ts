import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'

// Convention: code over comments (AGENTS.md, Philosophy 4). Most comments that only repeat the code
// can't be told apart from useful ones by a script; these few can.
const DOC_LINK = 'AGENTS.md#4-code-over-comments'

const SCRIPT_EXTENSIONS = ['.ts', '.js', '.mjs', '.svelte']

const GENERATED_FILES = /(^|\/)worker-configuration\.d\.ts$/

const GENERAL_DOCS_HOSTS = ['developer.mozilla.org', 'daisyui.com', 'playwright.dev', 'bun.sh', 'bun.com', 'svelte.dev', 'vitest.dev', 'tailwindcss.com']

export type CommentRule = 'docs_link' | 'ts_check' | 'numbered_step'

export type CommentFinding = {
	readonly file_path: string
	readonly line: number
	readonly rule: CommentRule
	readonly message: string
}

const MESSAGES: Record<CommentRule, string> = {
	docs_link: 'A bare link to general documentation: the code beside it already names the API. Remove it, or say what the link explains.',
	ts_check: '`// @ts-check` does nothing in a TypeScript file. Remove it.',
	numbered_step: 'A numbered step title: name the step with a function instead, or remove the title.',
}

const COMMENT_LINE = /^\s*\/\//
const DOCS_LINK_LINE = /^\s*(?:\/\/|<!--)\s*https?:\/\/([^/\s]+)\S*\s*(?:-->)?\s*$/
const TS_CHECK_LINE = /^\s*\/\/\s*@ts-check\s*$/
// Only a short title: a step that also gives a reason or an example is worth keeping.
const NUMBERED_STEP_LINE = /^\s*\/\/\s*\d+\.\s+[^():\-–—]+$/
const MAX_STEP_TITLE_WORDS = 6

function is_general_docs_host(host: string): boolean {
	return GENERAL_DOCS_HOSTS.some(docs_host => host === docs_host || host.endsWith(`.${docs_host}`))
}

function is_numbered_step_title({ lines, index }: { lines: string[], index: number }): boolean {
	const line = lines[index]
	if (!NUMBERED_STEP_LINE.test(line)) return false

	const title_words = line.replace(/^\s*\/\/\s*\d+\.\s+/, '').trim().split(/\s+/)
	const is_alone = !COMMENT_LINE.test(lines[index - 1] ?? '') && !COMMENT_LINE.test(lines[index + 1] ?? '')
	return is_alone && title_words.length <= MAX_STEP_TITLE_WORDS
}

function find_rule({ lines, index, is_typescript }: { lines: string[], index: number, is_typescript: boolean }): CommentRule | null {
	const line = lines[index]
	const docs_host = line.match(DOCS_LINK_LINE)?.[1]
	if (docs_host && is_general_docs_host(docs_host)) return 'docs_link'
	if (is_typescript && TS_CHECK_LINE.test(line)) return 'ts_check'
	if (is_numbered_step_title({ lines, index })) return 'numbered_step'
	return null
}

export function find_comment_findings({ file_path, content }: { file_path: string, content: string }): CommentFinding[] {
	if (GENERATED_FILES.test(file_path)) return []

	const lines = content.split('\n')
	const is_typescript = extname(file_path) === '.ts'
	return lines.flatMap((_, index) => {
		const rule = find_rule({ lines, index, is_typescript })
		return rule ? [{ file_path, line: index + 1, rule, message: MESSAGES[rule] }] : []
	})
}

function get_candidate_files() {
	const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
	return listed.split('\n').filter(path => path && SCRIPT_EXTENSIONS.includes(extname(path)))
}

function audit_comments() {
	console.log(`
============================================================
    💬 TaBiThA Comment Audit
============================================================
`)

	const files = get_candidate_files()
	console.log(`🔍 Checking ${files.length} .ts/.js/.svelte file(s) for comments a name or nothing would replace\n`)

	const findings = files.flatMap(file_path => find_comment_findings({ file_path, content: readFileSync(file_path, 'utf-8') }))
	if (findings.length === 0) {
		console.log('✅ 100% Clean! No bare docs links, @ts-check in TypeScript, or numbered step titles.\n')
		return true
	}

	const is_ci = process.env.GITHUB_ACTIONS === 'true'
	for (const { file_path, line, rule, message } of findings) {
		console.log(`[⚠️ comments: ${rule}]  📄 ${file_path}:${line}  💡 ${message}`)
		if (is_ci) {
			console.log(`::warning file=${file_path},line=${line},title=Comment (${rule})::${message} (docs: ${DOC_LINK})`)
		}
	}

	console.log(`\n📋 Summary: ${findings.length} comment(s) across ${new Set(findings.map(finding => finding.file_path)).size} file(s). 📚 ${DOC_LINK}\n`)
	return false
}

if (import.meta.main) {
	const passed = audit_comments()
	if (!passed) {
		process.exit(1)
	}
}
