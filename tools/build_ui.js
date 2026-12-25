'use strict';
/*
 * Builds the Mko ware index.html from:
 *   - ui/ui.css, ui/ui_body.html, ui/ui.js   the Mko ware interface
 *   - the app engine JS of the installed Opiumware (embedded index.html in the binary)
 * Then compresses it with brotli and pads it to exactly the embedded asset
 * length of the target binary, writing index.final.html, index.final.br and
 * build-info.json.
 *
 * Usage:
 *   node build_ui.js --base <extracted index.html> --bin <Opiumware binary> --out-dir <dir>
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { findIndexAsset, compressToExactLength } = require('./asset');

const HERE = __dirname;
const KIT = path.join(HERE, '..');
const UI_DIR = path.join(KIT, 'ui');

const BRAND_NAME = 'Mko ware';
const BRAND_AI = 'Mko AI';

function arg(name, fallback) {
    const i = process.argv.indexOf('--' + name);
    if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
    return fallback;
}

const baseHtmlPath = arg('base', path.join(KIT, 'ui', 'base.html'));
const binPath = arg('bin', null);
const outDir = path.resolve(arg('out-dir', path.join(KIT, 'build')));
const explicitLength = arg('length', null);

function readText(p) { return fs.readFileSync(p, 'utf8'); }

function inlineScripts(html) {
    const scripts = [];
    const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const attrs = m[1] || '';
        if (/\bsrc\s*=/.test(attrs)) continue;
        const body = m[2];
        if (body && body.trim()) scripts.push(body);
    }
    return scripts;
}

/**
 * Returns the app engine HTML to feed build_ui.
 * A stock Opiumware binary embeds the upstream UI HTML (engine scripts only).
 * A binary that already carries a custom interface (Apple UI / Mko ware) only
 * contributes its largest inline script, which is the unchanged engine JS.
 */
function engineSource(rawHtml) {
    const scripts = inlineScripts(rawHtml);
    if (!scripts.length) throw new Error('No inline app engine script found in the base index.html');
    const customUi = /settings-section-mcp|Apple UI build padding|id="mko-ware-ui"/.test(rawHtml);
    if (!customUi) return { html: rawHtml, kind: 'upstream' };
    const engine = scripts.reduce((a, b) => (b.length > a.length ? b : a));
    if (engine.length < 100000) throw new Error('Could not find the Opiumware engine script in the existing interface');
    return {
        html: '<!DOCTYPE html>\n<html><head><meta charset="utf-8"></head><body><script>\n' + engine + '\n</script></body></html>',
        kind: 'engine-only'
    };
}

/** Small compatibility patches applied to the engine JS. */
function patchAppJs(js) {
    const notes = [];
    // 1) New files are saved into the normal Opiumware scripts folder (~/Opiumware/workspace) by default.
    const saveAnchor = "const selected = await save({ defaultPath: fileItem.name || 'untitled.lua' });";
    const saveReplacement = [
        "let __owDefaultSave = fileItem.name || 'untitled.lua';",
        "try { const __owWs = await resolveOpiumwareFolderPath(OPIUMWARE_WORKSPACE_SUBDIR); if (__owWs) __owDefaultSave = __owWs.replace(/\\/+$/, '') + '/' + __owDefaultSave; } catch (_owErr) { }",
        "const selected = await save({ defaultPath: __owDefaultSave });"
    ].join('\n                    ');
    if (js.includes(saveAnchor)) {
        js = js.replace(saveAnchor, saveReplacement);
        notes.push('saveFile defaults into ~/Opiumware/workspace');
    } else if (!/__owDefaultSave/.test(js)) {
        throw new Error('saveFile anchor not found in the app engine JS. Update patchAppJs() in build_ui.js so saveFile still defaults into ~/Opiumware/workspace.');
    }
    // 2) Mko ware branding for engine texts shown to the user.
    //    Paths (…/Opiumware), protocol names (OpiumwareScript / OpiumwareSetting),
    //    identifiers (resolveOpiumwareFolderPath, opiumware-ai-*) and URLs stay unchanged.
    const guard = "const OPIUMWARE_HOME_DIRNAME = 'Opiumware';";
    const token = "const OPIUMWARE_HOME_DIRNAME = '__mko_keep_home__';";
    if (!js.includes(guard)) throw new Error('OPIUMWARE_HOME_DIRNAME guard not found in the app engine JS');
    let out = js.split(guard).join(token);
    const aiCount = (out.match(/OpiumwareAI/g) || []).length;
    out = out.split('OpiumwareAI').join(BRAND_AI);
    let nameCount = 0;
    out = out.replace(/(?<![A-Za-z0-9_\-/.@~$])Opiumware(?![A-Za-z0-9_\-/.])/g, () => { nameCount += 1; return BRAND_NAME; });
    out = out.split(token).join(guard);
    if (nameCount < 10) throw new Error('Mko ware branding found too few engine title strings (' + nameCount + ')');
    notes.push('Mko ware branding in engine texts (' + nameCount + ' title strings, ' + aiCount + ' AI name strings)');
    return { js: out, notes };
}

