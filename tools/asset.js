'use strict';
/*
 * Locates the embedded /index.html asset inside an Opiumware binary at any
 * version, extracts it, and re-compresses a replacement to the exact same
 * byte length so the binary's asset table (offset + length) stays valid.
 */
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const KEY = Buffer.from('/index.html');
const BROTLI_PARAMS = {
    [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
    [zlib.constants.BROTLI_PARAM_LGWIN]: 22
};
const PAD_OPEN = '<!--Opiumware Apple UI build padding ';
const PAD_CLOSE = ' -->';
const PAD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function looksLikeHtml(buf) {
    if (!buf || buf.length < 256) return false;
    const head = buf.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
    return head.startsWith('<!doctype html') || head.startsWith('<html');
}

function tryDecompress(bin, start, length) {
    try {
        const out = zlib.brotliDecompressSync(bin.subarray(start, start + length));
        return looksLikeHtml(out) ? out : null;
    } catch (_err) {
        return null;
    }
}

/** Minimum length L for which binary[start .. start+L) is a complete brotli stream that decodes to HTML. */
function findStreamLength(bin, start, maxLen) {
    // Fast path: the asset table stores a 64-bit pointer (start) followed by a 64-bit length.
    const ptrBuf = Buffer.alloc(8);
    ptrBuf.writeBigUInt64LE(BigInt(start));
    let searchFrom = 0;
    for (let guard = 0; guard < 8; guard++) {
        const idx = bin.indexOf(ptrBuf, searchFrom);
        if (idx < 0) break;
        searchFrom = idx + 1;
        if (idx + 16 > bin.length) continue;
        const len = Number(bin.readBigUInt64LE(idx + 8));
        if (len > 1024 && len < maxLen) {
            const out = tryDecompress(bin, start, len);
            if (out) return { length: len, html: out, via: 'table' };
        }
    }
    // Fallback: binary search the minimal complete stream length
    let lo = 1024;
    let hi = maxLen;
    let best = null;
    while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const out = tryDecompress(bin, start, mid);
        if (out) { best = { length: mid, html: out, via: 'search' }; hi = mid - 1; }
        else lo = mid + 1;
    }
    return best;
}

/** Find the /index.html embedded asset in an Opiumware binary. */
function findIndexAsset(bin) {
    let from = 0;
    while (true) {
        const k = bin.indexOf(KEY, from);
        if (k < 0) break;
        from = k + 1;
        const dataStart = k + KEY.length;
        if (dataStart >= bin.length) continue;
        const found = findStreamLength(bin, dataStart, Math.min(4 * 1024 * 1024, bin.length - dataStart));
        if (found) {
            return {
                keyOffset: k,
                offset: dataStart,
                length: found.length,
                html: found.html,
                via: found.via
            };
        }
    }
    throw new Error('Embedded /index.html asset not found in binary');
}

function compressBrotli(buf, quality) {
    const params = {
        [zlib.constants.BROTLI_PARAM_QUALITY]: quality == null ? 11 : quality,
        [zlib.constants.BROTLI_PARAM_LGWIN]: 22
    };
    return zlib.brotliCompressSync(buf, { params: params });
}

function randomChunk(len, seed) {
    let out = '';
    let counter = 0;
    while (out.length < len) {
        const h = crypto.createHash('sha256').update(seed).update(String(counter++)).digest();
        for (let i = 0; i < h.length && out.length < len; i++) out += PAD_ALPHABET[h[i] & 63];
    }
    return Buffer.from(out, 'latin1');
}

/* Worker mode: compresses one candidate padding and reports its exact size. */
if (!isMainThread && workerData && workerData.owBrotliWorker) {
    const opt = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: workerData.quality, [zlib.constants.BROTLI_PARAM_LGWIN]: 22 } };
    parentPort.on('message', (job) => {
        try {
            const pad = randomChunk(job.n, job.seed);
            const candidate = Buffer.concat([workerData.before, workerData.openBuf, pad, workerData.closeBuf, workerData.after]);
            const br = zlib.brotliCompressSync(candidate, opt);
            if (br.length === workerData.targetLength) {
                if (!zlib.brotliDecompressSync(br).equals(candidate)) throw new Error('brotli roundtrip mismatch');
                parentPort.postMessage({ id: job.id, n: job.n, seed: job.seed, size: br.length, hit: true, br: br });
            } else {
                parentPort.postMessage({ id: job.id, n: job.n, size: br.length, hit: false });
            }
        } catch (err) {
            parentPort.postMessage({ id: job.id, error: String((err && err.message) || err) });
        }
    });
    return;
}

