// The grep check for issue #27: UI code takes colors, sizes and spacing from the theme only.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const APP_ROOT = join(__dirname, '..')
const SCANNED = ['app', 'components/ui']
// Vector data on the 24 dp icon grid, not layout.
const IGNORED = ['components/ui/icon-paths.ts']

const RULES: [string, RegExp][] = [
  ['hex color', /#[0-9a-fA-F]{3,8}\b/],
  ['rgb color', /\brgba?\(/],
  [
    'numeric style value',
    /\b(width|height|min(Width|Height)|max(Width|Height)|padding\w*|margin\w*|gap|rowGap|columnGap|top|left|right|bottom|border\w*Radius|borderWidth|fontSize|lineHeight|letterSpacing|opacity)\s*:\s*-?\d/,
  ],
  ['deprecated faction color', /faction/i],
]

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('UI code uses tokens only', () => {
  const files = SCANNED.flatMap((dir) => sourceFiles(join(APP_ROOT, dir))).filter(
    (file) => !IGNORED.includes(relative(APP_ROOT, file)),
  )

  it('scans the UI folders', () => {
    expect(files.length).toBeGreaterThan(5)
  })

  it.each(RULES)('has no %s', (_rule, pattern) => {
    const hits = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, at: `${relative(APP_ROOT, file)}:${index + 1}` }))
        .filter(({ line }) => pattern.test(line))
        .map(({ at, line }) => `${at}  ${line.trim()}`),
    )
    expect(hits).toEqual([])
  })
})
