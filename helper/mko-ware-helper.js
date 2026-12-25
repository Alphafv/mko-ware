#!/usr/bin/env node
'use strict';
/*
 * Mko ware helper: a tiny local service for the Mko ware interface.
 * It listens on 127.0.0.1:38474 only and is started by launchd
 * (com.alphafv.mkoware.helper) through the Mko ware installer.
 *
 *   GET  /status          installed + newest Roblox version
 *   GET  /status?fresh=1  same, but asks Roblox again instead of using the cache
 *   POST /update-roblox   downloads the newest official Roblox and runs Roblox's installer
 *                         (needs the header "X-Mko-Ware: 1")
 *   GET  /ping            health check
 *
 * Only the Mko ware app (browser origin tauri://localhost) and local tools
 * without a browser Origin header may use it. Other web pages are refused.
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const HOST = '127.0.0.1';
const PORT = Number(process.env.MKO_PORT) || 38474;
const ROBLOX_APP = process.env.MKO_ROBLOX_APP || '/Applications/Roblox.app';
const ROBLOX_INFO = path.join(ROBLOX_APP, 'Contents', 'Info.plist');
const ROBLOX_VERSION_URL = 'https://clientsettingscdn.roblox.com/v2/client-version/MacPlayer';
const ROBLOX_TEAM_ID = '2CFABCH843';
const CACHE_MS = 5 * 60 * 1000;
const LOG_FILE = '/tmp/mko-ware-helper.log';
const UPDATE_TIMEOUT_MS = 20 * 60 * 1000;
const ALLOWED_ORIGINS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];

let latestCache = { version: null, at: 0 };
let updating = false;
let lastResult = null;

function logLine(text) {
    try { fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + text + '\n'); } catch (_err) { /* ignore */ }
}

function installedVersion() {
    try {
        const out = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', ROBLOX_INFO], { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
        const version = String(out).trim();
        return version || null;
    } catch (_err) {
        return null;
    }
}

function compareVersions(a, b) {
    const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i += 1) {
        const x = pa[i] || 0;
        const y = pb[i] || 0;
        if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
}

function fetchLatest() {
    return new Promise((resolve, reject) => {
        const req = https.get(ROBLOX_VERSION_URL, { timeout: 8000, headers: { 'User-Agent': 'Mko-ware-helper' } }, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                reject(new Error('Roblox answered HTTP ' + res.statusCode));
                return;
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => {
                try {
                    const version = JSON.parse(body).version;
                    if (typeof version !== 'string' || !version) throw new Error('no version');
                    resolve(version);
                } catch (_err) {
                    reject(new Error('Roblox did not report a version'));
                }
            });
        });
        req.on('timeout', () => req.destroy(new Error('Roblox timeout')));
        req.on('error', reject);
    });
}

async function latestVersion(fresh) {
    if (!fresh && latestCache.version && Date.now() - latestCache.at < CACHE_MS) return latestCache.version;
    const version = await fetchLatest();
    latestCache = { version: version, at: Date.now() };
    return version;
}

async function status(fresh) {
    const installed = installedVersion();
    let latest = null;
    try { latest = await latestVersion(fresh); } catch (_err) { latest = null; }
    return {
        installed: installed,
        latest: latest,
        upToDate: !!(installed && latest && compareVersions(installed, latest) >= 0),
        updating: updating,
        lastResult: lastResult,
        helper: 'mko-ware'
    };
}

/* Same steps as the official "Update Roblox" flow:
   quit Roblox, download Roblox's official installer, check Roblox's
   code signature (Team ID 2CFABCH843), then run the installer.
   MKO_UPDATE_SCRIPT replaces this script (used by tests). */
const UPDATE_SCRIPT = process.env.MKO_UPDATE_SCRIPT || `
set -e
set -o pipefail
echo "step:quit"
for process_name in RobloxPlayer RobloxPlayerBeta Roblox; do pkill -x "$process_name" 2>/dev/null || true; done
sleep 2
if pgrep -x 'Roblox|RobloxPlayer|RobloxPlayerBeta' >/dev/null; then
  echo "Roblox is still open. Quit Roblox and try again."
  exit 1
fi
echo "step:download"
work="$(mktemp -d)"
mkdir "$work/mount"
trap 'hdiutil detach "$work/mount" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
curl -fsSL --max-time 600 "https://setup.rbxcdn.com/mac/Roblox.dmg" -o "$work/Roblox.dmg"
echo "step:verify"
hdiutil attach -readonly -nobrowse -mountpoint "$work/mount" "$work/Roblox.dmg" >/dev/null
installer="$(find "$work/mount" -maxdepth 1 -name 'RobloxPlayerInstaller.app' -print -quit)"
[ -n "$installer" ]
codesign --verify --deep --strict "$installer"
codesign -dv "$installer" 2>&1 | grep -q '^TeamIdentifier=${ROBLOX_TEAM_ID}$'
echo "step:install"
open -W "$installer"
echo "Roblox installer finished"
`;