function compressScriptForCheck(text) {
    // Ensure inline JS cannot terminate the script element early.
    return text.replace(/<\/script/gi, '<\\/script');
}

/** Minifies our own CSS: drops comments and collapses whitespace around punctuation. */
function minifyCss(css) {
    return css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s*([{}:;,>~+])\s*/g, '$1')
        .replace(/;}/g, '}')
        .replace(/\n+/g, '')
        .trim();
}

async function main() {
    if (!fs.existsSync(baseHtmlPath)) throw new Error('Base index.html not found: ' + baseHtmlPath);
    const rawBase = readText(baseHtmlPath);
    const source = engineSource(rawBase);
    const baseHtml = source.html;
    const scripts = inlineScripts(baseHtml);
    console.log(`Base HTML: ${baseHtmlPath} (${Buffer.byteLength(rawBase)} bytes, ${source.kind})`);
    let appJs = scripts.join('\n');
    const patched = patchAppJs(appJs);
    appJs = compressScriptForCheck(patched.js);
    console.log(`  app engine JS: ${Buffer.byteLength(appJs)} bytes`);
    patched.notes.forEach((n) => console.log('  - ' + n));

    const css = minifyCss(readText(path.join(UI_DIR, 'ui.css')));
    const body = readText(path.join(UI_DIR, 'ui_body.html'));
    const uiJs = compressScriptForCheck(readText(path.join(UI_DIR, 'ui.js')).replace(/\/\*[\s\S]*?\*\//g, ''));
    if (/<\/style/i.test(css)) throw new Error('ui.css must not contain </style>');
    if (/<\/script/i.test(uiJs)) throw new Error('ui.js must not contain </script>');

    let targetLength = explicitLength ? parseInt(explicitLength, 10) : null;
    if (!targetLength) {
        if (!binPath) throw new Error('Pass --bin <Opiumware binary> or --length <bytes>');
        const bin = fs.readFileSync(binPath);
        const asset = findIndexAsset(bin);
        targetLength = asset.length;
        console.log(`Target binary: ${binPath} -> /index.html @${asset.offset}, length ${asset.length} (found via ${asset.via})`);
    }

    let html = [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '    <meta charset="UTF-8">',
        '    <meta name="viewport" content="width=device-width, initial-scale=1.0">',
        '    <meta name="application-name" content="' + BRAND_NAME + '">',
        '    <title>' + BRAND_NAME + '</title>',
        '    <link href="https://fonts.googleapis.com/css2?family=Fira+Code&family=Cascadia+Code&family=Source+Code+Pro&family=JetBrains+Mono:wght@400;500;600&family=Roboto+Mono&family=Inconsolata&family=Ubuntu+Mono&family=IBM+Plex+Mono&display=swap" rel="stylesheet">',
        '    <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" rel="stylesheet">',
        '    <script src="https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.36.1/min/vs/loader.min.js"></script>',
        '    <script src="./intellisense.js"></script>',
        '    <style>',
        css,
        '    </style>',
        '</head>',
        '<body>',
        body,
        '    <script>',
        appJs,
        '    </script>',
        '    <script>',
        uiJs,
        '    </script>',
        '</body>',
        '</html>',
        ''
    ].join('\n');
    // Line-leading indentation and blank lines are not needed; this frees brotli
    // headroom for the Mko ware texts and the Roblox section.
    html = html.replace(/\n[ \t]+/g, '\n').replace(/\n{2,}/g, '\n').replace(/[ \t]+\n/g, '\n');

    fs.mkdirSync(outDir, { recursive: true });
    const rawOut = path.join(outDir, 'index.final.html');
    const brOut = path.join(outDir, 'index.final.br');
    fs.writeFileSync(path.join(outDir, 'index.composed.html'), html);
    console.log(`Composed HTML: ${Buffer.byteLength(html)} bytes (css ${Buffer.byteLength(css)}, body ${Buffer.byteLength(body)}, ui.js ${Buffer.byteLength(uiJs)}, app.js ${Buffer.byteLength(appJs)})`);

    const result = await compressToExactLength(html, targetLength, console.log);
    fs.writeFileSync(rawOut, result.html);
    fs.writeFileSync(brOut, result.br);
    const info = {
        builtAt: new Date().toISOString(),
        baseHtml: baseHtmlPath,
        binary: binPath,
        sourceKind: source.kind,
        targetLength: targetLength,
        compressedBytes: result.br.length,
        paddedHtmlBytes: result.html.length,
        padChars: result.padChars,
        quality: result.quality,
        appJsSha256: crypto.createHash('sha256').update(appJs).digest('hex'),
        brSha256: crypto.createHash('sha256').update(result.br).digest('hex'),
        htmlSha256: crypto.createHash('sha256').update(result.html).digest('hex'),
        patches: patched.notes
    };
    fs.writeFileSync(path.join(outDir, 'build-info.json'), JSON.stringify(info, null, 2));
    console.log('WROTE', rawOut, 'and', brOut);
    console.log('Done:', JSON.stringify({ compressedBytes: result.br.length, targetLength: targetLength, padChars: result.padChars, quality: result.quality }));
}

main().catch((err) => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(1);
});
