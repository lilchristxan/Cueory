/**
 * Production anatomy audit: a filename such as "photo.jpg" is not evidence
 * that the shipped bytes are an image. Reject raw model text hidden under
 * binary media extensions and reject media with an incompatible signature.
 * This is a bounded, read-only content check, not a general image decoder.
 */
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { extname } from 'node:path';

const MEDIA = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp', '.tif', '.tiff',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.pdf', '.mp4', '.m4a',
  '.webm', '.mp3', '.wav', '.ogg', '.vtt',
]);
const SCAN_BYTES = 64 * 1024;

function starts(bytes, prefix) {
  return bytes.length >= prefix.length && bytes.subarray(0, prefix.length).equals(Buffer.from(prefix));
}

function textAt(bytes, position, value) {
  return bytes.length >= position + value.length &&
    bytes.toString('ascii', position, position + value.length) === value;
}

// A record starts where the previous byte is not printable ASCII (or at the
// start). That includes binary padding or media magic directly before text,
// without treating a vertex-shaped phrase inside printable prose as a record.
const B = '(?<![\\x20-\\x7e])';
const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const IDX = '\\d+(?:/\\d*)?(?:/\\d*)?';
const OBJ_VERTEX = new RegExp(`${B}v[ \\t]+${NUM}[ \\t]+${NUM}[ \\t]+${NUM}(?![\\w.])`);
const OBJ_FACE = new RegExp(`${B}f[ \\t]+${IDX}[ \\t]+${IDX}[ \\t]+${IDX}(?![\\w/])`);
const PLY_HEADER = new RegExp(`${B}ply\\r?\\nformat[ \\t]+(?:ascii|binary_little_endian|binary_big_endian)[ \\t]+1\\.0\\b`);
const PLY_VERTEX = /\belement[ \t]+vertex[ \t]+\d+\b/;
const STL_SOLID = new RegExp(`${B}solid(?:[ \\t][^\\r\\n]*)?\\r?\\n`);
const STL_FACET = new RegExp(`\\bfacet[ \\t]+normal[ \\t]+${NUM}[ \\t]+${NUM}[ \\t]+${NUM}`);
const STL_VERTEX = new RegExp(`\\bvertex[ \\t]+${NUM}[ \\t]+${NUM}[ \\t]+${NUM}`);
const OVERLAP = 512;

/** Sticky evidence of raw mesh text, accumulated across scan windows. */
function newMeshEvidence() {
  return { v: false, f: false, plyHeader: false, plyVertex: false, solid: false, facet: false, svertex: false };
}

function collectMeshEvidence(evidence, bytes) {
  // latin1 keeps one character per byte, so binary prefixes cannot shift or
  // merge record boundaries the way lossy UTF-8 decoding would.
  const text = bytes.toString('latin1');
  evidence.v ||= OBJ_VERTEX.test(text);
  evidence.f ||= OBJ_FACE.test(text);
  evidence.plyHeader ||= PLY_HEADER.test(text);
  evidence.plyVertex ||= PLY_VERTEX.test(text);
  evidence.solid ||= STL_SOLID.test(text);
  evidence.facet ||= STL_FACET.test(text);
  evidence.svertex ||= STL_VERTEX.test(text);
  return (evidence.v && evidence.f) || (evidence.plyHeader && evidence.plyVertex) ||
    (evidence.solid && evidence.facet && evidence.svertex);
}

/**
 * Binary STL has no magic: an arbitrary 80-byte header (which may itself begin
 * with JPEG or PNG magic), a little-endian triangle count, then 50 bytes per
 * triangle. Loaders tell it from ASCII by exactly this length identity, so a
 * file whose size equals 84 + 50 * count is a binary STL whatever its suffix.
 */
function isBinaryStl(header, size) {
  if (header.length < 84) return false;
  const triangles = header.readUInt32LE(80);
  return triangles >= 1 && size === 84 + 50 * triangles;
}

