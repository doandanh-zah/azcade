export const REPRESENTATIVE_BUDGET = {
  clamavImage:
    'clamav/clamav:1.5.5_base-debian13-slim@sha256:e0fd14a48dc3188cf87fd366c444492257525066d4ab37b9b6a2d4365104be80',
  memory: '2g',
  memorySwap: '2g',
  cpus: '2',
  pidsLimit: 64,
  scratchTmpfs: '/work:rw,noexec,nosuid,nodev,size=512m,uid=1000,gid=1000',
  timeoutSeconds: 120,
  killAfterSeconds: 5,
  maxFileBytes: 134_217_728,
  maxEntries: 4096,
  maxEntryBytes: 134_217_728,
  maxDecodedBytes: 469_762_048,
  maxDbAgeSeconds: 259_200,
  javaBinSha256:
    'd084299892bd3e7475539f726b3296b5a0cbc69c03de356ec2a6f30eee35edb2',
  apksignerJarSha256:
    '2defad215d7ff52968a409cde528cdaef7918b115e276b8e3378ca7a178e4180',
} as const

export type Outcome = 'PASS' | 'REJECT' | 'INDETERMINATE'

export type ValidationResult = {
  outcome: Outcome
  reason: string
  exitCode: number
  oomKilled: boolean
  sha256?: string
  fileBytes?: number
  entries?: number
  decodedBytes?: number
  packageName?: string
  versionCode?: number
  versionName?: string
  signerSha256?: string
  dailyVersion?: number
  dailyAgeSeconds?: number
  memoryPeakBytes?: number
  oomKillCount?: number
}

export type DockerRunOptions = {
  containerName: string
  inputVolume: string
  inputFile: string
  dbVolume: string
  toolchainVolume: string
  expectedSha256?: string
  maxDbAgeSeconds?: number
  timeoutSeconds?: number
  extraEnv?: Record<string, string>
}

function decodeBase64Utf8(value: string): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(value), (c) => c.charCodeAt(0)),
    )
  } catch {
    return undefined
  }
}

export function buildDockerRunArgs(opts: DockerRunOptions): string[] {
  const timeoutSec = opts.timeoutSeconds ?? REPRESENTATIVE_BUDGET.timeoutSeconds
  const maxDbAge = opts.maxDbAgeSeconds ?? REPRESENTATIVE_BUDGET.maxDbAgeSeconds
  const envArgs: string[] = [
    '-e',
    `INPUT_PATH=/input/${opts.inputFile}`,
    '-e',
    `MAX_FILE_BYTES=${REPRESENTATIVE_BUDGET.maxFileBytes}`,
    '-e',
    `MAX_ENTRIES=${REPRESENTATIVE_BUDGET.maxEntries}`,
    '-e',
    `MAX_ENTRY_BYTES=${REPRESENTATIVE_BUDGET.maxEntryBytes}`,
    '-e',
    `MAX_DECODED_BYTES=${REPRESENTATIVE_BUDGET.maxDecodedBytes}`,
    '-e',
    `MAX_DB_AGE_SECONDS=${maxDbAge}`,
    '-e',
    `PIN_JAVA_SHA256=${REPRESENTATIVE_BUDGET.javaBinSha256}`,
    '-e',
    `PIN_APKSIGNER_SHA256=${REPRESENTATIVE_BUDGET.apksignerJarSha256}`,
  ]
  if (opts.expectedSha256) {
    envArgs.push('-e', `EXPECTED_SHA256=${opts.expectedSha256}`)
  }
  if (opts.extraEnv) {
    for (const [k, v] of Object.entries(opts.extraEnv)) {
      envArgs.push('-e', `${k}=${v}`)
    }
  }
  return [
    'run',
    '--name',
    opts.containerName,
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=1000:1000',
    `--memory=${REPRESENTATIVE_BUDGET.memory}`,
    `--memory-swap=${REPRESENTATIVE_BUDGET.memorySwap}`,
    `--cpus=${REPRESENTATIVE_BUDGET.cpus}`,
    `--pids-limit=${REPRESENTATIVE_BUDGET.pidsLimit}`,
    '--tmpfs',
    REPRESENTATIVE_BUDGET.scratchTmpfs,
    '-v',
    `${opts.inputVolume}:/input:ro`,
    '-v',
    `${opts.dbVolume}:/db:ro`,
    '-v',
    `${opts.toolchainVolume}:/tc:ro`,
    ...envArgs,
    '--entrypoint',
    '/usr/bin/timeout',
    REPRESENTATIVE_BUDGET.clamavImage,
    `--kill-after=${REPRESENTATIVE_BUDGET.killAfterSeconds}s`,
    `${timeoutSec}s`,
    '/usr/bin/bash',
    '/tc/src/container-validate.sh',
  ]
}

