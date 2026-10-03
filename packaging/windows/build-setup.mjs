import fs from 'node:fs';
import path from 'node:path';

const [stubPath, payloadZipPath, outputPath] = process.argv.slice(2);
if (!stubPath || !payloadZipPath || !outputPath) {
  console.error('Usage: node build-setup.mjs <stub.exe> <payload.zip> <output.exe>');
  process.exit(1);
}

const stub = fs.readFileSync(stubPath);
const payload = fs.readFileSync(payloadZipPath);
const magic = Buffer.from('MILABBR_PAYLOAD!', 'ascii');
if (magic.length !== 16) throw new Error('Footer magic must be exactly 16 bytes.');

const footer = Buffer.alloc(32);
magic.copy(footer, 0);
footer.writeBigUInt64LE(BigInt(stub.length), 16);
footer.writeBigUInt64LE(BigInt(payload.length), 24);

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, Buffer.concat([stub, payload, footer]));
console.log(`Created: ${outputPath}`);
console.log(`Stub: ${stub.length} bytes`);
console.log(`Payload: ${payload.length} bytes`);
