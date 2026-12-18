import { createHash } from 'node:crypto'
import {
  buildDockerRunArgs,
  parseContainerReport,
  REPRESENTATIVE_BUDGET,
  runWithRetry,
  type ValidationResult,
} from './harness.ts'

const SSD = Deno.env.get('AZCADE_SSD_ROOT') ??
  '/Volumes/Extreme SSD/Project Code'
const TMP = Deno.env.get('TMPDIR') ?? `${SSD}/.azcade-orchestration/tmp`
const DOCKER_HOST = `unix://${SSD}/.az194/colima/p194b/docker.sock`
const DOCKER_CONFIG = `${SSD}/.az194/docker`
const SDK = `${SSD}/.android-sdk/build-tools/37.0.0`
const ANDROID_JAR = `${SSD}/.android-sdk/platforms/android-37.0/android.jar`
const JDK_HOST =
  '/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home/bin'
const IMG = REPRESENTATIVE_BUDGET.clamavImage
const DOCKER_ENV = { DOCKER_HOST, DOCKER_CONFIG }

async function exec(
  cmd: string,
  args: string[],
  env?: Record<string, string>,
  stdinBytes?: Uint8Array,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = new Deno.Command(cmd, {
    args,
    env,
    stdin: stdinBytes ? 'piped' : 'null',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn()
  if (stdinBytes) {
    const w = child.stdin.getWriter()
    await w.write(stdinBytes)
    await w.close()
  }
  const out = await child.output()
  return {
    code: out.code,
    stdout: new TextDecoder().decode(out.stdout),
    stderr: new TextDecoder().decode(out.stderr),
  }
}

async function mustExec(
  cmd: string,
  args: string[],
  env?: Record<string, string>,
  stdinBytes?: Uint8Array,
): Promise<string> {
  const res = await exec(cmd, args, env, stdinBytes)
  if (res.code !== 0) {
    throw new Error(
      `${cmd} ${args.join(' ')} failed (${res.code}): ${
        res.stderr || res.stdout
      }`,
    )
  }
  return res.stdout
}

async function sha256File(
  path: string,
): Promise<{ sha256: string; bytes: number }> {
  const file = await Deno.open(path, { read: true })
  const hash = createHash('sha256')
  let bytes = 0
  try {
    for await (const chunk of file.readable) {
      bytes += chunk.length
      hash.update(chunk)
    }
  } finally {
    try {
      file.close()
    } catch { /* closed */ }
  }
  return { sha256: hash.digest('hex'), bytes }
}

async function streamTarToVolume(
  srcDir: string,
  files: string[],
  volume: string,
  destSubdir: string,
  chmodArgs?: string,
) {
  const tarChild = new Deno.Command('tar', {
    args: ['-C', srcDir, '-cf', '-', ...files],
    stdout: 'piped',
    stderr: 'piped',
  }).spawn()
  const tarOut = await tarChild.output()
  if (tarOut.code !== 0) {
    throw new Error(`tar failed: ${new TextDecoder().decode(tarOut.stderr)}`)
  }
  const script =
    `mkdir -p /dst/${destSubdir} && tar -C /dst/${destSubdir} -xf -` +
    (chmodArgs ? ` && ${chmodArgs}` : '')
  await mustExec(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '--network=none',
      '--entrypoint',
      '/bin/sh',
      '-v',
      `${volume}:/dst`,
      IMG,
      '-c',
      script,
    ],
    DOCKER_ENV,
    tarOut.stdout,
  )
}

type CaseRecord = {
  name: string
  elapsedSec: number
  result: ValidationResult
  attempts?: number
}

async function runContainerCase(
  containerName: string,
  opts: Parameters<typeof buildDockerRunArgs>[0],
): Promise<{ elapsedSec: number; result: ValidationResult }> {
  const args = buildDockerRunArgs({ ...opts, containerName })
  const t0 = performance.now()
  const run = await exec('docker', args, DOCKER_ENV)
  const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(3))
  const insp = await exec(
    'docker',
    [
      'inspect',
      '--format',
      '{{.State.OOMKilled}} {{.State.ExitCode}}',
      containerName,
    ],
    DOCKER_ENV,
  )
  await exec('docker', ['rm', '-f', containerName], DOCKER_ENV)
  const parts = insp.stdout.trim().split(' ')
  const oomKilled = parts[0] === 'true'
  const exitCode = parts[1] ? Number(parts[1]) : run.code
  const result = parseContainerReport(
    run.stdout + '\n' + run.stderr,
    exitCode,
    oomKilled,
  )
  return { elapsedSec, result }
}

