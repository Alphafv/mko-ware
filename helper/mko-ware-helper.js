#!/usr/bin/env node
'use strict';
/*
 * Mko ware helper: a tiny local service for the Mko ware interface.
 * It answers on http://127.0.0.1:38474 only and is started by launchd
 * (com.alphafv.mkoware.helper) through the Mko ware installer.
 *
 *   GET  /status          installed + newest Roblox version
 *   GET  /status?fresh=1  same, but asks Roblox again instead of using the cache
 *   POST /update-roblox   downloads the newest official Roblox and runs Roblox's installer
 *   GET  /ping            health check
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const HOST = '127.0.0.1';
const PORT = 38474;
const ROBLOX_APP = '/Applications/Roblox.app';
const ROBLOX_INFO = path.join(ROBLOX_APP, 'Contents', 'Info.plist');
const ROBLOX_VERSION_URL = 'https://clientsettingscdn.roblox.com/v2/client-version/MacPlayer';
const ROBLOX_TEAM_ID = '2CFABCH843';
const CACHE_MS = 5 * 60 * 1000;
const LOG_FILE = '/tmp/mko-ware-helper.log';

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
        upToDate: !!(installed && latest && installed === latest),
        updating: updating,
        lastResult: lastResult,
        helper: 'mko-ware'
    };
}

/* Same steps as the official "Update Roblox" flow:
   quit Roblox, download Roblox's official installer, check Roblox's
   code signature (Team ID 2CFABCH843), then run the installer. */
const UPDATE_SCRIPT = `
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
        const child = spawn('/bin/bash', ['-c', UPDATE_SCRIPT], { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: os.homedir() } });
        let output = '';
        const collect = (chunk) => {
            output += chunk.toString();
            if (output.length > 8192) output = output.slice(-8192);
        };
        child.stdout.on('data', collect);
        child.stderr.on('data', collect);
        child.on('error', (err) => {
            updating = false;
            lastResult = { ok: false, at: Date.now(), message: 'Could not start the Roblox installer: ' + err.message };
            resolve();
        });
        child.on('close', (code) => {
            updating = false;
            latestCache = { version: null, at: 0 };
            const lines = output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('step:'));
            const last = lines.length ? lines[lines.length - 1] : '';
            if (code === 0) {
                const installed = installedVersion();
                lastResult = { ok: true, at: Date.now(), message: installed ? ('Roblox ' + installed + ' is installed.') : 'Roblox is installed.' };
            } else {
                lastResult = { ok: false, at: Date.now(), message: last || 'The Roblox update did not finish (exit code ' + code + ').' };
            }
            logLine('update finished code=' + code + ' ' + lastResult.message);
            resolve();
        });
        logLine('update started');
    });
}

function send(res, code, payload) {
    const body = Buffer.from(JSON.stringify(payload));
    res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end(body);
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
    if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
        res.end();
        return;
    }
    try {
        if (url.pathname === '/ping' && req.method === 'GET') {
            send(res, 200, { ok: true, helper: 'mko-ware' });
            return;
        }
        if (url.pathname === '/status' && req.method === 'GET') {
            send(res, 200, await status(url.searchParams.get('fresh') === '1'));
            return;
        }
        if (url.pathname === '/update-roblox' && req.method === 'POST') {
            req.resume();
            if (updating) {
                send(res, 200, { started: false, message: 'A Roblox update is already running.' });
                return;
            }
            updating = true;
            lastResult = null;
            void runUpdate();
            send(res, 200, { started: true });
            return;
        }
        send(res, 404, { error: 'not found' });
    } catch (err) {
        send(res, 500, { error: String((err && err.message) || err) });
    }
});

server.on('error', (err) => {
    logLine('server error: ' + err.message);
    process.exit(1);
});

server.listen(PORT, HOST, () => {
    logLine('Mko ware helper listening on http://' + HOST + ':' + PORT);
});
