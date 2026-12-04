/** Desired-state config for `tabitha.bible`'s DNS records and redirect rules, reconciled against
 * the live Cloudflare zone by `apply.ts`. This only covers the Cloudflare-hosted DNS zone -- the
 * domain's registrar (currently Porkbun, for the .bible TLD) is a separate, unaddressed concern;
 * this tool is named `dns` rather than `cloudflare-dns` so it isn't presumed to be Cloudflare-only
 * if registrar-level automation is ever added here too.
 */

/** Every redirect rule this tool manages carries a `description` starting with this prefix, so
 * `apply.ts` can find and replace only its own rules on re-apply without touching any other rule
 * that might already exist in the same ruleset phase (manually created, or added by something
 * else later). */
export const managed_rule_prefix = 'tabitha/tools/dns:'

export type DesiredDnsRecord = {
	type: 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX'
	/** Full hostname, e.g. `'www.tabitha.bible'`. */
	name: string
	content: string
	/** Whether traffic is proxied through Cloudflare (orange-clouded). Required for a `CNAME`
	 * that's meant to be intercepted by a Redirect Rule, since DNS-only traffic never reaches
	 * Cloudflare's rules engine. */
	proxied: boolean
}

export type DesiredRedirectRule = {
	/** Suffixed onto `managed_rule_prefix` to form the rule's full `description`, which doubles as
	 * its stable identity across re-applies. Keep this short and unique among the rules below. */
	ref: string
	/** Cloudflare rules-language match expression, e.g. `(http.host eq "www.tabitha.bible")`. */
	expression: string
	/** Rules-language expression producing the destination URL, e.g.
	 * `concat("https://tabitha.bible", http.request.uri.path)`. Always a dynamic expression here
	 * (never a static `target_url.value`) so the request path carries through. */
	target_url_expression: string
	status_code: 301 | 302
	preserve_query_string: boolean
}

export const desired_dns_records: DesiredDnsRecord[] = [
	// tabitha.bible is the canonical root (see the www backlog item for why); this CNAME exists
	// solely so Cloudflare has a hostname to intercept before the redirect rule below fires --
	// without it, www.tabitha.bible has no DNS record at all and fails with NXDOMAIN.
	{ type: 'CNAME', name: 'www.tabitha.bible', content: 'tabitha.bible', proxied: true },
]

export const desired_redirect_rules: DesiredRedirectRule[] = [
	{
		ref: 'www-to-apex',
		expression: '(http.host eq "www.tabitha.bible")',
		target_url_expression: 'concat("https://tabitha.bible", http.request.uri.path)',
		status_code: 301,
		preserve_query_string: true,
	},
	// Zone-wide, so every app subdomain redirects too. Listed after www-to-apex so a plain-HTTP
	// www request reaches the apex in one hop. Without this, http://tabitha.bible/ answers 200 and
	// Search Console reports it as an alternate of the https page.
	{
		ref: 'http-to-https',
		expression: '(not ssl)',
		target_url_expression: 'concat("https://", http.host, http.request.uri.path)',
		status_code: 301,
		preserve_query_string: true,
	},
]

export type DesiredBlockRule = {
	/** Same role as `DesiredRedirectRule.ref`. */
	ref: string
	/** Cloudflare rules-language match expression. Requests it matches get a 403 at the edge and
	 * never reach a Worker. */
	expression: string
}

/** Paths vulnerability scanners probe for leaked secrets, source control, WordPress, PHP, and debug
 * endpoints. No TaBiThA app serves any of them, so they're blocked zone-wide before a Worker runs and
 * Workers Issues stops reporting them as potential scans. The Free plan has no regex, so each is a
 * lowercase substring of the path. `%2f.git` catches the encoded-slash variant. */
const SCANNER_PATH_FRAGMENTS = ['/.git', '%2f.git', '/.svn', '/.env', '/.npmrc', '/.netrc', '/.s3cfg', '/.aws', '/.htaccess', '/wp-', '.php', '/actuator', '/_profiler']
const SCANNER_PATH_SUFFIXES = ['.log']

const scanner_path_expression = [
	...SCANNER_PATH_FRAGMENTS.map(fragment => `(lower(http.request.uri.path) contains "${fragment}")`),
	...SCANNER_PATH_SUFFIXES.map(suffix => `ends_with(lower(http.request.uri.path), "${suffix}")`),
].join(' or ')

/** Cloudflare also proxies HTTP(S) on alternate ports (8443, 2053, 8080, ...). No TaBiThA app is served
 * on one, and a request that arrives there carries the port in its host, which Better Auth's
 * `allowedHosts` rejects with a 500 on every path. Scanners probe these ports, so only 80 (for the
 * https redirect) and 443 pass. */
const standard_ports_expression = '(not cf.edge.server_port in {80 443})'

export const desired_block_rules: DesiredBlockRule[] = [
	{ ref: 'scanner-paths', expression: scanner_path_expression },
	{ ref: 'non-standard-ports', expression: standard_ports_expression },
]
