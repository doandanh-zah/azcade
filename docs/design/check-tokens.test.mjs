import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const directory = fileURLToPath(new URL('.', import.meta.url));
const baseline = JSON.parse(readFileSync(new URL('./tokens.json', import.meta.url), 'utf8'));
function check(mutate = () => {}) {
  // Keep temporary source copies on the same external SSD, never OS /tmp.
  const temporary = mkdtempSync(join(directory, '.token-test-'));
  try {
    for (const file of ['check-tokens.mjs', 'mobile-lean-source.json']) copyFileSync(join(directory, file), join(temporary, file));
    const tokens = structuredClone(baseline);
    mutate(tokens);
    writeFileSync(join(temporary, 'tokens.json'), JSON.stringify(tokens));
    return spawnSync(process.execPath, [join(temporary, 'check-tokens.mjs')], { encoding: 'utf8' });
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}
test('baseline preserves original mirror and all contrast checks', () => {
  const result = check();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /162 contrast pairs/);
  assert.equal(baseline.$extensions.azcade.figma.variables, 240);
  assert.equal(baseline.$extensions.azcade.figma.checksum, '4bc21265');
});
for (const [name, mutate, expected] of [
  ['legacy drift', t => { t.color.base.bg.$value = '#0C0C10'; }, /Figma mirror: checksum/],
  ['Lean color drift', t => { t.color.mobileLean.background.$value = '#0C0B0D'; }, /differs from verified mobile\/bg/],
  ['frame geometry drift', t => { t.spacing.leanRow.$value = 61; }, /differs from approved frame geometry/],
  ['invalid Lean type', t => { t.color.mobileLean.background.$type = 'dimension'; }, /differs from verified/],
  ['unresolved alias', t => { t.color.text.primary.$value = '{color.missing}'; }, /no token color.missing/],
  ['unrecorded Lean token', t => { t.color.mobileLean.extra = { $type: 'color', $value: '#000000' }; }, /Figma mirror: variables/],
]) test(name, () => {
  const result = check(mutate);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, expected);
});

test("Round 3 palette keeps public and workspace foregrounds readable", () => {
  for (const role of ["cream", "muted"]) {
    const result = check(t => { t.web.color.round3[role].$value = "#141414"; });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Round 3/);
  }
});