export function parseContainerReport(
  stdout: string,
  exitCode: number,
  oomKilled: boolean,
): ValidationResult {
  const cgroup = /CGROUP memory_peak=(\d+) oom_kill=(\d+)/.exec(stdout)
  const memoryPeakBytes = cgroup ? Number(cgroup[1]) : undefined
  const oomKillCount = cgroup ? Number(cgroup[2]) : undefined

  const base = { exitCode, oomKilled, memoryPeakBytes, oomKillCount }
  if (oomKilled || (oomKillCount !== undefined && oomKillCount > 0)) {
    return { ...base, outcome: 'INDETERMINATE', reason: 'OOM_KILLED' }
  }
  if (exitCode === 124 || exitCode === 137) {
    return { ...base, outcome: 'INDETERMINATE', reason: 'TIMEOUT_OR_KILLED' }
  }

  const input = /INPUT sha256=([a-f0-9]{64}) bytes=(\d+)/.exec(stdout)
  const zip =
    /ZIP_OK sha256=([a-f0-9]{64}) file_bytes=(\d+) entries=(\d+) decoded_bytes=(\d+)/
      .exec(stdout)
  const manifest =
    /MANIFEST_OK package_b64=([A-Za-z0-9+/=]+) version_code=(\d+) version_name_b64=([A-Za-z0-9+/=]+)/
      .exec(stdout)
  const sig = /SIGNATURE_OK signer_sha256=([a-fA-F0-9]{64})/.exec(stdout)
  const db = /DB_OK daily_version=(\d+) age_seconds=(\d+)/.exec(stdout)
  const reject = /OUTCOME=REJECT REASON=([A-Z0-9_]+)/.exec(stdout)
  const indet = /OUTCOME=INDETERMINATE REASON=([A-Z0-9_]+)/.exec(stdout)
  const pass = /OUTCOME=PASS sha256=([a-f0-9]{64})/.exec(stdout)

  const meta: Partial<ValidationResult> = {
    sha256: input?.[1],
    fileBytes: input ? Number(input[2]) : undefined,
    entries: zip ? Number(zip[3]) : undefined,
    decodedBytes: zip ? Number(zip[4]) : undefined,
    packageName: manifest ? decodeBase64Utf8(manifest[1]) : undefined,
    versionCode: manifest ? Number(manifest[2]) : undefined,
    versionName: manifest ? decodeBase64Utf8(manifest[3]) : undefined,
    signerSha256: sig?.[1].toLowerCase(),
    dailyVersion: db ? Number(db[1]) : undefined,
    dailyAgeSeconds: db ? Number(db[2]) : undefined,
  }

  if (exitCode === 10 && reject) {
    return { ...base, ...meta, outcome: 'REJECT', reason: reject[1] }
  }
  if (exitCode === 20 && indet) {
    return { ...base, ...meta, outcome: 'INDETERMINATE', reason: indet[1] }
  }
  if (
    exitCode === 0 && pass && input && zip && manifest && sig && db &&
    pass[1] === input[1] && zip[1] === input[1] &&
    meta.packageName && meta.versionName
  ) {
    return { ...base, ...meta, outcome: 'PASS', reason: 'VERIFIED' }
  }
  return {
    ...base,
    ...meta,
    outcome: 'INDETERMINATE',
    reason: indet?.[1] ?? 'INCOMPLETE_REPORT',
  }
}

export async function runWithRetry(
  runAttempt: (attempt: number) => Promise<ValidationResult>,
  maxAttempts = 2,
): Promise<{ result: ValidationResult; attempts: number }> {
  let last: ValidationResult | undefined
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    last = await runAttempt(attempt)
    if (last.outcome !== 'INDETERMINATE') {
      return { result: last, attempts: attempt }
    }
  }
  return {
    result: last ?? {
      outcome: 'INDETERMINATE',
      reason: 'NO_ATTEMPTS',
      exitCode: 20,
      oomKilled: false,
    },
    attempts: maxAttempts,
  }
}
