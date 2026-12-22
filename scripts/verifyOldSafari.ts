// Checks that no code a browser may be sent holds a regular expression an old Safari cannot parse.
// A pattern is never rewritten by the build, and a script that holds one the browser refuses does not
// run at all: the page that needs it never starts. An iPhone that stops at iOS 15 (6s, 7, first SE) is
// such a browser. Refused there, and so refused here:
//   - a lookbehind, `(?<=` or `(?<!` (Safari 16.4)
//   - the flags `v` (Safari 17) and `d` (Safari 15)
//   - modifiers inside a pattern, `(?i:` (newer than both)
//   - one group name used twice (Safari 17)
// A pattern built from a string (`new RegExp('…')`) fails when it runs, not when it is read, which is no
// better: a string that holds a lookbehind is refused too. Every file of the folders below is read, the
// server's own included: one rule, and nothing to tell apart.
//
// Usage: npx tsx scripts/verifyOldSafari.ts
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { PAYMENT_CLEARING, PAYMENT_CLEARING_LINES } from '../lib/orderReceipt'

let checks = 0
let failures = 0
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}
const root = join(__dirname, '..')

/** Every folder whose files a browser may be sent (pages, components and what they import). */
const FOLDERS = ['app', 'components', 'lib', 'context', 'hooks', 'stores', 'data']
const SOURCE = /\.(ts|tsx|js|jsx|mjs|cjs)$/

type Found = { line: number; why: string }

const LOOKBEHIND = ['(?<' + '=', '(?<' + '!']

/** What an old Safari refuses in one pattern, as `/body/flags`. */
function refusedIn(literal: string): string[] {
  const end = literal.lastIndexOf('/')
  const body = literal.slice(1, end)
  const flags = literal.slice(end + 1)
  const why: string[] = []
  if (LOOKBEHIND.some((mark) => body.includes(mark))) why.push('a lookbehind')
  if (flags.includes('v')) why.push('the flag v')
  if (flags.includes('d')) why.push('the flag d')
  // `(?i:`, `(?-i:`, `(?im-s:`: at least one letter or a minus between `(?` and `:`. `(?:` is a plain group
  if (/\(\?[a-z]*-?[a-z]+:|\(\?[a-z]+-:/.test(body)) why.push('modifiers inside the pattern')
  const names = [...body.matchAll(/\(\?<([A-Za-z_$][\w$]*)>/g)].map((m) => m[1])
  if (new Set(names).size !== names.length) why.push('a group name used twice')
  return why
}

/** Every pattern and every string of a source text that an old Safari would refuse. Comments are not read. */
function refusedInSource(name: string, text: string): Found[] {
  const kind = name.endsWith('.tsx') ? ts.ScriptKind.TSX : name.endsWith('.jsx') ? ts.ScriptKind.JSX : name.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, kind)
  const found: Found[] = []
  const lineOf = (node: ts.Node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const visit = (node: ts.Node) => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      for (const why of refusedIn(node.getText(file))) found.push({ line: lineOf(node), why })
    } else if (
      ts.isStringLiteralLike(node) || node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail || node.kind === ts.SyntaxKind.JsxText
    ) {
      if (LOOKBEHIND.some((mark) => node.getText(file).includes(mark))) found.push({ line: lineOf(node), why: 'a lookbehind in a string' })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

// --- the reader itself: it finds what it must, and nothing else ---
{
  const one = (text: string) => refusedInSource('sample.ts', text).map((f) => f.why)
  const behind = '(?<' + '=\\.) '
  const notBehind = '(?<' + '!a)b'
  check('reader: a lookbehind in a pattern is found, with its line', (() => { const f = refusedInSource('sample.ts', `const a = 1\nconst b = 'x. y'.split(/${behind}/)\n`); return f.length === 1 && f[0].line === 2 && f[0].why === 'a lookbehind' })())
  check('reader: a negative lookbehind is found', one(`export const r = /${notBehind}/g`).join() === 'a lookbehind')
  check('reader: a lookbehind in a string or a template (a pattern built when it runs) is found', one(`new RegExp('${notBehind}')`).length === 1 && one('const n = 1; new RegExp(`${n}' + notBehind + '`)').length === 1)
  check('reader: the flags v and d are found, and the old flags are not', one('const r = /a/v').join() === 'the flag v' && one('const r = /a/dg').join() === 'the flag d' && one('const r = /a/gimsuy').length === 0)
  check('reader: modifiers inside a pattern are found', one('const r = /(?i:a)b/').length === 1 && one('const r = /(?-i:a)b/').length === 1 && one('const r = /(?im-s:a)b/').length === 1)
  check('reader: a group name used twice is found', one('const r = /(?<y>a)|(?<y>b)/').join() === 'a group name used twice')
  check('reader: what every Safari reads is let through (a plain group, a named group, a lookahead, a property escape)', one('const r = [/(?:a)b/, /(?<year>\\d{4})-(?<month>\\d\\d)/, /a(?=b)/, /a(?!b)/, /\\p{L}+/u, /a.b/s]').length === 0)
  check('reader: a comment that names a lookbehind is not code', one(`// never write ${behind} here\n/* nor ${notBehind} */\nexport const a = 1`).length === 0)
  check('reader: a division is not a pattern', one('const d = 2, v = 4, q = 8 / v / d').length === 0)
  check('reader: JSX is read (a pattern inside a component)', refusedInSource('sample.tsx', `export const C = () => <p>{'a. b'.split(/${behind}/).length}</p>`).length === 1)
}

// --- the site's own code ---
{
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === 'node_modules' || entry.startsWith('.')) continue
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (SOURCE.test(entry)) files.push(full)
    }
  }
  const present = FOLDERS.filter((folder) => { try { return statSync(join(root, folder)).isDirectory() } catch { return false } })
  for (const folder of present) walk(join(root, folder))
  const names = files.map((f) => relative(root, f))
  check('the folders a browser is sent code from are all read', ['app', 'components', 'lib', 'context', 'hooks', 'stores'].every((folder) => present.includes(folder)), present.join(', '))
  check('the walk found the code (hundreds of files, the checkout\'s among them)', files.length > 200 && ['lib/orderReceipt.ts', 'lib/checkoutPage.ts', 'components/checkout/CheckoutPage.tsx', 'components/checkout/DonePage.tsx', 'app/pay/[token]/page.tsx'].every((n) => names.includes(n)), String(files.length))
  const bad: string[] = []
  for (const full of files) {
    for (const f of refusedInSource(full, readFileSync(full, 'utf8'))) bad.push(`${relative(root, full)}:${f.line} (${f.why})`)
  }
  check('no pattern in the site\'s code is one an old Safari refuses', bad.length === 0, bad.slice(0, 10).join('; '))
}

// --- the one that was there: the receipt's lines for a clearing bank payment ---
{
  const lines = PAYMENT_CLEARING_LINES as readonly string[] | undefined
  check('receipt: the clearing words are kept as three sentences, and the done page\'s one paragraph is those, joined', Array.isArray(lines) && lines.length === 3 && lines.join(' ') === PAYMENT_CLEARING && lines.every((line) => line.endsWith('.') && line.length <= 40))
  const source = readFileSync(join(root, 'lib/orderReceipt.ts'), 'utf8')
  check('receipt: its lines are that list, never a sentence cut by a pattern', /payment: clearing \? \[\.\.\.PAYMENT_CLEARING_LINES\] : paymentLines\(payment, cancelled\)/.test(source) && !/PAYMENT_CLEARING\.split/.test(source))
}

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
