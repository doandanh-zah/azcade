import { createHash } from 'node:crypto'

export type Identity = {
  byteLength: number
  sha256: string
  packageName: string
  versionName: string
  versionCode: number
  signingCertificateSha256: string
}
export class InspectionFailure extends Error {
  constructor(
    readonly code:
      | 'unavailable'
      | 'path'
      | 'size'
      | 'hash'
      | 'manifest'
      | 'signature'
      | 'package'
      | 'signer'
      | 'version',
  ) {
    super(`APK inspection: ${code}`)
  }
}
const fail = (code: InspectionFailure['code']): never => {
  throw new InspectionFailure(code)
}
const sdk = '/Volumes/Extreme SSD/Project Code/.android-sdk/build-tools/37.0.0'
const jdk = '/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home'
const tools = {
  aapt: [
    sdk + '/aapt2',
    '13a206c0b022ba3b92f21b6f142f3a4b2d0f3bb1ac0bddfa820ee2c6b00c4c99',
  ],
  signer: [
    sdk + '/lib/apksigner.jar',
    '2defad215d7ff52968a409cde528cdaef7918b115e276b8e3378ca7a178e4180',
  ],
  java: [
    jdk + '/bin/java',
    '1a2f113fb31abae9c049f1cd14220e058525b4fa6bd1e80585250967ab25cd29',
  ],
}
const quote = (s: string) => JSON.stringify(s)

// Server-owned canonical job and scratch paths only. Never accept paths from requests.
export function sandboxProfile(input: string, scratch: string): string {
  return `(version 1)(deny default)(allow process*)(deny network*)
    (allow sysctl-read)(allow mach-lookup)(allow file-read-metadata)
    (allow file-read* (subpath "/System") (subpath "/usr/lib") (subpath "/usr/bin") (subpath "/bin")
      (subpath "/private/var/db") (subpath ${quote(jdk)})
      (literal ${quote(tools.aapt[0])}) (literal ${quote(tools.signer[0])})
      (literal ${quote(input)}) (subpath ${quote(scratch)})
      (literal "/") (literal "/dev/null") (literal "/dev/random") (literal "/dev/urandom"))
    (allow file-write* (subpath ${quote(scratch)})(literal "/dev/null"))`
}