async function main() {
  const runId = Date.now().toString(36)
  const work = await Deno.makeTempDir({ dir: TMP, prefix: `az310-${runId}-` })
  const inVol = `azcade310-in-${runId}`
  const emptyDbVol = `azcade310-dbempty-${runId}`
  const tcVol = 'azcade310-toolchain'
  const dbVol = 'azcade194-db'
  const repDir = decodeURIComponent(new URL('.', import.meta.url).pathname)
  const nativeDir = decodeURIComponent(
    new URL('../native/', import.meta.url).pathname,
  )

  try {
    // 1. Stream validator sources into azcade310-toolchain:/tc/src
    await streamTarToVolume(
      repDir,
      ['ZipBoundsGuard.java', 'container-validate.sh'],
      tcVol,
      'src',
      'chmod a+rx /dst/src/container-validate.sh && chmod a+r /dst/src/ZipBoundsGuard.java',
    )
    await streamTarToVolume(
      nativeDir,
      ['ManifestIdentity.java'],
      tcVol,
      'src',
      'chmod a+r /dst/src/ManifestIdentity.java',
    )

    // 2. Compile valid binary AndroidManifest.xml with aapt2
    await Deno.writeTextFile(
      `${work}/AndroidManifest.xml`,
      `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.azcade.synthetic.rep"
    android:versionCode="42"
    android:versionName="1.0.42-synthetic">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35" />
    <application android:label="SyntheticRep" android:hasCode="false" />
</manifest>\n`,
    )
    await mustExec(`${SDK}/aapt2`, [
      'link',
      '-I',
      ANDROID_JAR,
      '--manifest',
      `${work}/AndroidManifest.xml`,
      '-o',
      `${work}/base-unsigned.apk`,
    ])

    // 3. Build synthetic fixtures via Python stdlib zipfile (no executable code)
    const pyScript = `
import os, sys, zipfile, hashlib
work = sys.argv[1]
with zipfile.ZipFile(os.path.join(work, "base-unsigned.apk"), "r") as zin:
    base = [(i.filename, zin.read(i.filename)) for i in zin.infolist()]
def det_bytes(seed, size):
    out = bytearray()
    block = hashlib.sha256(f"azcade-310-{seed}".encode()).digest()
    i = 0
    while len(out) < size:
        out.extend(hashlib.sha256(block + i.to_bytes(4, "little")).digest())
        i += 1
    return bytes(out[:size])
incomp = det_bytes(1, 1024 * 1024)
zero_1m = b"\\x00" * (1024 * 1024)
with zipfile.ZipFile(os.path.join(work, "rep-unsigned.apk"), "w", zipfile.ZIP_DEFLATED, compresslevel=1) as z:
    for name, data in base:
        z.writestr(name, data, zipfile.ZIP_STORED)
    z.writestr("assets/level_map_large.bin", zero_1m * 58, zipfile.ZIP_DEFLATED)
    for i in range(104):
        hdr = hashlib.sha256(f"incomp-{i}".encode()).digest()
        z.writestr(f"assets/tex/tex_{i:03d}.bin", hdr + incomp[32:], zipfile.ZIP_STORED)
    for i in range(168):
        hdr = hashlib.sha256(f"comp-{i}".encode()).digest()
        z.writestr(f"assets/mesh/mesh_{i:03d}.bin", hdr + zero_1m[32:], zipfile.ZIP_DEFLATED)
    for i in range(425):
        z.writestr(f"assets/meta/m_{i:03d}.txt", f"synthetic-entry-{i}\\n".encode() * 32, zipfile.ZIP_DEFLATED)
with open(os.path.join(work, "unsigned.apk"), "wb") as f:
    f.write(open(os.path.join(work, "base-unsigned.apk"), "rb").read())
with zipfile.ZipFile(os.path.join(work, "corrupt-manifest.apk"), "w") as z:
    z.writestr("AndroidManifest.xml", b"NOT-A-BINARY-AXML-MANIFEST")
with zipfile.ZipFile(os.path.join(work, "too-many-entries.apk"), "w", zipfile.ZIP_DEFLATED) as z:
    for i in range(4097):
        z.writestr(f"e/{i}.txt", b"x")
with zipfile.ZipFile(os.path.join(work, "zip-bomb-decoded.apk"), "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    chunk = zero_1m * 120
    for i in range(4):
        z.writestr(f"assets/bomb_{i}.bin", chunk)
with open(os.path.join(work, "oversized.apk"), "wb") as f:
    f.seek(134217729 - 1)
    f.write(b"\\x00")
eicar = b"X5O!P%@AP[4\\\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
with zipfile.ZipFile(os.path.join(work, "eicar-unsigned.apk"), "w", zipfile.ZIP_DEFLATED) as z:
    for name, data in base:
        z.writestr(name, data, zipfile.ZIP_STORED)
    z.writestr("assets/eicar_control.txt", eicar, zipfile.ZIP_STORED)
`
    await mustExec('python3', ['-c', pyScript, work])

    // 4. Sign with ephemeral test key and immediately discard private key
    const keyEnv = { EPHEMERAL_PASS: `az310-${runId}-ephemeral` }
    await mustExec(`${JDK_HOST}/keytool`, [
      '-genkeypair',
      '-keystore',
      `${work}/ephemeral.p12`,
      '-storetype',
      'PKCS12',
      '-storepass:env',
      'EPHEMERAL_PASS',
      '-keypass:env',
      'EPHEMERAL_PASS',
      '-alias',
      'synthetic',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '1',
      '-dname',
      'CN=AZCADE Synthetic Test, O=AZCADE, C=US',
    ], keyEnv)
    for (
      const [src, dst] of [
        ['rep-unsigned.apk', 'representative-signed.apk'],
        ['eicar-unsigned.apk', 'eicar-signed.apk'],
      ]
    ) {
      await mustExec(`${JDK_HOST}/java`, [
        '-jar',
        `${SDK}/lib/apksigner.jar`,
        'sign',
        '--ks',
        `${work}/ephemeral.p12`,
        '--ks-pass',
        'env:EPHEMERAL_PASS',
        '--key-pass',
        'env:EPHEMERAL_PASS',
        '--ks-key-alias',
        'synthetic',
        '--v1-signing-enabled',
        'true',
        '--v2-signing-enabled',
        'true',
        '--v3-signing-enabled',
        'true',
        '--out',
        `${work}/${dst}`,
        `${work}/${src}`,
      ], keyEnv)
    }
    await Deno.remove(`${work}/ephemeral.p12`)

    const fixtureNames = [
      'representative-signed.apk',
      'oversized.apk',
      'too-many-entries.apk',
      'zip-bomb-decoded.apk',
      'unsigned.apk',
      'corrupt-manifest.apk',
      'eicar-signed.apk',
    ]
    const hashes: Record<string, { sha256: string; bytes: number }> = {}
    for (const f of fixtureNames) {
      hashes[f] = await sha256File(`${work}/${f}`)
    }

    // 5. Create disposable Docker volumes and stream fixtures
    await mustExec('docker', ['volume', 'create', inVol], DOCKER_ENV)
    await mustExec('docker', ['volume', 'create', emptyDbVol], DOCKER_ENV)
    await streamTarToVolume(
      work,
      fixtureNames,
      inVol,
      '.',
      'chmod a+r /dst/*.apk',
    )

    // 6. Execute full verification matrix
    const cases: CaseRecord[] = []
    let seq = 0
    const nextName = (tag: string) => `azcade310-${runId}-${++seq}-${tag}`

    const runCase = async (
      name: string,
      opts: Omit<Parameters<typeof buildDockerRunArgs>[0], 'containerName'>,
    ) => {
      const r = await runContainerCase(
        nextName(name.replace(/[^a-z0-9]/gi, '')),
        {
          ...opts,
          containerName: '',
        },
      )
      cases.push({ name, ...r })
      return r
    }

    await runCase('happy-representative-signed', {
      inputVolume: inVol,
      inputFile: 'representative-signed.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
      expectedSha256: hashes['representative-signed.apk'].sha256,
    })
    await runCase('reject-oversized-128m-plus-1', {
      inputVolume: inVol,
      inputFile: 'oversized.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
    })
    await runCase('reject-too-many-entries', {
      inputVolume: inVol,
      inputFile: 'too-many-entries.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
    })
    await runCase('reject-zip-bomb-decoded', {
      inputVolume: inVol,
      inputFile: 'zip-bomb-decoded.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
    })
    await runCase('reject-unsigned-apk', {
      inputVolume: inVol,
      inputFile: 'unsigned.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
    })
    await runCase('reject-corrupt-manifest', {
      inputVolume: inVol,
      inputFile: 'corrupt-manifest.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
    })
    await runCase('reject-eicar-malware', {
      inputVolume: inVol,
      inputFile: 'eicar-signed.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
      expectedSha256: hashes['eicar-signed.apk'].sha256,
    })
    await runCase('indeterminate-stale-db', {
      inputVolume: inVol,
      inputFile: 'representative-signed.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
      expectedSha256: hashes['representative-signed.apk'].sha256,
      maxDbAgeSeconds: 3600,
    })
    await runCase('indeterminate-missing-db', {
      inputVolume: inVol,
      inputFile: 'representative-signed.apk',
      dbVolume: emptyDbVol,
      toolchainVolume: tcVol,
      expectedSha256: hashes['representative-signed.apk'].sha256,
    })
    await runCase('indeterminate-tool-pin-mismatch', {
      inputVolume: inVol,
      inputFile: 'representative-signed.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
      extraEnv: { PIN_JAVA_SHA256: '0'.repeat(64) },
    })
    await runCase('indeterminate-hard-timeout-2s', {
      inputVolume: inVol,
      inputFile: 'representative-signed.apk',
      dbVolume: dbVol,
      toolchainVolume: tcVol,
      timeoutSeconds: 2,
    })

    // Retry recovery test: attempt 1 stale DB -> INDETERMINATE, attempt 2 policy DB -> PASS
    const tRetry = performance.now()
    const retryRecovery = await runWithRetry(async (attempt) => {
      const r = await runContainerCase(nextName(`retry${attempt}`), {
        containerName: '',
        inputVolume: inVol,
        inputFile: 'representative-signed.apk',
        dbVolume: dbVol,
        toolchainVolume: tcVol,
        expectedSha256: hashes['representative-signed.apk'].sha256,
        maxDbAgeSeconds: attempt === 1
          ? 3600
          : REPRESENTATIVE_BUDGET.maxDbAgeSeconds,
      })
      return r.result
    }, 2)
    cases.push({
      name: 'retry-indeterminate-recovery',
      elapsedSec: Number(((performance.now() - tRetry) / 1000).toFixed(3)),
      result: retryRecovery.result,
      attempts: retryRecovery.attempts,
    })

    // Cleanup verification
    const leftover = (await exec(
      'docker',
      [
        'ps',
        '-a',
        '--filter',
        `name=azcade310-${runId}`,
        '--format',
        '{{.Names}}',
      ],
      DOCKER_ENV,
    )).stdout.trim()

    console.log(
      JSON.stringify(
        {
          runId,
          timestampUtc: new Date().toISOString(),
          hashes,
          cases,
          leftoverContainers: leftover,
        },
        null,
        2,
      ),
    )
  } finally {
    await exec('docker', ['volume', 'rm', inVol, emptyDbVol], DOCKER_ENV)
    await Deno.remove(work, { recursive: true })
  }
}

if (import.meta.main) {
  await main()
}