/** Check only format-identifying header bytes, not full file validity. */
function matchesMediaSignature(ext, bytes) {
  switch (ext) {
    case '.png': return starts(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
    case '.jpg':
    case '.jpeg': return starts(bytes, [255, 216, 255]);
    case '.gif': return textAt(bytes, 0, 'GIF87a') || textAt(bytes, 0, 'GIF89a');
    case '.webp': return textAt(bytes, 0, 'RIFF') && textAt(bytes, 8, 'WEBP');
    case '.avif': return textAt(bytes, 4, 'ftyp') &&
      (textAt(bytes, 8, 'avif') || textAt(bytes, 8, 'avis') ||
       bytes.toString('ascii', 16, Math.min(bytes.length, 48)).includes('avif'));
    case '.ico': return starts(bytes, [0, 0, 1, 0]) || starts(bytes, [0, 0, 2, 0]);
    case '.bmp': return textAt(bytes, 0, 'BM');
    case '.tif':
    case '.tiff': return starts(bytes, [73, 73, 42, 0]) || starts(bytes, [77, 77, 0, 42]);
    case '.woff': return textAt(bytes, 0, 'wOFF');
    case '.woff2': return textAt(bytes, 0, 'wOF2');
    case '.ttf': return starts(bytes, [0, 1, 0, 0]) || textAt(bytes, 0, 'true');
    case '.otf': return textAt(bytes, 0, 'OTTO');
    case '.eot': return bytes.length >= 36 && bytes.readUInt16LE(34) === 0x504c;
    case '.wasm': return starts(bytes, [0, 97, 115, 109, 1, 0, 0, 0]);
    case '.pdf': return textAt(bytes, 0, '%PDF-');
    case '.mp4':
    case '.m4a': return textAt(bytes, 4, 'ftyp') && bytes.length >= 16;
    case '.webm': return starts(bytes, [26, 69, 223, 163]);
    case '.mp3': return textAt(bytes, 0, 'ID3') ||
      (bytes.length >= 2 && bytes[0] === 255 && (bytes[1] & 224) === 224);
    case '.wav': return textAt(bytes, 0, 'RIFF') && textAt(bytes, 8, 'WAVE');
    case '.ogg': return textAt(bytes, 0, 'OggS');
    case '.vtt': return textAt(bytes, 0, 'WEBVTT') ||
      (starts(bytes, [239, 187, 191]) && textAt(bytes, 3, 'WEBVTT'));
    default: return false;
  }
}

/**
 * True when an allowlisted public media file is not format-compatible or
 * contains recognizable OBJ/STL/PLY source text. Errors fail closed.
 * All reads use the opened descriptor with O_NOFOLLOW.
 */
export function unreviewedMediaPayload(path) {
  const ext = extname(path).toLowerCase();
  if (!MEDIA.has(ext)) return false;
  let fd;
  try {
    if (!Number.isInteger(constants.O_NOFOLLOW)) return true;
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const info = fstatSync(fd);
    if (!info.isFile() || info.size <= 0) return true;
    // Verify the claimed media magic at offset zero, then inspect the entire
    // file in overlapping bounded windows: geometry may be appended anywhere.
    const headerSize = Math.min(info.size, SCAN_BYTES);
    const header = Buffer.alloc(headerSize);
    let filled = 0;
    while (filled < headerSize) {
      const read = readSync(fd, header, filled, headerSize - filled, filled);
      if (read === 0) return true;
      filled += read;
    }
    if (!matchesMediaSignature(ext, header) || isBinaryStl(header, info.size)) return true;
    const evidence = newMeshEvidence();
    if (collectMeshEvidence(evidence, header)) return true;
    let offset = headerSize;
    let carry = header.subarray(Math.max(0, header.length - OVERLAP));
    while (offset < info.size) {
      const bytes = Buffer.alloc(Math.min(SCAN_BYTES, info.size - offset));
      let filledChunk = 0;
      while (filledChunk < bytes.length) {
        const read = readSync(fd, bytes, filledChunk, bytes.length - filledChunk, offset + filledChunk);
        if (read === 0) return true;
        filledChunk += read;
      }
      if (collectMeshEvidence(evidence, Buffer.concat([carry, bytes]))) return true;
      carry = bytes.subarray(Math.max(0, bytes.length - OVERLAP));
      offset += bytes.length;
    }
    return false;
  } catch {
    return true;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