// Stream both pipes concurrently; exceeding either bound or deadline kills the child.
export async function boundedCommand(
  executable: string,
  args: string[],
  env: Record<string, string>,
  deadlineMs = 15_000,
  outputCap = 65_536,
): Promise<{ success: boolean; text: string }> {
  let child: Deno.ChildProcess
  try {
    child = new Deno.Command(executable, {
      args,
      env,
      cwd: env.TMPDIR,
      clearEnv: true,
      stdin: 'null',
      stdout: 'piped',
      stderr: 'piped',
    }).spawn()
  } catch {
    return fail('unavailable')
  }
  let exceeded = false
  const kill = () => {
    try {
      child.kill('SIGKILL')
    } catch { /* already exited */ }
  }
  const timer = setTimeout(() => {
    exceeded = true
    kill()
  }, deadlineMs)
  const collect = async (stream: ReadableStream<Uint8Array>) => {
    const chunks: Uint8Array[] = []
    let length = 0
    for await (const chunk of stream) {
      length += chunk.length
      if (length > outputCap) {
        exceeded = true
        kill()
        break
      }
      chunks.push(chunk)
    }
    const data = new Uint8Array(Math.min(length, outputCap))
    let offset = 0
    for (const chunk of chunks) {
      data.set(chunk, offset)
      offset += chunk.length
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(
      data.subarray(0, offset),
    )
  }
  try {
    const [status, out, err] = await Promise.all([
      child.status,
      collect(child.stdout),
      collect(child.stderr),
    ])
    if (exceeded || status.signal) return fail('unavailable')
    return { success: status.success, text: out + err }
  } catch {
    kill()
    await child.status
    return fail('unavailable')
  } finally {
    clearTimeout(timer)
  }
}

// Only measured, exact bad-byte diagnostics are definitive. Unknown nonzero exits
// include resource exhaustion, launcher/compiler failures and infrastructure faults.
export function rejectNativeFailure(
  text: string,
  stage: 'manifest' | 'signature',
): never {
  if (stage === 'manifest' && text === 'INVALID_MANIFEST\n') {
    return fail('manifest')
  }
  if (
    stage === 'signature' &&
    text === 'DOES NOT VERIFY\nERROR: Missing META-INF/MANIFEST.MF\n'
  ) return fail('signature')
  return fail('unavailable')
}

async function digestFile(path: string): Promise<string> {
  const file = await Deno.open(path)
  const hash = createHash('sha256')
  try {
    for await (const bytes of file.readable) hash.update(bytes)
  } finally {
    try {
      file.close()
    } catch { /* stream closed */ }
  }
  return hash.digest('hex')
}

export type InspectionInput = {
  jobDirectory: string
  apkPath: string
  capBytes: number
  declaredByteLength: number
  declaredSha256: string
  prior?: Pick<
    Identity,
    'packageName' | 'signingCertificateSha256' | 'versionCode'
  >
}

export async function inspectApk(input: InspectionInput): Promise<Identity> {
  let work: string | undefined
  try {
    if (
      !Number.isSafeInteger(input.capBytes) || input.capBytes <= 0 ||
      input.capBytes > 52_428_800 ||
      !Number.isSafeInteger(input.declaredByteLength) ||
      input.declaredByteLength <= 0 ||
      input.declaredByteLength > input.capBytes
    ) return fail('size')
    if (!/^[a-f0-9]{64}$/.test(input.declaredSha256)) return fail('hash')
    const root = '/Volumes/Extreme SSD/Project Code/'
    const job = await Deno.realPath(input.jobDirectory)
    if (
      job !== input.jobDirectory || !job.startsWith(root) ||
      !(await Deno.lstat(job)).isDirectory
    ) return fail('path')
    const path = await Deno.realPath(input.apkPath)
    const stat = await Deno.lstat(input.apkPath)
    if (
      path !== input.apkPath || !path.startsWith(job + '/') || !stat.isFile ||
      stat.isSymlink
    ) return fail('path')
    if (stat.size !== input.declaredByteLength) return fail('size')
    for (const [path, hash] of Object.values(tools)) {
      if (await digestFile(path) !== hash) return fail('unavailable')
    }
    work = await Deno.makeTempDir({ dir: job, prefix: 'native-' })
    await Deno.chmod(work, 0o700)
    const snapshot = work + '/input.apk'
    const source = await Deno.open(path, { read: true })
    const destination = await Deno.open(snapshot, {
      createNew: true,
      write: true,
      mode: 0o400,
    })
    const hash = createHash('sha256')
    let length = 0
    try {
      const buffer = new Uint8Array(65536)
      while (true) {
        const count = await source.read(buffer)
        if (count === null) break
        length += count
        if (length > input.capBytes || length > input.declaredByteLength) {
          return fail('size')
        }
        const bytes = buffer.subarray(0, count)
        hash.update(bytes)
        let offset = 0
        while (offset < count) {
          offset += await destination.write(bytes.subarray(offset))
        }
      }
    } finally {
      source.close()
      destination.close()
    }
    if (length !== input.declaredByteLength) return fail('size')
    const sha256 = hash.digest('hex')
    if (sha256 !== input.declaredSha256) return fail('hash')
    const scratch = work + '/tmp'
    await Deno.mkdir(scratch, { mode: 0o700 })
    const profile = sandboxProfile(snapshot, scratch)
    const env = { TMPDIR: scratch, LANG: 'C', LC_ALL: 'C' }
    const run = (command: string, args: string[]) =>
      boundedCommand(
        '/usr/bin/sandbox-exec',
        ['-p', profile, command, ...args],
        env,
      )
    const probe = await run('/usr/bin/true', [])
    if (!probe.success) return fail('unavailable')
    // Establish that both pinned tools initialize inside isolation before classifying bad bytes.
    const aaptVersion = await run(tools.aapt[0], ['version'])
    if (!aaptVersion.success || !aaptVersion.text.includes('2.20-15087165')) {
      return fail('unavailable')
    }
    const javaArgs = [
      '-Xmx128m',
      '-XX:-UsePerfData',
      `-Djava.io.tmpdir=${scratch}`,
      `-Duser.home=${scratch}`,
      '-jar',
      tools.signer[0],
    ]
    const version = await run(tools.java[0], [...javaArgs, 'version'])
    if (!version.success || version.text.trim() !== '0.9') {
      return fail('unavailable')
    }
    const helper = scratch + '/ManifestIdentity.java'
    await Deno.writeTextFile(
      helper,
      await Deno.readTextFile(
        new URL('./ManifestIdentity.java', import.meta.url),
      ),
    )
    const manifest = await run(tools.java[0], [
      ...javaArgs.slice(0, 4),
      '--class-path',
      tools.signer[0],
      helper,
      snapshot,
    ])
    if (!manifest.success) {
      return rejectNativeFailure(manifest.text, 'manifest')
    }
    const fields =
      /^IDENTITY\n([A-Za-z0-9+/]*={0,2})\n([1-9][0-9]*)\n([A-Za-z0-9+/]*={0,2})\n$/
        .exec(manifest.text)
    if (!fields) return fail('unavailable')
    const decode = (s: string) =>
      new TextDecoder('utf-8', { fatal: true }).decode(
        Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
      )
    const packageName = decode(fields[1])
    const versionName = decode(fields[3])
    if (
      !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(
        packageName,
      ) ||
      !Number.isSafeInteger(Number(fields[2])) || !versionName
    ) return fail('manifest')
    const signature = await run(tools.java[0], [
      ...javaArgs,
      'verify',
      '--verbose',
      '--print-certs',
      snapshot,
    ])
    if (!signature.success) {
      return rejectNativeFailure(signature.text, 'signature')
    }
    const certs = [
      ...signature.text.matchAll(
        /^(?:Signer #1|V3\.0 Signer:) certificate SHA-256 digest: ([a-fA-F0-9]{64})$/gm,
      ),
    ]
    if (
      signature.text.split('certificate SHA-256 digest:').length !== 2 ||
      certs.length !== 1 || !/^Number of signers: 1$/m.test(signature.text)
    ) return fail('signature')
    const identity: Identity = {
      byteLength: length,
      sha256,
      packageName,
      versionCode: Number(fields[2]),
      versionName,
      signingCertificateSha256: certs[0][1].toLowerCase(),
    }
    if (input.prior) {
      if (identity.packageName !== input.prior.packageName) {
        return fail('package')
      }
      if (
        identity.signingCertificateSha256 !==
          input.prior.signingCertificateSha256
      ) return fail('signer')
      if (
        !Number.isSafeInteger(input.prior.versionCode) ||
        input.prior.versionCode < 1 ||
        identity.versionCode <= input.prior.versionCode
      ) return fail('version')
    }
    return identity
  } catch (error) {
    if (error instanceof InspectionFailure) throw error
    return fail('unavailable')
  } finally {
    if (work) await Deno.remove(work, { recursive: true })
  }
}
