import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const entryPoint = path.join(backendDir, 'src', 'index.ts');
const distDir = path.join(backendDir, 'dist');
const outFile = path.join(distDir, 'index.mjs');
const zipFile = path.join(distDir, 'lambda-bundle.zip');
const zipEntryName = 'index.mjs';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createSingleFileZipNode(sourceFilePath, entryName, destinationZipPath) {
  const fileData = readFileSync(sourceFilePath);
  const compressed = deflateRawSync(fileData, { level: 9 });
  const nameBuf = Buffer.from(entryName, 'utf8');
  const checksum = crc32(fileData);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
  localHeader.writeUInt16LE(20, 4); // Version needed to extract (2.0)
  localHeader.writeUInt16LE(0, 6); // General purpose bit flag
  localHeader.writeUInt16LE(8, 8); // Compression method: deflate
  localHeader.writeUInt16LE(0, 10); // Mod time
  localHeader.writeUInt16LE(0, 12); // Mod date
  localHeader.writeUInt32LE(checksum, 14); // CRC-32
  localHeader.writeUInt32LE(compressed.length, 18); // Compressed size
  localHeader.writeUInt32LE(fileData.length, 22); // Uncompressed size
  localHeader.writeUInt16LE(nameBuf.length, 26); // File name length
  localHeader.writeUInt16LE(0, 28); // Extra field length

  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory header signature
  centralHeader.writeUInt16LE(20, 4); // Version made by
  centralHeader.writeUInt16LE(20, 6); // Version needed to extract
  centralHeader.writeUInt16LE(0, 8); // General purpose bit flag
  centralHeader.writeUInt16LE(8, 10); // Compression method: deflate
  centralHeader.writeUInt16LE(0, 12); // Mod time
  centralHeader.writeUInt16LE(0, 14); // Mod date
  centralHeader.writeUInt32LE(checksum, 16); // CRC-32
  centralHeader.writeUInt32LE(compressed.length, 20); // Compressed size
  centralHeader.writeUInt32LE(fileData.length, 24); // Uncompressed size
  centralHeader.writeUInt16LE(nameBuf.length, 28); // File name length
  centralHeader.writeUInt16LE(0, 30); // Extra field length
  centralHeader.writeUInt16LE(0, 32); // File comment length
  centralHeader.writeUInt16LE(0, 34); // Disk number start
  centralHeader.writeUInt16LE(0, 36); // Internal file attributes
  centralHeader.writeUInt32LE(0, 38); // External file attributes
  centralHeader.writeUInt32LE(0, 42); // Relative offset of local header

  const centralDirOffset = localHeader.length + nameBuf.length + compressed.length;
  const centralDirSize = centralHeader.length + nameBuf.length;

  const endOfCentralDir = Buffer.alloc(22);
  endOfCentralDir.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  endOfCentralDir.writeUInt16LE(0, 4); // Number of this disk
  endOfCentralDir.writeUInt16LE(0, 6); // Disk where central directory starts
  endOfCentralDir.writeUInt16LE(1, 8); // Number of central directory records on this disk
  endOfCentralDir.writeUInt16LE(1, 10); // Total number of central directory records
  endOfCentralDir.writeUInt32LE(centralDirSize, 12); // Size of central directory
  endOfCentralDir.writeUInt32LE(centralDirOffset, 16); // Offset of start of central directory
  endOfCentralDir.writeUInt16LE(0, 20); // Comment length

  const zipBuffer = Buffer.concat([
    localHeader,
    nameBuf,
    compressed,
    centralHeader,
    nameBuf,
    endOfCentralDir,
  ]);
  writeFileSync(destinationZipPath, zipBuffer);
}

function createZipArchive() {
  if (existsSync(zipFile)) {
    rmSync(zipFile, { force: true });
  }

  // Prefer system zip when available.
  try {
    execFileSync('zip', ['-q', '-9', zipFile, zipEntryName], {
      cwd: distDir,
      stdio: 'pipe',
    });
    return 'zip';
  } catch {
    // Fall back to python3 zipfile.
  }

  try {
    execFileSync(
      'python3',
      [
        '-c',
        'import sys, zipfile; zf = zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED, compresslevel=9); zf.write(sys.argv[2], arcname=sys.argv[3]); zf.close()',
        zipFile,
        outFile,
        zipEntryName,
      ],
      { stdio: 'pipe' },
    );
    return 'python3';
  } catch {
    // Fall back to built-in Node.js zlib ZIP writer.
  }

  createSingleFileZipNode(outFile, zipEntryName, zipFile);
  return 'node-zlib';
}

function verifyZipRootEntry(destinationZipPath, expectedEntry) {
  const buf = readFileSync(destinationZipPath);
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Generated lambda-bundle.zip is not a valid ZIP archive.');
  }
  const nameLength = buf.readUInt16LE(26);
  const firstEntryName = buf.subarray(30, 30 + nameLength).toString('utf8');
  if (firstEntryName !== expectedEntry) {
    throw new Error(
      `Expected root entry "${expectedEntry}" in lambda-bundle.zip, found "${firstEntryName}".`,
    );
  }
}

async function main() {
  mkdirSync(distDir, { recursive: true });

  await build({
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    outfile: outFile,
    sourcemap: false,
    minify: false,
    treeShaking: true,
    legalComments: 'none',
    banner: {
      js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
    },
  });

  const zipMethod = createZipArchive();
  verifyZipRootEntry(zipFile, zipEntryName);

  const bundleSizeKb = (statSync(outFile).size / 1024).toFixed(1);
  const zipSizeKb = (statSync(zipFile).size / 1024).toFixed(1);
  console.log(
    `Built ${path.relative(backendDir, outFile)} (${bundleSizeKb} KB) and ${path.relative(backendDir, zipFile)} (${zipSizeKb} KB) via ${zipMethod}.`,
  );
}

main().catch((err) => {
  console.error('Backend build failed:', err);
  process.exit(1);
});
