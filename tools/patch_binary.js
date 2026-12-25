'use strict';
/*
 * Replaces the embedded /index.html brotli stream inside an Opiumware binary
 * with a new compressed asset of exactly the same length and writes the result.
 *
 * Usage:
 *   node patch_binary.js --bin <Opiumware binary> --asset <index.final.br> --out <Opiumware.patched>
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { findIndexAsset } = require('./asset');

function arg(name, fallback) {
    const i = process.argv.indexOf('--' + name);
    if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
    return fallback;
}

const binPath = path.resolve(arg('bin', ''));
const assetPath = path.resolve(arg('asset', ''));
const outPath = path.resolve(arg('out', ''));
if (!arg('bin') || !arg('asset') || !arg('out')) {
    console.error('usage: node patch_binary.js --bin <binary> --asset <index.final.br> --out <patched binary>');
    process.exit(1);
}

const blob = fs.readFileSync(binPath);
const asset = findIndexAsset(blob);
const seg = fs.readFileSync(assetPath);
if (seg.length !== asset.length) {
    throw new Error(`Asset length mismatch: replacement is ${seg.length} bytes but the embedded /index.html stream is ${asset.length} bytes`);
}
const out = Buffer.concat([blob.subarray(0, asset.offset), seg, blob.subarray(asset.offset + asset.length)]);
if (out.length !== blob.length) throw new Error('Binary length changed');
fs.writeFileSync(outPath, out);
fs.chmodSync(outPath, 0o755);
console.log(`Patched binary written: ${outPath}`);
console.log(`  /index.html @${asset.offset}, ${asset.length} bytes (same length), sha256 ${crypto.createHash('sha256').update(seg).digest('hex').slice(0, 16)}`);