function runUpdate() {
    return new Promise((resolve) => {
        const target = latestCache.version;
        let settled = false;
        const child = spawn('/bin/bash', ['-c', UPDATE_SCRIPT], { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: os.homedir() } });
        let output = '';
        let timedOut = false;
        const collect = (chunk) => {
            output += chunk.toString();
            if (output.length > 8192) output = output.slice(-8192);
        };
        child.stdout.on('data', collect);
        child.stderr.on('data', collect);
        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill('SIGTERM'); } catch (_err) { /* ignore */ }
        }, UPDATE_TIMEOUT_MS);
        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            updating = false;
            latestCache = { version: null, at: 0 };
            lastResult = result;
            logLine('update finished ok=' + result.ok + ' ' + result.message);
            resolve();
        };
        child.on('error', (err) => {
            finish({ ok: false, at: Date.now(), message: 'Could not start the Roblox installer: ' + err.message });
        });
        child.on('close', (code) => {
            const lines = output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('step:'));
            const last = lines.length ? lines[lines.length - 1] : '';
            if (timedOut) {
                finish({ ok: false, at: Date.now(), message: 'The Roblox installer did not finish in time. Open Roblox once, then check again.' });
                return;
            }
            if (code === 0) {
                const installed = installedVersion();
                if (installed && target && compareVersions(installed, target) < 0) {
                    finish({ ok: false, at: Date.now(), message: 'The Roblox installer finished, but Roblox ' + installed + ' is still installed (newest: ' + target + '). Open Roblox once, then run the update again.' });
                } else {
                    finish({ ok: true, at: Date.now(), message: installed ? ('Roblox ' + installed + ' is installed.') : 'Roblox is installed.' });
                }
            } else {
                finish({ ok: false, at: Date.now(), message: last || 'The Roblox update did not finish (exit code ' + code + ').' });
            }
        });
        logLine('update started (target ' + (target || 'unknown') + ')');
    });
}

function originOf(req) {
    return typeof req.headers.origin === 'string' ? req.headers.origin : '';
}

function originAllowed(req) {
    const origin = originOf(req);
    return !origin || ALLOWED_ORIGINS.indexOf(origin) !== -1;
}

function corsHeaders(req) {
    const headers = { 'Vary': 'Origin' };
    const origin = originOf(req);
    if (origin && ALLOWED_ORIGINS.indexOf(origin) !== -1) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Mko-Ware';
        headers['Access-Control-Max-Age'] = '600';
    }
    return headers;
}

function send(req, res, code, payload) {
    const body = Buffer.from(JSON.stringify(payload));
    res.writeHead(code, Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store'
    }, corsHeaders(req)));
    res.end(body);
}

const server = http.createServer(async (req, res) => {
    const host = String(req.headers.host || '');
    if (host !== HOST + ':' + PORT && host !== 'localhost:' + PORT) {
        send(req, res, 403, { error: 'forbidden host' });
        return;
    }
    const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
    const origin = originOf(req);
    if (req.method === 'OPTIONS') {
        if (!originAllowed(req)) {
            res.writeHead(403, corsHeaders(req));
            res.end();
            return;
        }
        res.writeHead(204, corsHeaders(req));
        res.end();
        return;
    }
    try {
        if (url.pathname === '/ping' && req.method === 'GET') {
            send(req, res, 200, { ok: true, helper: 'mko-ware' });
            return;
        }
        if (url.pathname === '/status' && req.method === 'GET') {
            if (origin && !originAllowed(req)) {
                send(req, res, 403, { error: 'forbidden origin' });
                return;
            }
            if (url.searchParams.get('fresh') === '1') logLine('status check origin=' + (origin || 'none'));
            send(req, res, 200, await status(url.searchParams.get('fresh') === '1'));
            return;
        }
        if (url.pathname === '/update-roblox' && req.method === 'POST') {
            req.resume();
            if (!originAllowed(req)) {
                logLine('update refused origin=' + origin);
                send(req, res, 403, { error: 'forbidden origin' });
                return;
            }
            if (String(req.headers['x-mko-ware'] || '') !== '1') {
                send(req, res, 400, { error: 'missing X-Mko-Ware header' });
                return;
            }
            if (updating) {
                send(req, res, 200, { started: false, message: 'A Roblox update is already running.' });
                return;
            }
            updating = true;
            lastResult = null;
            void runUpdate();
            send(req, res, 200, { started: true });
            return;
        }
        send(req, res, 404, { error: 'not found' });
    } catch (err) {
        send(req, res, 500, { error: String((err && err.message) || err) });
    }
});

server.on('error', (err) => {
    logLine('server error: ' + err.message);
    process.exit(1);
});

server.listen(PORT, HOST, () => {
    logLine('Mko ware helper listening on http://' + HOST + ':' + PORT);
});
