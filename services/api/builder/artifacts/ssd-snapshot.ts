import { createHash } from 'node:crypto'

const MAX_SNAPSHOT_BYTES = 128 * 1024 * 1024
const BUFFER_BYTES = 64 * 1024

interface SnapshotExpectation {
  byteLength: number
  sha256: string
}

type SnapshotByteCheck =
  | 'match'
  | 'invalid_expectation'
  | 'length_mismatch'
  | 'digest_mismatch'
  | 'read_failed'
  | 'interrupted'

/**
 * Checks bytes from a caller-owned, already-open reader at offset zero.
 * The reader fills the supplied view and returns bytes read, or null at EOF.
 * The caller owns handle identity, disposal, deadlines and writer exclusion.
 * A match says only that the observed bytes match the supplied expectation.
 */
export async function verifySsdSnapshotBytes(
  { byteLength, sha256 }: SnapshotExpectation,
  read: (buffer: Uint8Array) => Promise<number | null>,
  signal?: AbortSignal,
): Promise<SnapshotByteCheck> {
  if (
    !Number.isSafeInteger(byteLength) || byteLength < 1 ||
    byteLength > MAX_SNAPSHOT_BYTES ||
    typeof sha256 !== 'string' || sha256.length !== 64 ||
    !/^[a-f0-9]+$/.test(sha256)
  ) {
    return 'invalid_expectation'
  }
  if (signal?.aborted) return 'interrupted'

  const hash = createHash('sha256')
  const buffer = new Uint8Array(Math.min(BUFFER_BYTES, byteLength + 1))
  let remaining = byteLength

  while (true) {
    const chunk = buffer.subarray(0, remaining + 1)
    let count: number | null
    try {
      count = await read(chunk)
    } catch {
      return signal?.aborted ? 'interrupted' : 'read_failed'
    }

    // Await the read before returning so cancellation never leaves it outstanding.
    if (signal?.aborted) return 'interrupted'
    if (count === null) break
    if (!Number.isInteger(count) || count < 1 || count > chunk.length) {
      return 'read_failed'
    }
    if (count > remaining) return 'length_mismatch'
    hash.update(chunk.subarray(0, count))
    remaining -= count
  }

  if (remaining !== 0) return 'length_mismatch'
  return hash.digest('hex') === sha256 ? 'match' : 'digest_mismatch'
}
