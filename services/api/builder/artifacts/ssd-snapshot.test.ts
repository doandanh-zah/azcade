import { verifySsdSnapshotBytes } from './ssd-snapshot.ts'

const abc = new TextEncoder().encode('abc')
const expectation = {
  byteLength: abc.length,
  sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}

function assertEqual(actual: unknown, expected: unknown) {
  if (actual !== expected) {
    throw new Error(`Expected ${expected}, received ${actual}`)
  }
}

function reader(bytes: Uint8Array, readSize: number = bytes.length) {
  let offset = 0
  return (buffer: Uint8Array) => {
    if (offset === bytes.length) return Promise.resolve(null)
    const count = Math.min(buffer.length, readSize, bytes.length - offset)
    buffer.set(bytes.subarray(offset, offset + count))
    offset += count
    return Promise.resolve(count)
  }
}

Deno.test('snapshot verification requires exact bytes and EOF on each reader', async () => {
  assertEqual(
    await verifySsdSnapshotBytes(expectation, reader(abc, 1)),
    'match',
  )
  assertEqual(await verifySsdSnapshotBytes(expectation, reader(abc)), 'match')
  assertEqual(
    await verifySsdSnapshotBytes(expectation, reader(abc.subarray(0, 2))),
    'length_mismatch',
  )
  assertEqual(
    await verifySsdSnapshotBytes(
      expectation,
      reader(new TextEncoder().encode('abd')),
    ),
    'digest_mismatch',
  )
})

Deno.test('snapshot verification bounds the exact maximum and reads one extra byte at most', async () => {
  const maximum = 128 * 1024 * 1024
  const expected = {
    byteLength: maximum,
    sha256: '254bcc3fc4f27172636df4bf32de9f107f620d559b20d760197e452b97453917',
  }
  for (const extra of [0, 1]) {
    const streamLength = maximum + extra
    let bytesRead = 0
    const result = await verifySsdSnapshotBytes(expected, (buffer) => {
      assertEqual(buffer.length, Math.min(64 * 1024, maximum + 1 - bytesRead))
      if (bytesRead === streamLength) return Promise.resolve(null)
      const count = Math.min(streamLength - bytesRead, buffer.length)
      buffer.fill(0, 0, count)
      bytesRead += count
      return Promise.resolve(count)
    })
    assertEqual(result, extra ? 'length_mismatch' : 'match')
    assertEqual(bytesRead, streamLength)
  }

  let bytesRead = 0
  const oversized = await verifySsdSnapshotBytes(expectation, (buffer) => {
    bytesRead += buffer.length
    return Promise.resolve(buffer.length)
  })
  assertEqual(oversized, 'length_mismatch')
  assertEqual(bytesRead, abc.length + 1)
})

Deno.test('invalid command bounds or digest fail before reading', async () => {
  let calls = 0
  const read = () => {
    calls++
    return Promise.resolve(null)
  }
  for (const byteLength of [0, -1, 1.5, Infinity, NaN, 128 * 1024 * 1024 + 1]) {
    assertEqual(
      await verifySsdSnapshotBytes({ ...expectation, byteLength }, read),
      'invalid_expectation',
    )
  }
  for (
    const sha256 of [
      '',
      expectation.sha256.toUpperCase(),
      expectation.sha256 + '\n',
    ]
  ) {
    assertEqual(
      await verifySsdSnapshotBytes({ ...expectation, sha256 }, read),
      'invalid_expectation',
    )
  }
  assertEqual(calls, 0)
})

Deno.test('malformed reads, errors and late cancellation cannot return a match', async () => {
  for (const count of [0, -1, NaN, 1.5, abc.length + 2]) {
    const result = await verifySsdSnapshotBytes(
      expectation,
      () => Promise.resolve(count),
    )
    assertEqual(result, 'read_failed')
  }

  const read = reader(abc)
  const ioFailure = await verifySsdSnapshotBytes(expectation, (buffer) => {
    if (buffer.length === 1) throw new Error('synthetic EOF probe failure')
    return read(buffer)
  })
  assertEqual(ioFailure, 'read_failed')

  const controller = new AbortController()
  const interruptedRead = reader(abc)
  const interrupted = await verifySsdSnapshotBytes(expectation, (buffer) => {
    if (buffer.length === 1) controller.abort()
    return interruptedRead(buffer)
  }, controller.signal)
  assertEqual(interrupted, 'interrupted')

  let attempts = 0
  assertEqual(
    await verifySsdSnapshotBytes(expectation, () => {
      attempts++
      return Promise.resolve(null)
    }, controller.signal),
    'interrupted',
  )
  assertEqual(attempts, 0)
})
