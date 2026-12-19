// Dependency-free ISO/IEC 18004 QR Code encoder (Byte mode, Versions 1-5)
// emitting a scannable inline SVG with finder, timing, alignment patterns,
// Reed-Solomon error correction, format info, and a 4-module quiet zone.

const VERSIONS = [
  { version: 1, size: 21, ecLevel: 'M', ecBits: 0b00, dataCodewords: 16, ecCodewords: 10, alignment: [] },
  { version: 2, size: 25, ecLevel: 'M', ecBits: 0b00, dataCodewords: 28, ecCodewords: 16, alignment: [6, 18] },
  { version: 3, size: 29, ecLevel: 'M', ecBits: 0b00, dataCodewords: 44, ecCodewords: 26, alignment: [6, 22] },
  { version: 4, size: 33, ecLevel: 'L', ecBits: 0b01, dataCodewords: 80, ecCodewords: 20, alignment: [6, 26] },
  { version: 5, size: 37, ecLevel: 'L', ecBits: 0b01, dataCodewords: 108, ecCodewords: 26, alignment: [6, 30] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < ecCount; i++) {
        rem[i] ^= gfMul(gen[i + 1], factor);
      }
    }
  }
  return rem;
}

function encodeDataCodewords(bytes, dataCodewords) {
  const bits = [];
  const pushBits = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  // Byte mode indicator (0100) + 8-bit character count (Versions 1-9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const byte of bytes) pushBits(byte, 8);

  const capacityBits = dataCodewords * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i + b];
    codewords[idx++] = val;
  }
  const padBytes = [0xec, 0x11];
  let padIndex = 0;
  while (idx < dataCodewords) {
    codewords[idx++] = padBytes[padIndex++ & 1];
  }
  return codewords;
}

function formatInfoBits(ecBits, mask) {
  const data = (ecBits << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function placeFunctionPatterns(size, alignment) {
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunction = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    reserved[r][c] = 1;
  };

  // Three 7x7 finder patterns with 1-module white separators
  const finderOrigins = [[0, 0], [0, size - 7], [size - 7, 0]];
  for (const [or, oc] of finderOrigins) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inside && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunction(or + dr, oc + dc, dark);
      }
    }
  }

  // Timing patterns (row 6 and col 6)
  for (let i = 8; i < size - 8; i++) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }

  // Alignment patterns (Versions 2+)
  for (const ar of alignment) {
    for (const ac of alignment) {
      if (reserved[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunction(ar + dr, ac + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (!reserved[8][i]) setFunction(8, i, false);
    if (!reserved[i][8]) setFunction(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    if (!reserved[8][i]) setFunction(8, i, false);
    if (!reserved[i][8]) setFunction(i, 8, false);
  }
  setFunction(size - 8, 8, true);

  return { modules, reserved };
}

function writeFormatInfo(modules, size, ecBits, mask) {
  const bits = formatInfoBits(ecBits, mask);
  const bit = (index) => (bits >>> index) & 1;

  // Around top-left finder
  const tl = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
    [8, 7], [8, 8], [7, 8],
    [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = tl[i];
    modules[r][c] = bit(14 - i);
  }
  // Bottom-left (bits 14..8) and top-right (bits 7..0)
  for (let i = 0; i < 7; i++) modules[size - 1 - i][8] = bit(14 - i);
  for (let i = 0; i < 8; i++) modules[8][size - 8 + i] = bit(7 - i);
}

function penaltyScore(modules, size) {
  let score = 0;
  // Rule 1: adjacent modules in row/column
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0], runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = modules[r][c];
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c], runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = modules[r][c];
        runLen = 1;
      }
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

export function createQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text));
  const spec = VERSIONS.find((entry) => bytes.length <= entry.dataCodewords - 2);
  if (!spec) throw new RangeError('QR payload exceeds supported Version 1-5 capacity');

  const data = encodeDataCodewords(bytes, spec.dataCodewords);
  const ec = rsRemainder(data, spec.ecCodewords);
  const stream = new Uint8Array(data.length + ec.length);
  stream.set(data, 0);
  stream.set(ec, data.length);

  const { modules: base, reserved } = placeFunctionPatterns(spec.size, spec.alignment);

  // Place data + EC bits in standard right-to-left 2-column zigzag
  let bitIndex = 0;
  const totalBits = stream.length * 8;
  let upward = true;
  for (let right = spec.size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < spec.size; step++) {
      const r = upward ? spec.size - 1 - step : step;
      for (const c of [right, right - 1]) {
        if (reserved[r][c]) continue;
        const bit = bitIndex < totalBits
          ? (stream[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1
          : 0;
        base[r][c] = bit;
        bitIndex++;
      }
    }
    upward = !upward;
  }

  // Pick the lowest-penalty mask pattern (0..7)
  let bestModules = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row) => new Uint8Array(row));
    for (let r = 0; r < spec.size; r++) {
      for (let c = 0; c < spec.size; c++) {
        if (!reserved[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, spec.size, spec.ecBits, mask);
    const score = penaltyScore(candidate, spec.size);
    if (score < bestScore) {
      bestScore = score;
      bestModules = candidate;
    }
  }

  return {
    version: spec.version,
    ecLevel: spec.ecLevel,
    size: spec.size,
    modules: bestModules,
  };
}

function escapeAttr(value) {
  return String(value).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
}

export function renderQrSvg(text, { label = `QR code for ${text}`, quietZone = 4, className = 'cs-qr-svg' } = {}) {
  const { size, modules } = createQrMatrix(text);
  const total = size + quietZone * 2;
  const segments = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r][c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && modules[r][c]) c++;
      segments.push(`M${start + quietZone} ${r + quietZone}h${c - start}v1h-${c - start}z`);
    }
  }
  return `<svg class="${escapeAttr(className)}" viewBox="0 0 ${total} ${total}" role="img" aria-label="${escapeAttr(label)}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="var(--web-color-surface)"/><path d="${segments.join('')}" fill="var(--web-color-text-primary)"/></svg>`;
}