/** Serial fallback: nudge the padding length and seed until the size matches. */
function compressSerial(before, after, targetLength, quality, label, budgetMs, logFn, info) {
    const openBuf = Buffer.from(PAD_OPEN, 'latin1');
    const closeBuf = Buffer.from(PAD_CLOSE, 'latin1');
    const build = function (pad) { return Buffer.concat([before, openBuf, pad, closeBuf, after]); };
    const compress = function (buf) { return compressBrotli(buf, quality); };
    const noPad = info.noPad;
    const startN = Math.max(0, Math.floor((targetLength - noPad - info.overhead) / 0.752));
    const t0 = Date.now();
    let probes = 0;
    for (let attempt = 0; attempt < 200; attempt++) {
        if (Date.now() - t0 > budgetMs) break;
        const seed = label + '-' + quality + '-' + attempt;
        let n = startN;
        for (let step = 0; step < 12; step++) {
            const pad = randomChunk(n, seed);
            const candidate = build(pad);
            const br = compress(candidate);
            probes++;
            if (br.length === targetLength) {
                if (!zlib.brotliDecompressSync(br).equals(candidate)) throw new Error('brotli roundtrip mismatch');
                return { fits: true, ok: true, br: br, html: candidate, padChars: n, quality: quality, probes: probes };
            }
            const diff = targetLength - br.length;
            let delta = Math.round(diff / 0.752);
            if (delta === 0) delta = diff > 0 ? 1 : -1;
            n = Math.max(0, n + delta);
            if (n === 0 && diff < 0) break;
        }
    }
    return { fits: true, ok: false, noPad: noPad, probes: probes };
}

/**
 * Try to hit the exact target compressed size at one brotli quality level.
 * Brotli block splitting makes the compressed size fluctuate around its mean
 * by tens of bytes as padding changes, so several worker threads first calibrate
 * the padding length from a few probe results, then probe random (length, seed)
 * pairs inside a fixed window around the calibrated length.
 */
async function compressAtQuality(before, after, targetLength, quality, label, budgetMs, logFn) {
    const openBuf = Buffer.from(PAD_OPEN, 'latin1');
    const closeBuf = Buffer.from(PAD_CLOSE, 'latin1');
    const base = Buffer.concat([before, after]);
    const build = function (pad) { return Buffer.concat([before, openBuf, pad, closeBuf, after]); };

    const noPad = compressBrotli(base, quality).length;
    if (noPad > targetLength) return { fits: false, noPad: noPad };
    const overhead = Math.max(0, compressBrotli(build(Buffer.alloc(0)), quality).length - noPad);
    logFn('brotli(q' + quality + ') without padding: ' + noPad + ' bytes; target: ' + targetLength + ' bytes; headroom: ' + (targetLength - noPad));
    const info = { noPad: noPad, overhead: overhead };
    if (typeof Worker !== 'function') return compressSerial(before, after, targetLength, quality, label, budgetMs, logFn, info);

    const slope = 0.752;
    const t0 = Date.now();
    const deadline = t0 + budgetMs;
    const cpuCount = (os.cpus() || []).length || 4;
    const workerCount = Math.max(2, Math.min(8, cpuCount - 1));
    const startCenter = Math.max(0, (targetLength - noPad - overhead) / slope);
    // Probe around startCenter first, then calibrate the window from the measured mean compressed size
    // so later probes stay in the padding range where the target size is actually reachable.
    const CALIB_N = 6;
    const calib = [];
    let calibrated = false;
    let probeLo = Math.max(0, startCenter - 20);
    let probeHi = startCenter + 20;
    let probes = 0;
    let done = false;
    let nextId = 1;
    let lastLog = t0;
    const pending = new Map();
    const workers = [];

    const result = await new Promise((resolve) => {
        const cleanup = () => {
            for (const w of workers) { try { w.terminate(); } catch (_err) { /* ignore */ } }
        };
        const finish = (res) => {
            if (done) return;
            done = true;
            cleanup();
            resolve(res);
        };
        const dispatch = (w) => {
            if (done) return;
            if (Date.now() > deadline) {
                if (pending.size === 0) finish({ fits: true, ok: false, noPad: noPad, probes: probes });
                return;
            }
            const n = Math.max(0, Math.round(probeLo + Math.random() * (probeHi - probeLo)));
            const id = nextId++;
            const seed = label + '-' + quality + '-' + id;
            pending.set(id, { worker: w, n: n, seed: seed });
            try {
                w.postMessage({ id: id, n: n, seed: seed });
                probes++;
            } catch (_err) {
                pending.delete(id);
            }
        };
        const spawn = () => {
            let w;
            try {
                w = new Worker(__filename, {
                    workerData: { owBrotliWorker: true, before: before, after: after, openBuf: openBuf, closeBuf: closeBuf, quality: quality, targetLength: targetLength }
                });
            } catch (_err) {
                return null;
            }
            workers.push(w);
            w.on('message', (msg) => {
                if (done) return;
                const job = pending.get(msg.id);
                if (!job || job.worker !== w) return;
                pending.delete(msg.id);
                if (msg.hit) {
                    finish({ fits: true, ok: true, br: Buffer.from(msg.br), html: build(randomChunk(msg.n, msg.seed)), padChars: msg.n, quality: quality, probes: probes });
                    return;
                }
                if (typeof msg.size === 'number' && !calibrated) {
                    calib.push(msg.size);
                    if (calib.length >= CALIB_N) {
                        let mean = 0;
                        for (const s of calib) mean += s;
                        mean /= calib.length;
                        const nStar = Math.max(0, startCenter + (targetLength - mean) / slope);
                        const win = Math.max(20, Math.min(60, Math.round(nStar * 0.05) + 15));
                        probeLo = Math.max(0, nStar - win);
                        probeHi = nStar + win;
                        calibrated = true;
                    }
                }
                if (Date.now() - lastLog > 20000) {
                    lastLog = Date.now();
                    logFn('  q' + quality + ' search: ' + probes + ' probes, ' + Math.max(0, Math.round((deadline - Date.now()) / 1000)) + 's left, padding ~' + Math.round((probeLo + probeHi) / 2) + ' chars');
                }
                dispatch(w);
            });
            w.on('exit', (code) => {
                if (done) return;
                const hasJob = Array.from(pending.values()).some((job) => job.worker === w);
                if (code === 0 && !hasJob) return;
                for (const [id, job] of Array.from(pending.entries())) {
                    if (job.worker === w) pending.delete(id);
                }
                const idx = workers.indexOf(w);
                if (idx >= 0) workers.splice(idx, 1);
                const nw = spawn();
                if (nw) dispatch(nw);
                else if (!workers.length) finish({ fits: true, ok: false, noPad: noPad, probes: probes });
            });
            return w;
        };
        for (let i = 0; i < workerCount; i++) {
            const w = spawn();
            if (!w) break;
            dispatch(w);
        }
        if (!workers.length) {
            resolve(null);
            return;
        }
        const timer = setInterval(() => {
            if (done) { clearInterval(timer); return; }
            if (Date.now() > deadline && (pending.size === 0 || Date.now() > deadline + 30000)) {
                clearInterval(timer);
                finish({ fits: true, ok: false, noPad: noPad, probes: probes });
            }
        }, 250);
        if (timer.unref) timer.unref();
    });
    if (result) return result;
    return compressSerial(before, after, targetLength, quality, label, budgetMs, logFn, info);
}

