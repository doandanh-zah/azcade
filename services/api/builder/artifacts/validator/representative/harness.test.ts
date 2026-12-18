import assert from 'node:assert/strict'
import {
  buildDockerRunArgs,
  parseContainerReport,
  REPRESENTATIVE_BUDGET,
  runWithRetry,
  type ValidationResult,
} from './harness.ts'

const SHA = 'a'.repeat(64)
const CERT = 'b'.repeat(64)

Deno.test('buildDockerRunArgs enforces hardened single-container budget', () => {
  const args = buildDockerRunArgs({
    containerName: 'azcade310-test',
    inputVolume: 'vol-in',
    inputFile: 'rep.apk',
    dbVolume: 'vol-db',
    toolchainVolume: 'vol-tc',
    expectedSha256: SHA,
  })
  assert.equal(args.includes('--network=none'), true)
  assert.equal(args.includes('--read-only'), true)
  assert.equal(args.includes('--cap-drop=ALL'), true)
  assert.equal(args.includes('--security-opt=no-new-privileges'), true)
  assert.equal(args.includes('--memory=2g'), true)
  assert.equal(args.includes('--memory-swap=2g'), true)
  assert.equal(args.includes('--cpus=2'), true)
  assert.equal(args.includes('--pids-limit=64'), true)
  assert.equal(args.includes('vol-in:/input:ro'), true)
  assert.equal(args.includes('vol-db:/db:ro'), true)
  assert.equal(args.includes('vol-tc:/tc:ro'), true)
  assert.equal(args.includes(REPRESENTATIVE_BUDGET.clamavImage), true)
  assert.equal(args.includes('--kill-after=5s'), true)
  assert.equal(args.includes('120s'), true)
})

Deno.test('parseContainerReport accepts complete bound PASS report', () => {
  const stdout = [
    `INPUT sha256=${SHA} bytes=110000000`,
    `ZIP_OK sha256=${SHA} file_bytes=110000000 entries=700 decoded_bytes=330000000 max_entry_bytes=58000000`,
    `MANIFEST_OK package_b64=${
      btoa('com.azcade.synthetic')
    } version_code=7 version_name_b64=${btoa('1.0.7')}`,
    `SIGNATURE_OK signer_sha256=${CERT}`,
    `DB_OK daily_version=28213 age_seconds=172800`,
    `OUTCOME=PASS sha256=${SHA}`,
    `CGROUP memory_peak=1300000000 oom_kill=0`,
  ].join('\n')
  const res = parseContainerReport(stdout, 0, false)
  assert.equal(res.outcome, 'PASS')
  assert.equal(res.packageName, 'com.azcade.synthetic')
  assert.equal(res.versionCode, 7)
  assert.equal(res.versionName, '1.0.7')
  assert.equal(res.signerSha256, CERT)
  assert.equal(res.memoryPeakBytes, 1300000000)
  assert.equal(res.oomKillCount, 0)
})

Deno.test('parseContainerReport fails closed when PASS omits required stage or mismatches hash', () => {
  const missingDb = [
    `INPUT sha256=${SHA} bytes=1024`,
    `ZIP_OK sha256=${SHA} file_bytes=1024 entries=4 decoded_bytes=2048 max_entry_bytes=512`,
    `MANIFEST_OK package_b64=${
      btoa('com.azcade.synthetic')
    } version_code=1 version_name_b64=${btoa('1.0')}`,
    `SIGNATURE_OK signer_sha256=${CERT}`,
    `OUTCOME=PASS sha256=${SHA}`,
  ].join('\n')
  assert.equal(
    parseContainerReport(missingDb, 0, false).outcome,
    'INDETERMINATE',
  )

  const badHash = [
    `INPUT sha256=${SHA} bytes=1024`,
    `ZIP_OK sha256=${
      'c'.repeat(64)
    } file_bytes=1024 entries=4 decoded_bytes=2048 max_entry_bytes=512`,
    `MANIFEST_OK package_b64=${
      btoa('com.azcade.synthetic')
    } version_code=1 version_name_b64=${btoa('1.0')}`,
    `SIGNATURE_OK signer_sha256=${CERT}`,
    `DB_OK daily_version=28213 age_seconds=100`,
    `OUTCOME=PASS sha256=${SHA}`,
  ].join('\n')
  assert.equal(parseContainerReport(badHash, 0, false).outcome, 'INDETERMINATE')
})

Deno.test('parseContainerReport separates REJECT from INDETERMINATE and OOM/timeout', () => {
  const rej = parseContainerReport(
    'OUTCOME=REJECT REASON=DECODED_BYTES_EXCEEDED\nCGROUP memory_peak=90000000 oom_kill=0\n',
    10,
    false,
  )
  assert.equal(rej.outcome, 'REJECT')
  assert.equal(rej.reason, 'DECODED_BYTES_EXCEEDED')

  const stale = parseContainerReport(
    'OUTCOME=INDETERMINATE REASON=CLAMAV_DB_STALE\nCGROUP memory_peak=90000000 oom_kill=0\n',
    20,
    false,
  )
  assert.equal(stale.outcome, 'INDETERMINATE')
  assert.equal(stale.reason, 'CLAMAV_DB_STALE')

  const timedOut = parseContainerReport('', 124, false)
  assert.equal(timedOut.outcome, 'INDETERMINATE')
  assert.equal(timedOut.reason, 'TIMEOUT_OR_KILLED')

  const oom = parseContainerReport('OUTCOME=PASS sha256=' + SHA, 137, true)
  assert.equal(oom.outcome, 'INDETERMINATE')
  assert.equal(oom.reason, 'OOM_KILLED')
})

Deno.test('runWithRetry retries INDETERMINATE once and never retries REJECT', async () => {
  const rec = await runWithRetry((attempt): Promise<ValidationResult> =>
    Promise.resolve(
      attempt === 1
        ? {
          outcome: 'INDETERMINATE',
          reason: 'CLAMAV_DB_STALE',
          exitCode: 20,
          oomKilled: false,
        }
        : {
          outcome: 'PASS',
          reason: 'VERIFIED',
          exitCode: 0,
          oomKilled: false,
        },
    )
  )
  assert.equal(rec.attempts, 2)
  assert.equal(rec.result.outcome, 'PASS')

  const defRej = await runWithRetry((): Promise<ValidationResult> =>
    Promise.resolve({
      outcome: 'REJECT',
      reason: 'MALWARE_DETECTED',
      exitCode: 10,
      oomKilled: false,
    })
  )
  assert.equal(defRej.attempts, 1)
  assert.equal(defRej.result.outcome, 'REJECT')
})
