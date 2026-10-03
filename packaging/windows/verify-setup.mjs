import fs from 'node:fs';
import zlib from 'node:zlib';

const setupPath = process.argv[2];

if (!setupPath) {
  console.error('Usage: node verify-setup.mjs <Setup.exe>');
  process.exit(1);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function findPayloadFooter(data) {
  const footerSize = 32;
  const magic = Buffer.from('MILABBR_PAYLOAD!', 'ascii');
  const searchWindow = 16 * 1024 * 1024;
  const start = Math.max(0, data.length - searchWindow);

  for (let i = data.length - footerSize; i >= start; i--) {
    if (!data.subarray(i, i + 16).equals(magic)) continue;

    const offsetBig = data.readBigUInt64LE(i + 16);
    const sizeBig = data.readBigUInt64LE(i + 24);

    if (offsetBig > BigInt(Number.MAX_SAFE_INTEGER) ||
        sizeBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      continue;
    }

    const offset = Number(offsetBig);
    const size = Number(sizeBig);

    if (offset <= 0 || size <= 0) continue;
    // Payload must end immediately before the footer. Authenticode data may
    // legally follow the footer after the final installer is signed.
    if (offset + size !== i) continue;

    return { offset, size, footerOffset: i };
  }

  throw new Error('Mil Abbr installer payload footer was not found.');
}

function findEocd(zip) {
  const min = Math.max(0, zip.length - (22 + 0xffff));
  for (let i = zip.length - 22; i >= min; i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function makeCrc32Table() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC32_TABLE = makeCrc32Table();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC32_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function parseAndVerifyZip(zip) {
  const eocd = findEocd(zip);
  if (eocd < 0) throw new Error('Embedded payload is not a valid ZIP archive (EOCD not found).');

  const diskNo = zip.readUInt16LE(eocd + 4);
  const cdDisk = zip.readUInt16LE(eocd + 6);
  const entriesThisDisk = zip.readUInt16LE(eocd + 8);
  const totalEntries = zip.readUInt16LE(eocd + 10);
  const cdSize = zip.readUInt32LE(eocd + 12);
  const cdOffset = zip.readUInt32LE(eocd + 16);

  if (diskNo !== 0 || cdDisk !== 0 || entriesThisDisk !== totalEntries) {
    throw new Error('Multi-disk ZIP payloads are not supported.');
  }

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('ZIP64 payload is not expected for Mil Abbr installer.');
  }

  if (cdOffset + cdSize > zip.length) {
    throw new Error('ZIP central directory is outside payload bounds.');
  }

  const names = new Set();
  let p = cdOffset;

  for (let index = 0; index < totalEntries; index++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== 0x02014b50) {
      throw new Error(`Invalid central-directory entry #${index + 1}.`);
    }

    const flags = zip.readUInt16LE(p + 8);
    const method = zip.readUInt16LE(p + 10);
    const expectedCrc = zip.readUInt32LE(p + 16) >>> 0;
    const compressedSize = zip.readUInt32LE(p + 20);
    const uncompressedSize = zip.readUInt32LE(p + 24);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const localOffset = zip.readUInt32LE(p + 42);

    const nameStart = p + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > zip.length) {
      throw new Error(`ZIP filename for entry #${index + 1} is out of bounds.`);
    }

    const name = zip.subarray(nameStart, nameEnd).toString('utf8').replace(/\\/g, '/');
    names.add(name);

    if ((flags & 0x1) !== 0) {
      throw new Error(`Encrypted ZIP entry is not supported: ${name}`);
    }

    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local ZIP header: ${name}`);
    }

    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > zip.length) {
      throw new Error(`Compressed ZIP data is out of bounds: ${name}`);
    }

    if (!name.endsWith('/')) {
      const compressed = zip.subarray(dataStart, dataEnd);
      let plain;

      if (method === 0) {
        plain = compressed;
      } else if (method === 8) {
        plain = zlib.inflateRawSync(compressed);
      } else {
        throw new Error(`Unsupported ZIP compression method ${method}: ${name}`);
      }

      if (plain.length !== uncompressedSize) {
        throw new Error(`Uncompressed size mismatch: ${name}`);
      }

      const actualCrc = crc32(plain);
      if (actualCrc !== expectedCrc) {
        throw new Error(`CRC32 mismatch: ${name}`);
      }
    }

    p = nameEnd + extraLen + commentLen;
  }

  if (p > cdOffset + cdSize) {
    throw new Error('ZIP central directory length is inconsistent.');
  }

  return names;
}

try {
  const data = fs.readFileSync(setupPath);

  if (data.length < 32) {
    throw new Error('Setup file is too small.');
  }

  const { offset, size, footerOffset } = findPayloadFooter(data);
  const zip = data.subarray(offset, offset + size);

  console.log(`Setup: ${setupPath}`);
  console.log(`Embedded ZIP offset: ${offset}`);
  console.log(`Embedded ZIP size: ${size}`);
  console.log(`Payload footer offset: ${footerOffset}`);
  if (footerOffset + 32 < data.length) {
    console.log(`Trailing signed/overlay bytes: ${data.length - (footerOffset + 32)}`);
  }

  const names = parseAndVerifyZip(zip);

  const required = [
    'version.txt',
    'milabbr-runtime.exe',
    'milabbr-launcher.exe',
    'manifest/manifest-office-windows.xml',
    'Catalog/MilAbbrTools.xml',
    'web/index.html',
  ];

  const missing = required.filter((x) => !names.has(x));

  if (missing.length) {
    throw new Error(`Payload is missing required files: ${missing.join(', ')}`);
  }

  console.log(`ZIP entries verified: ${names.size}`);
  console.log('Embedded payload integrity: PASS');
  console.log('Embedded payload structure: PASS');
  process.exit(0);
} catch (error) {
  fail(error?.stack || error?.message || String(error));
}