/**
 * Compress html with brotli (q9 first for speed, q10/q11 as fallbacks when
 * there is little headroom) and pad it with an incompressible HTML comment
 * before </body> so the compressed size is exactly targetLength bytes.
 * Returns { br, html, padChars, quality }.
 */
async function compressToExactLength(html, targetLength, log) {
    const logFn = log || console.log;
    const base = Buffer.isBuffer(html) ? html : Buffer.from(html, 'utf8');
    const closeIdx = base.lastIndexOf(Buffer.from('</body>'));
    if (closeIdx < 0) throw new Error('</body> not found in html');
    const before = base.subarray(0, closeIdx);
    const after = base.subarray(closeIdx);
    const budgets = { 9: 45000, 10: 90000, 11: 240000 };
    for (const q of [9, 10, 11]) {
        const res = await compressAtQuality(before, after, targetLength, q, 'opiumware-apple-ui-pad', budgets[q], logFn);
        if (!res.fits) {
            logFn('brotli(q' + q + ') without padding: ' + res.noPad + ' bytes > target ' + targetLength + ' bytes (over by ' + (res.noPad - targetLength) + '); trying a higher quality');
            continue;
        }
        if (res.ok) {
            logFn('padding ok at q' + q + ': pad chars ' + res.padChars + ', compressed ' + res.br.length + ', probes ' + res.probes);
            return { br: res.br, html: res.html, padChars: res.padChars, quality: q };
        }
        logFn('brotli(q' + q + ') could not hit the exact size within budget (' + res.probes + ' probes); trying another quality');
    }
    throw new Error('Could not compress the UI to the exact target length ' + targetLength + ' bytes');
}

module.exports = { findIndexAsset, compressToExactLength, compressBrotli, BROTLI_PARAMS };

if (require.main === module) {
    const binPath = process.argv[2];
    const outPath = process.argv[3];
    if (!binPath) {
        console.error('usage: node asset.js <Opiumware binary> [extracted-index.html]');
        process.exit(1);
    }
    const bin = fs.readFileSync(binPath);
    const asset = findIndexAsset(bin);
    console.log(JSON.stringify({ binary: binPath, keyOffset: asset.keyOffset, offset: asset.offset, length: asset.length, htmlBytes: asset.html.length, via: asset.via }, null, 2));
    if (outPath) fs.writeFileSync(outPath, asset.html);
}
