import { createHash } from 'node:crypto'
import {
  boundedCommand,
  inspectApk,
  InspectionFailure,
  rejectNativeFailure,
  sandboxProfile,
} from './inspect.ts'

const root = '/Volumes/Extreme SSD/Project Code'
const sdk = root + '/.android-sdk'
const build = sdk + '/build-tools/37.0.0'
const java = '/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
async function rejects(
  action: () => Promise<unknown>,
  code: InspectionFailure['code'],
) {
  try {
    await action()
  } catch (e) {
    assert(e instanceof InspectionFailure && e.code === code)
    return
  }
  throw new Error('Expected ' + code)
}

Deno.test('native signed APK identity, replacement bindings and hostile bytes', async () => {
  const dir = await Deno.makeTempDir({ dir: root, prefix: '.apk169-' })
  await Deno.chmod(dir, 0o700)
  const pass = crypto.randomUUID()
  const env = {
    FIXTURE_PASS: pass,
    TMPDIR: dir,
    JAVA_HOME: java,
    LANG: 'C',
    LC_ALL: 'C',
  }
  const run = async (cmd: string, args: string[]) => {
    const result = await boundedCommand(cmd, args, env)
    assert(result.success)
    return result.text
  }
  try {
    await run(java + '/bin/keytool', [
      '-genkeypair',
      '-keystore',
      dir + '/key.p12',
      '-storepass:env',
      'FIXTURE_PASS',
      '-keypass:env',
      'FIXTURE_PASS',
      '-alias',
      'fixture',
      '-dname',
      'CN=Synthetic Fixture',
      '-keyalg',
      'RSA',
      '-validity',
      '1',
    ])
    // Test-only ZIP/string-pool mutation, then re-sign. No SDK/global file changes.
    const mutator = dir + '/MutateManifest.java'
    await Deno.writeTextFile(
      mutator,
      `
import java.nio.*;
import java.nio.file.*;
import java.nio.charset.*;
import java.util.zip.*;
class MutateManifest {
  public static void main(String[] args) throws Exception {
    try (ZipFile input = new ZipFile(args[0]); ZipOutputStream output = new ZipOutputStream(Files.newOutputStream(Path.of(args[1])))) {
      var entries = input.entries();
      int changed = 0;
      while (entries.hasMoreElements()) {
        ZipEntry entry = entries.nextElement();
        byte[] bytes;
        try (var stream = input.getInputStream(entry)) { bytes = stream.readAllBytes(); }
        if (entry.getName().equals("AndroidManifest.xml")) {
          ByteBuffer b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
          for (int chunk = b.getShort(2); chunk < bytes.length; chunk += b.getInt(chunk + 4)) {
            int type = Short.toUnsignedInt(b.getShort(chunk));
            if (type == 1 && args[2].equals("name")) {
              for (var charset : new java.nio.charset.Charset[] { StandardCharsets.UTF_8, StandardCharsets.UTF_16LE }) {
              byte[] from = args[3].getBytes(charset), to = args[4].getBytes(charset);
              if (from.length != to.length) throw new Exception("Length mismatch");
              for (int i = chunk; i <= chunk + b.getInt(chunk + 4) - from.length; i++) {
                boolean match = i + from.length < bytes.length && bytes[i + from.length] == 0;
                for (int j = 0; j < from.length; j++) if (bytes[i + j] != from[j]) match = false;
                if (match) { System.arraycopy(to, 0, bytes, i, to.length); changed++; }
              }
              }
            }
            if (type == 0x180 && args[2].equals("id")) {
              for (int i = chunk + Short.toUnsignedInt(b.getShort(chunk + 2)); i < chunk + b.getInt(chunk + 4); i += 4) {
                if (b.getInt(i) == Integer.decode(args[3])) { b.putInt(i, Integer.decode(args[4])); changed++; }
              }
            }
          }
        }
        output.putNextEntry(new ZipEntry(entry.getName())); output.write(bytes); output.closeEntry();
      }
      if (changed != 1) throw new Exception("Mutation must change exactly one identity token: " + changed + " " + args[3]);
    }
  }
}`,
    )
    const fixture = async (
      version: number,
      name = 'org.azcade.fixture',
      key = 'key.p12',
      versionName = `${version}.0`,
      major?: number,
      mutation?: [string, string, string],
    ) => {
      await Deno.writeTextFile(
        dir + '/AndroidManifest.xml',
        `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${name}" ${
          major === undefined ? '' : `android:versionCodeMajor="${major}"`
        } android:versionCode="${version}" android:versionName="${
          versionName.replaceAll('\\', '\\\\').replaceAll('&', '&amp;')
            .replaceAll('"', '&quot;')
            .replaceAll('<', '&lt;')
        }"><uses-sdk android:minSdkVersion="26"/><application android:hasCode="false"/></manifest>`,
      )
      const apk = dir + '/v' + version + name + '-' + crypto.randomUUID() +
        '.apk'
      await run(build + '/aapt2', [
        'link',
        '--manifest',
        dir + '/AndroidManifest.xml',
        '-I',
        sdk + '/platforms/android-37.0/android.jar',
        '-o',
        apk,
      ])
      if (mutation) {
        const mutated = dir + '/mutated.apk'
        await run(java + '/bin/java', [
          '-Xmx128m',
          mutator,
          apk,
          mutated,
          ...mutation,
        ])
        await Deno.copyFile(mutated, apk)
      }
      await Deno.copyFile(apk, dir + '/unsigned.apk')
      await run(java + '/bin/java', [
        '-Xmx128m',
        '-jar',
        build + '/lib/apksigner.jar',
        'sign',
        '--ks',
        dir + '/' + key,
        '--ks-pass',
        'env:FIXTURE_PASS',
        '--key-pass',
        'env:FIXTURE_PASS',
        '--v4-signing-enabled',
        'false',
        apk,
      ])
      if (mutation) {
        await run(java + '/bin/java', [
          '-Xmx128m',
          '-jar',
          build + '/lib/apksigner.jar',
          'verify',
          apk,
        ])
      }
      return apk
    }
    const request = async (apkPath: string) => {
      const bytes = await Deno.readFile(apkPath)
      return {
        jobDirectory: dir,
        apkPath,
        capBytes: 1_000_000,
        declaredByteLength: bytes.length,
        declaredSha256: createHash('sha256').update(bytes).digest('hex'),
      }
    }
    const apk = await fixture(1)
    const input = await request(apk)
    const first = await inspectApk(input)
    assert(
      first.packageName === 'org.azcade.fixture' && first.versionCode === 1 &&
        first.versionName === '1.0',
    )
    for (
      const versionName of [
        "1.0' forged",
        '1.0" quoted',
        '1.0\\backslash',
        '版本 १.० thử',
        "1.0' platformBuildVersionName='forged",
      ]
    ) {
      const special = await request(
        await fixture(9, 'org.azcade.fixture', 'key.p12', versionName),
      )
      const identity = await inspectApk(special)
      assert(identity.versionName === versionName)
    }
    const majorIdentity = await inspectApk(
      await request(
        await fixture(1, 'org.azcade.fixture', 'key.p12', '1.0', 1),
      ),
    )
    assert(majorIdentity.versionCode === 4294967297)
    const maxIdentity = await inspectApk(
      await request(
        await fixture(
          2147483647,
          'org.azcade.fixture',
          'key.p12',
          'max',
          2097151,
        ),
      ),
    )
    assert(maxIdentity.versionCode === 2097151 * 4294967296 + 2147483647)
    for (
      const mutation of [
        ['name', 'versionCodeMajor', 'versioNCodeMajor'],
        ['name', 'versionCode', 'versioNCode'],
        ['name', 'versionName', 'versioNName'],
        [
          'name',
          'http://schemas.android.com/apk/res/android',
          'http://schemas.android.com/apk/res/androiD',
        ],
        ['id', '0x01010576', '0x0101021b'],
        ['id', '0x0101021b', '0x01010001'],
        ['id', '0x0101021c', '0x01010001'],
      ] satisfies [string, string, string][]
    ) {
      await rejects(
        async () =>
          inspectApk(
            await request(
              await fixture(
                1,
                'org.azcade.fixture',
                'key.p12',
                '1.0',
                1,
                mutation,
              ),
            ),
          ),
        'manifest',
      )
    }
    await rejects(
      async () =>
        inspectApk(
          await request(
            await fixture(
              1,
              'org.azcade.fixture',
              'key.p12',
              'unsafe',
              2097152,
            ),
          ),
        ),
      'manifest',
    )
    const second = await inspectApk({
      ...await request(await fixture(2)),
      prior: first,
    })
    assert(
      second.versionCode === 2 &&
        second.signingCertificateSha256 === first.signingCertificateSha256,
    )
    await rejects(
      async () =>
        inspectApk({
          ...await request(await fixture(3, 'org.other.fixture')),
          prior: first,
        }),
      'package',
    )
    await run(java + '/bin/keytool', [
      '-genkeypair',
      '-keystore',
      dir + '/other.p12',
      '-storepass:env',
      'FIXTURE_PASS',
      '-keypass:env',
      'FIXTURE_PASS',
      '-alias',
      'fixture',
      '-dname',
      'CN=Other Synthetic Fixture',
      '-keyalg',
      'RSA',
      '-validity',
      '1',
    ])
    await rejects(
      async () =>
        inspectApk({
          ...await request(await fixture(4, 'org.azcade.fixture', 'other.p12')),
          prior: first,
        }),
      'signer',
    )
    await rejects(() => inspectApk({ ...input, prior: first }), 'version')
    await rejects(
      () =>
        inspectApk({
          ...input,
          prior: { ...first, packageName: 'wrong.package' },
        }),
      'package',
    )
    await rejects(
      () =>
        inspectApk({
          ...input,
          prior: { ...first, signingCertificateSha256: '0'.repeat(64) },
        }),
      'signer',
    )
    await rejects(
      () => inspectApk({ ...input, declaredSha256: '0'.repeat(64) }),
      'hash',
    )
    await rejects(
      () =>
        inspectApk({
          ...input,
          declaredByteLength: input.declaredByteLength - 1,
        }),
      'size',
    )
    await rejects(
      () => inspectApk({ ...input, apkPath: dir + '/../escape.apk' }),
      'unavailable',
    )
    await Deno.symlink(apk, dir + '/link.apk')
    await rejects(
      () => inspectApk({ ...input, apkPath: dir + '/link.apk' }),
      'path',
    )
    await rejects(
      async () => inspectApk(await request(dir + '/unsigned.apk')),
      'signature',
    )
    await Deno.writeTextFile(dir + '/corrupt.apk', 'not an apk')
    await rejects(
      async () => inspectApk(await request(dir + '/corrupt.apk')),
      'manifest',
    )
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
})

Deno.test('bounded subprocess fails closed for missing sandbox, timeout and output overflow', async () => {
  await rejects(
    () => boundedCommand('/missing/sandbox-exec', [], {}),
    'unavailable',
  )
  await rejects(
    () => boundedCommand('/bin/sleep', ['2'], {}, 10),
    'unavailable',
  )
  await rejects(
    () => boundedCommand('/usr/bin/yes', [], {}, 1000, 100),
    'unavailable',
  )
})

Deno.test('actual sandbox denies network, synthetic canary reads and writes outside scratch', async () => {
  const dir = await Deno.makeTempDir({ dir: root, prefix: '.sandbox169-' })
  try {
    const scratch = dir + '/scratch'
    await Deno.mkdir(scratch)
    await Deno.writeTextFile(dir + '/canary', 'synthetic')
    const profile = sandboxProfile(dir + '/input.apk', scratch)
    const run = (cmd: string, args: string[]) =>
      boundedCommand('/usr/bin/sandbox-exec', ['-p', profile, cmd, ...args], {})
    assert(!(await run('/bin/cat', [dir + '/canary'])).success)
    assert(!(await run('/usr/bin/touch', [dir + '/outside'])).success)
    assert((await run('/usr/bin/touch', [scratch + '/allowed'])).success)
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      () => new Response('synthetic'),
    )
    const url = `http://127.0.0.1:${server.addr.port}`
    try {
      assert(
        (await boundedCommand('/usr/bin/curl', ['--max-time', '2', url], {}))
          .success,
      )
      assert(!(await run('/usr/bin/curl', ['--max-time', '2', url])).success)
    } finally {
      await server.shutdown()
    }
    assert((await run('/usr/bin/env', [])).text === '')
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
})

Deno.test('actual native Java heap exhaustion and launch failure remain unavailable', async () => {
  const dir = await Deno.makeTempDir({ dir: root, prefix: '.resource169-' })
  try {
    const source = dir + '/ResourceProbe.java'
    await Deno.writeTextFile(
      source,
      'class ResourceProbe { public static void main(String[] args) { byte[] data = new byte[100_000_000]; System.out.println(data.length); } }',
    )
    const profile = sandboxProfile(dir + '/unused.apk', dir)
    for (
      const args of [[
        '-Xmx32m',
        '-XX:-UsePerfData',
        `-Djava.io.tmpdir=${dir}`,
        `-Duser.home=${dir}`,
        source,
      ], ['-Xmx1m', '-version']]
    ) {
      const result = await boundedCommand('/usr/bin/sandbox-exec', [
        '-p',
        profile,
        java + '/bin/java',
        ...args,
      ], { TMPDIR: dir, LANG: 'C', LC_ALL: 'C' })
      assert(!result.success)
      assert(/OutOfMemoryError|Too small maximum heap/.test(result.text))
      await rejects(
        () => rejectNativeFailure(result.text, 'manifest'),
        'unavailable',
      )
      await rejects(
        () => rejectNativeFailure(result.text, 'signature'),
        'unavailable',
      )
    }
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
})
