/* Mko ware UI layer: MCP controls, Roblox version tools, scripts folder helpers, live workspace sync. */
(function () {
    'use strict';

    var HELPER_URL = 'http://127.0.0.1:38473';
    var mcpStatusInFlight = false;
    var mcpToggleInFlight = false;
    var mcpLastStatus = null;
    var workspaceOpenedForSession = false;
    var treeSyncRunning = false;
    var treeSyncTimer = null;

    /* ---------- MCP helper bridge ---------- */
    async function mcpFetch(path, method, bodyObj) {
        method = method || 'GET';
        var url = HELPER_URL + path;
        var tauriError = null;
        if (typeof tauriHttp !== 'undefined' && tauriHttp && typeof tauriHttp.fetch === 'function') {
            try {
                var options = { method: method };
                if (bodyObj !== null && bodyObj !== undefined) {
                    if (tauriHttp.Body && typeof tauriHttp.Body.json === 'function') {
                        options.body = tauriHttp.Body.json(bodyObj);
                    } else {
                        options.headers = { 'Content-Type': 'application/json' };
                        options.body = JSON.stringify(bodyObj);
                    }
                }
                var response = await tauriHttp.fetch(url, options);
                if (!response.ok) throw new Error('MCP helper returned HTTP ' + response.status);
                return response.data;
            } catch (err) {
                tauriError = err;
            }
        }
        try {
            var fallback = await fetch(url, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: bodyObj === null || bodyObj === undefined ? undefined : JSON.stringify(bodyObj)
            });
            if (!fallback.ok) throw new Error('MCP helper returned HTTP ' + fallback.status);
            return await fallback.json();
        } catch (err) {
            throw tauriError || err;
        }
    }

    function setText(id, text) {
        var el = document.getElementById(id);
        if (el) el.textContent = text;
    }

    function applyMcpUi(status) {
        mcpLastStatus = status;
        var enabled = !!(status && status.enabled);
        var toggle = document.getElementById('settingMcpEnabled');
        if (toggle) toggle.checked = enabled;
        var port = status && status.port ? parseInt(status.port, 10) : 38473;
        if (!port || port < 1 || port > 65535) port = 38473;
        var endpoint = 'http://127.0.0.1:' + port + '/mcp';
        setText('mcpInfoEndpoint', endpoint);
        var statusText = document.getElementById('settingMcpStatus');
        if (statusText) {
            statusText.textContent = enabled
                ? ('MCP is ON. Endpoint: ' + endpoint)
                : 'MCP is OFF. Turn the switch on to let AI agents control Mko ware and Roblox.';
        }
        var pill = document.getElementById('settingMcpState');
        if (pill) {
            pill.classList.remove('on', 'off', 'err');
            pill.classList.add(enabled ? 'on' : 'off');
            setText('settingMcpStateLabel', enabled ? 'Online' : 'Offline');
        }
        var chip = document.getElementById('mcpTitleChip');
        if (chip) chip.classList.toggle('off', !enabled);
        setText('mcpTitleChipLabel', enabled ? 'MCP On' : 'MCP Off');
    }

    function applyMcpUnreachable() {
        mcpLastStatus = null;
        var toggle = document.getElementById('settingMcpEnabled');
        if (toggle) toggle.checked = false;
        var statusText = document.getElementById('settingMcpStatus');
        if (statusText) statusText.textContent = 'MCP helper is not reachable. Run ~/Opiumware/mcp/install-mcp.sh in Terminal, then reopen Settings.';
        var pill = document.getElementById('settingMcpState');
        if (pill) {
            pill.classList.remove('on', 'off');
            pill.classList.add('err');
            setText('settingMcpStateLabel', 'Helper offline');
        }
        var chip = document.getElementById('mcpTitleChip');
        if (chip) chip.classList.add('off');
        setText('mcpTitleChipLabel', 'MCP Off');
    }

    async function refreshMcpSetting() {
        if (mcpStatusInFlight || mcpToggleInFlight) return;
        mcpStatusInFlight = true;
        try {
            var status = await mcpFetch('/api/status');
            if (!mcpToggleInFlight) applyMcpUi(status);
        } catch (err) {
            if (!mcpToggleInFlight) applyMcpUnreachable();
        } finally {
            mcpStatusInFlight = false;
        }
    }

    async function toggleMcpSetting() {
        var toggle = document.getElementById('settingMcpEnabled');
        if (!toggle || mcpToggleInFlight) return;
        var enabled = !!toggle.checked;
        mcpToggleInFlight = true;
        try {
            var status = await mcpFetch(enabled ? '/api/enable' : '/api/disable', 'POST', { enabled: enabled });
            applyMcpUi(status);
            var port = status && status.port ? status.port : 38473;
            if (typeof showToast === 'function') showToast(enabled ? ('MCP enabled on 127.0.0.1:' + port + '.') : 'MCP disabled.', 'success');
            if (typeof logTerminal === 'function') logTerminal(enabled ? ('MCP server enabled (http://127.0.0.1:' + port + '/mcp).') : 'MCP server disabled.', 'info');
        } catch (err) {
            toggle.checked = !enabled;
            var text = String(err && err.message ? err.message : err);
            if (typeof showToast === 'function') showToast('MCP update failed: ' + text, 'error');
            if (typeof logTerminal === 'function') logTerminal('MCP update failed: ' + text, 'error');
            void refreshMcpSetting();
        } finally {
            mcpToggleInFlight = false;
        }
    }

    async function copyText(text, label) {
        try {
            if (typeof clipboard !== 'undefined' && clipboard && typeof clipboard.writeText === 'function') {
                await clipboard.writeText(text);
            } else if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
            } else {
                throw new Error('Clipboard unavailable');
            }
            if (typeof showToast === 'function') showToast(label + ' copied.', 'success');
        } catch (err) {
            if (typeof showToast === 'function') showToast('Copy failed: ' + err, 'error');
        }
    }

    function mcpEndpointUrl() {
        var port = (mcpLastStatus && mcpLastStatus.port) ? parseInt(mcpLastStatus.port, 10) : 38473;
        if (!port || port < 1 || port > 65535) port = 38473;
        return 'http://127.0.0.1:' + port + '/mcp';
    }

    function copyMcpEndpoint() {
        void copyText(mcpEndpointUrl(), 'MCP endpoint URL');
    }

    function copyMcpStdioCommand() {
        void copyText('node "$HOME/Opiumware/mcp/opiumware-mcp.js" stdio', 'MCP stdio command');
    }

    function jumpSettingsSection(sectionId) {
        var el = document.getElementById(sectionId);
        if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: reduceMotionEnabled() ? 'auto' : 'smooth', block: 'start' });
        }
    }

    function openMcpSettings() {
        try {
            if (typeof switchView === 'function' && typeof currentView !== 'undefined' && currentView !== 'settings') {
                switchView('settings');
            }
            setTimeout(function () { jumpSettingsSection('settings-section-mcp'); }, 80);
        } catch (_err) { /* ignore */ }
    }

    /* ---------- Scripts workspace (shared Opiumware / Mko ware scripts folder) ---------- */
    async function getScriptsWorkspacePath() {
        if (typeof resolveOpiumwareFolderPath === 'function') {
            return await resolveOpiumwareFolderPath('workspace');
        }
        throw new Error('Workspace path unavailable');
    }

    async function openScriptsFolder() {
        try {
            var menu = document.getElementById('sidebar-options-menu');
            if (menu) menu.style.display = 'none';
            var ws = await getScriptsWorkspacePath();
            if (typeof currentView !== 'undefined' && currentView === 'search' && typeof isSearching !== 'undefined' && isSearching) {
                try { abortController.abort(); } catch (_e) { /* ignore */ }
            }
            if (typeof projectPath !== 'undefined' && projectPath && projectPath.replace(/\/+$/, '') === ws.replace(/\/+$/, '')) {
                if (currentView !== 'explorer') switchView('explorer');
                var tabCount = (typeof openTabs !== 'undefined' && Array.isArray(openTabs)) ? openTabs.length : 0;
                if (tabCount === 0) {
                    // Scripts folder is already loaded, but the editor is on the welcome screen:
                    // open a blank script so the Explorer and editor are visible.
                    if (typeof createBlankTab === 'function') createBlankTab('', { preservePanelTab: true });
                    if (typeof setWelcomeScreenVisible === 'function') setWelcomeScreenVisible(false);
                    if (typeof scheduleEditorStateSave === 'function') scheduleEditorStateSave(80);
                }
                if (typeof refreshWorkspace === 'function') refreshWorkspace();
                else if (typeof refreshTreePreserveState === 'function') void refreshTreePreserveState();
                if (typeof showToast === 'function') showToast('Scripts folder opened: ~/Opiumware/workspace', 'success');
                return;
            }
            var ok = await openFolderPath(ws, { silentError: true });
            if (ok) {
                if (typeof showToast === 'function') showToast('Scripts folder opened: ~/Opiumware/workspace', 'success');
            } else if (typeof showToast === 'function') {
                showToast('Could not open ~/Opiumware/workspace', 'warning');
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast('Could not open scripts folder: ' + err, 'error');
        }
    }

    // On launch the app restores currentView='explorer' and calls switchView('explorer')
    // while Explorer is already active, which toggles the sidebar shut. Expand it again
    // once after boot so the saved scripts folder is visible right away.
    function restoreSidebarAfterBoot() {
        try {
            if (typeof currentView === 'undefined' || currentView !== 'explorer') return;
            var sidebar = document.getElementById('sidebar');
            if (!sidebar || !sidebar.classList.contains('collapsed')) return;
            sidebarCollapsedByUser = false;
            sidebar.classList.remove('collapsed');
            sidebar.style.display = 'flex';
            var resizer = document.getElementById('sidebar-resizer');
            if (resizer) resizer.style.display = 'block';
            if (typeof applySidebarWidth === 'function') applySidebarWidth();
            document.querySelectorAll('.activity-icon').forEach(function (i) { i.classList.remove('active'); });
            var act = document.getElementById('act-explorer');
            if (act) act.classList.add('active');
            if (typeof updateSidebarEdgeToggle === 'function') updateSidebarEdgeToggle();
            if (typeof queueEditorLayout === 'function') queueEditorLayout();
        } catch (_err) { /* ignore */ }
    }

    async function ensureDefaultWorkspace() {
        if (workspaceOpenedForSession) return;
        if (typeof editorStateLoaded === 'undefined' || !editorStateLoaded) return;
        workspaceOpenedForSession = true;
        try {
            if (typeof projectPath !== 'undefined' && (projectPath || (typeof filePath !== 'undefined' && filePath))) {
                restoreSidebarAfterBoot();
                return;
            }
            var ws = await getScriptsWorkspacePath();
            if (typeof projectPath !== 'undefined' && (projectPath || (typeof filePath !== 'undefined' && filePath))) {
                restoreSidebarAfterBoot();
                return;
            }
            await openFolderPath(ws, { silentError: true });
            restoreSidebarAfterBoot();
        } catch (_err) { /* keep welcome screen if the folder cannot be opened */ }
    }

    /* ---------- Live workspace tree sync (new files from MCP / AI agents appear automatically) ---------- */
    function treeSignature(items) {
        var out = [];
        (function walk(list) {
            if (!Array.isArray(list)) return;
            list.forEach(function (item) {
                if (!item) return;
                out.push((item.kind || '') + ':' + (item.path || item.name || ''));
                if (item.kind === 'directory' && item.isOpen && Array.isArray(item.children)) walk(item.children);
            });
        })(items);
        return out.join('|');
    }

    async function syncWorkspaceTree() {
        if (treeSyncRunning) return;
        if (typeof editorStateLoaded === 'undefined' || !editorStateLoaded) return;
        if (document.hidden) return;
        if (typeof projectPath === 'undefined' || !projectPath) return;
        if (typeof currentView !== 'undefined' && currentView !== 'explorer') return;
        if (typeof isSearching !== 'undefined' && isSearching) return;
        if (typeof isTreeDragging !== 'undefined' && isTreeDragging) return;
        if (typeof refreshTreePreserveState !== 'function') return;
        treeSyncRunning = true;
        try {
            var before = treeSignature(typeof fileTreeData !== 'undefined' ? fileTreeData : []);
            await refreshTreePreserveState();
            var after = treeSignature(typeof fileTreeData !== 'undefined' ? fileTreeData : []);
            if (before !== after && typeof renderTree === 'function') {
                var container = document.getElementById('fileTree');
                var scrollTop = container ? container.scrollTop : 0;
                renderTree(fileTreeData, container);
                if (container) container.scrollTop = scrollTop;
            }
        } catch (_err) { /* transient fs errors are ignored */ } finally {
            treeSyncRunning = false;
        }
    }

    function startTreeSync() {
        if (treeSyncTimer) return;
        treeSyncTimer = setInterval(function () {
            void syncWorkspaceTree();
            void ensureDefaultWorkspace();
        }, 2600);
    }

    /* ---------- One-time theme migration to Apple Dark ---------- */
    function migrateThemeToAppleDark() {
        try {
            if (localStorage.getItem('setting_apple_ui_theme_v1') === '1') return;
            localStorage.setItem('setting_apple_ui_theme_v1', '1');
            var current = localStorage.getItem('setting_theme');
            if (!current || current === 'vs') {
                localStorage.setItem('setting_theme', 'modern-dark');
                var sel = document.getElementById('settingTheme');
                if (sel) {
                    sel.value = 'modern-dark';
                    if (typeof syncCustomSelect === 'function') {
                        try { syncCustomSelect(sel); } catch (_e) { /* ignore */ }
                    }
                }
                if (typeof applyTheme === 'function') {
                    try { applyTheme(); } catch (_e) { /* ignore */ }
                }
            }
        } catch (_err) { /* storage unavailable */ }
    }

    /* ---------- Accent colors (Lunaris-style swatches, Wave-style palette, official monochrome Graphite) ---------- */
    var ACCENT_PRESETS = { blue: '#0a84ff', graphite: '#f4f4f6', purple: '#bf5af2', pink: '#ff375f', red: '#ff453a', orange: '#ff9f0a', yellow: '#ffd60a', green: '#30d158', teal: '#40c8e0' };
    var ACCENT_ORDER = ['blue', 'graphite', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'teal'];
    var ACCENT_PROPS = ['--accent-blue', '--accent-rgb', '--glow', '--accent-text', '--accent-contrast'];

    function isValidHex(value) {
        return /^#[0-9a-f]{6}$/i.test(String(value || ''));
    }

    function accentRgb(hex) {
        return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    }

    function mixAccent(rgb, target, amount) {
        return '#' + rgb.map(function (channel) {
            return Math.round(channel + (target - channel) * amount).toString(16).padStart(2, '0');
        }).join('');
    }

    function readAccentState() {
        var name = 'blue';
        var color = '#0a84ff';
        try {
            name = localStorage.getItem('setting_accent') || 'blue';
            color = localStorage.getItem('setting_accent_custom') || '#0a84ff';
        } catch (_err) { /* storage unavailable */ }
        if (name !== 'custom' && !ACCENT_PRESETS[name]) name = 'blue';
        if (!isValidHex(color)) color = '#0a84ff';
        return { name: name, color: color };
    }

    function renderAccent(state) {
        var root = document.documentElement;
        var body = document.body;
        var name = state.name === 'custom' ? 'custom' : (ACCENT_PRESETS[state.name] ? state.name : 'blue');
        var hex = (name === 'custom' ? state.color : ACCENT_PRESETS[name]).toLowerCase();
        root.dataset.accent = name;
        var rgb = accentRgb(hex);
        var light = !!(body && body.classList.contains('theme-light'));
        // In the light theme, darken bright accents so buttons and text stay readable on white.
        var effHex = light ? mixAccent(rgb, 0, 0.45) : hex;
        var effRgb = accentRgb(effHex);
        var luminance = (0.2126 * effRgb[0] + 0.7152 * effRgb[1] + 0.0722 * effRgb[2]) / 255;
        var textHex = light ? mixAccent(effRgb, 0, 0.15) : mixAccent(rgb, 255, 0.36);
        var contrast = luminance > 0.4 ? '#0d0d0f' : '#ffffff';
        var targets = body ? [root, body] : [root];
        targets.forEach(function (el) {
            if (name === 'blue') {
                ACCENT_PROPS.forEach(function (prop) { el.style.removeProperty(prop); });
                return;
            }
            el.style.setProperty('--accent-blue', effHex);
            el.style.setProperty('--accent-rgb', effRgb.join(', '));
            el.style.setProperty('--glow', 'rgba(' + effRgb.join(', ') + ', 0.35)');
            el.style.setProperty('--accent-text', textHex);
            el.style.setProperty('--accent-contrast', contrast);
        });
        document.querySelectorAll('.accent-swatch[data-accent]').forEach(function (btn) {
            var on = btn.getAttribute('data-accent') === name;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        var customSwatch = document.getElementById('accentCustomSwatch');
        if (customSwatch) {
            customSwatch.classList.toggle('active', name === 'custom');
            customSwatch.setAttribute('aria-checked', name === 'custom' ? 'true' : 'false');
        }
        var customInput = document.getElementById('accentCustomInput');
        if (customInput && name === 'custom') customInput.value = hex;
    }

    function setAccent(name, color) {
        if (name !== 'custom' && !ACCENT_PRESETS[name]) name = 'blue';
        var state = { name: name, color: name === 'custom' && isValidHex(color) ? color.toLowerCase() : readAccentState().color };
        try {
            localStorage.setItem('setting_accent', state.name);
            if (state.name === 'custom') localStorage.setItem('setting_accent_custom', state.color);
        } catch (_err) { /* storage unavailable */ }
        renderAccent(state);
    }

    function cycleAccent() {
        var index = ACCENT_ORDER.indexOf(readAccentState().name);
        var next = ACCENT_ORDER[index < 0 ? 0 : (index + 1) % ACCENT_ORDER.length];
        setAccent(next);
        if (typeof showToast === 'function') showToast('Accent color: ' + next.charAt(0).toUpperCase() + next.slice(1), 'info');
    }

    function bindAccentPicker() {
        var picker = document.getElementById('accentPicker');
        if (picker) {
            picker.addEventListener('click', function (event) {
                var swatch = event.target && event.target.closest ? event.target.closest('.accent-swatch[data-accent]') : null;
                if (swatch) setAccent(swatch.getAttribute('data-accent'));
            });
        }
        var customInput = document.getElementById('accentCustomInput');
        if (customInput) customInput.addEventListener('input', function () { setAccent('custom', customInput.value); });
        renderAccent(readAccentState());
        if (typeof MutationObserver === 'function') {
            new MutationObserver(function () { renderAccent(readAccentState()); })
                .observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
    }

    /* ---------- Reduce motion (official Opiumware UI toggle + Lunaris no-anim class) ---------- */
    function reduceMotionEnabled() {
        try { return localStorage.getItem('setting_apple_reduce_motion') === '1'; } catch (_err) { return false; }
    }

    function applyReduceMotion() {
        var on = reduceMotionEnabled();
        document.body.classList.toggle('reduce-motion', on);
        var input = document.getElementById('settingReduceMotion');
        if (input) input.checked = on;
        if (typeof backdrop !== 'undefined' && backdrop && backdrop.active && backdrop.mode !== 'video') {
            if (on) { stopBackdropLoop(); drawBackdrop(14); }
            else { startBackdropLoop(); }
        }
    }

    var reduceMotionTimer = null;

    function setReduceMotion(on) {
        try { localStorage.setItem('setting_apple_reduce_motion', on ? '1' : '0'); } catch (_err) { /* ignore */ }
        clearTimeout(reduceMotionTimer);
        // Let the toggle finish its own slide before freezing transitions, otherwise WebKit can leave the knob stale.
        if (on && !document.body.classList.contains('reduce-motion')) {
            var input = document.getElementById('settingReduceMotion');
            if (input) input.checked = true;
            reduceMotionTimer = setTimeout(applyReduceMotion, 300);
            return;
        }
        applyReduceMotion();
    }

    function toggleReduceMotion() {
        var next = !reduceMotionEnabled();
        setReduceMotion(next);
        if (typeof showToast === 'function') showToast(next ? 'Reduce motion on.' : 'Reduce motion off.', 'info');
    }

    function bindReduceMotion() {
        applyReduceMotion();
        var input = document.getElementById('settingReduceMotion');
        if (input) input.addEventListener('change', function () { setReduceMotion(!!input.checked); });
    }

    /* ---------- Theme system: 25 palettes with their own signature accents ---------- */
    var THEMES = {
        'modern-dark': { bg: '0d0e13' },
        'midnight': { bg: '070c1c' },
        'ocean': { bg: '05161f' },
        'forest': { bg: '07160f' },
        'violet': { bg: '100a1e' },
        'sakura': { bg: '180c14' },
        'sunset': { bg: '180c09' },
        'mocha': { bg: '150f0b' },
        'nord': { bg: '242a35' },
        'dracula': { bg: '282a36' },
        'opium-glass': { bg: '00000000' },
        'opium-black': { bg: '050506' },
        'opium-neon': { bg: '070b14' },
        'opium-ember': { bg: '100a07' },
        'cyber': { bg: '070910' },
        'hacker': { bg: '040b06' },
        'mono': { bg: '101013' },
        'vs': { bg: 'ffffff', light: true },
        'paper': { bg: 'fffdf8', light: true },
        'solarized': { bg: 'fffbf0', light: true },
        'rose': { bg: 'fff8fa', light: true },
        'mint': { bg: 'f7fffb', light: true },
        'sky': { bg: 'f7fbff', light: true },
        'sand': { bg: 'fffaf0', light: true },
        'lavender': { bg: 'faf8ff', light: true }
    };
    var THEME_ORDER = Object.keys(THEMES);
    var definedMonacoThemes = {};

    function storedTheme() {
        var name = 'modern-dark';
        try { name = localStorage.getItem('setting_theme') || 'modern-dark'; } catch (_err) { /* storage unavailable */ }
        return THEMES[name] ? name : 'modern-dark';
    }

    function applyEditorTheme(name) {
        var theme = THEMES[name] || THEMES['modern-dark'];
        try {
            if (document.body.dataset.editorBackend === 'ace') {
                if (typeof editor !== 'undefined' && editor && typeof editor.setTheme === 'function') editor.setTheme('modern-dark');
                return;
            }
            if (window.monaco && window.monaco.editor && typeof window.monaco.editor.defineTheme === 'function') {
                // Backdrop transparency comes from CSS (#monaco-container rules); Monaco 0.36 strips alpha from theme colors.
                var id = 'ow-' + name;
                if (!definedMonacoThemes[id]) {
                    window.monaco.editor.defineTheme(id, {
                        base: theme.light ? 'vs' : 'vs-dark',
                        inherit: true,
                        rules: [],
                        colors: {
                            'editor.background': '#' + theme.bg,
                            'editor.foreground': theme.light ? '#1c1c22' : '#e8eaf2',
                            'editor.lineHighlightBackground': theme.light ? '#0000000c' : '#ffffff10',
                            'editorLineNumber.foreground': theme.light ? '#9ca3af' : '#6b7280',
                            'editorLineNumber.activeForeground': theme.light ? '#1c1c22' : '#e8eaf2',
                            'editor.selectionBackground': theme.light ? '#2563eb33' : '#3b82f655'
                        }
                    });
                    definedMonacoThemes[id] = true;
                }
                window.monaco.editor.setTheme(id);
            }
        } catch (_err) { /* editor not ready yet */ }
    }

    function applyTheme() {
        var select = document.getElementById('settingTheme');
        var name = select && THEMES[select.value] ? select.value : storedTheme();
        if (select && select.value !== name) select.value = name;
        try { localStorage.setItem('setting_theme', name); } catch (_err) { /* storage unavailable */ }
        var body = document.body;
        body.setAttribute('data-theme', name);
        body.classList.toggle('theme-light', !!THEMES[name].light);
        renderAccent(readAccentState());
        applyEditorTheme(name);
        try { if (typeof applyEditorBackground === 'function') void applyEditorBackground(); } catch (_err) { /* ignore */ }
    }

    function initTheme() {
        var select = document.getElementById('settingTheme');
        var name = storedTheme();
        if (select) {
            select.value = name;
            if (typeof syncCustomSelect === 'function') { try { syncCustomSelect(select); } catch (_err) { /* ignore */ } }
        }
        applyTheme();
    }

    // The engine's own applyTheme() calls monaco.editor.setTheme('vs' | 'modern-dark' | ...) and resets body
    // classes after boot. Route those calls back to the active palette so the editor keeps our theme and the backdrop look.
    function hookMonacoTheme() {
        var med = window.monaco && window.monaco.editor;
        if (!med || typeof med.setTheme !== 'function') return false;
        if (med.setTheme.__owHooked) return true;
        var orig = med.setTheme;
        var wrapped = function (name) {
            if (typeof name === 'string' && name.indexOf('ow-') === 0) return orig.call(med, name);
            applyTheme();
            return undefined;
        };
        wrapped.__owHooked = true;
        med.setTheme = wrapped;
        return true;
    }

    function watchEditorBoot() {
        var tries = 0;
        var timer = setInterval(function () {
            tries += 1;
            if (hookMonacoTheme()) {
                clearInterval(timer);
                applyTheme();
            } else if (tries > 150) {
                clearInterval(timer);
            }
        }, 100);
        setTimeout(function () { hookMonacoTheme(); applyTheme(); }, 2500);
        setTimeout(function () { hookMonacoTheme(); applyTheme(); }, 6000);
    }

    function themeLabel(name) {
        var opt = document.querySelector('#settingTheme option[value="' + name + '"]');
        return opt ? opt.textContent : name;
    }

    function cycleTheme() {
        var current = storedTheme();
        var next = THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
        var select = document.getElementById('settingTheme');
        if (select) {
            select.value = next;
            if (typeof syncCustomSelect === 'function') { try { syncCustomSelect(select); } catch (_err) { /* ignore */ } }
        }
        applyTheme();
        if (typeof showToast === 'function') showToast('Theme: ' + themeLabel(next), 'info');
    }

    /* ---------- Anime wallpapers from moewalls.com (files in the home folder) ---------- */
    var animeCount = 0; // 0 = not loaded, -1 = loading, > 0 = number of cards

    async function initAnimeGallery() {
        var row = document.getElementById('backdropAnimeRow');
        var grid = document.getElementById('backdropAnimeGrid');
        if (!row || !grid || animeCount) return;
        animeCount = -1;
        try {
            var api = window.__TAURI__ || {}, fs = api.fs;
            if (!fs || !api.path || !fs.readTextFile) throw new Error('unavailable');
            var dir = String(await api.path.homeDir()).replace(/[\\/]+$/, '') + '/Opiumware/backgrounds/anime';
            var list = JSON.parse(await fs.readTextFile(dir + '/index.json'));
            if (!Array.isArray(list)) list = [];
            list = list.filter(function (x) { return x && typeof x.t === 'string' && typeof x.f === 'string' && typeof x.i === 'string'; });
            if (!list.length) throw new Error('empty');
            list.forEach(function (item) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'bd-card';
                b.title = item.t + (item.u ? '\n' + item.u : '');
                b.dataset.path = dir + '/' + item.f;
                var m = document.createElement('img');
                m.alt = '';
                var s = document.createElement('span');
                s.textContent = item.t;
                b.append(m, s);
                b.addEventListener('click', function () {
                    if (b.dataset.path !== backdrop.video || backdrop.mode !== 'video' || !backdrop.active) setBackdropVideo(b.dataset.path);
                });
                grid.appendChild(b);
                // Thumbnails are read as bytes and shown from blob: URLs (same approach as local videos).
                (async function (img, file) {
                    try {
                        var bytes = await fs.readBinaryFile(file);
                        if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
                        img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
                    } catch (_e) { /* keep the card without a preview image */ }
                })(m, dir + '/' + item.i);
            });
            animeCount = list.length;
            row.hidden = backdrop.mode !== 'video';
            setText('backdropAnimeDesc', list.length + ' anime wallpapers from moewalls.com. Click one to play it. Your own file or link above still works.');
            markAnimeCard();
        } catch (_err) {
            animeCount = 0;
            row.hidden = true;
        }
    }

    function markAnimeCard() {
        var cards = document.querySelectorAll('#backdropAnimeGrid .bd-card');
        for (var i = 0; i < cards.length; i++) cards[i].classList.toggle('on', cards[i].dataset.path === backdrop.video);
    }

    /* ---------- Live backdrops: animated canvas scenes + looping video ---------- */
    var BACKDROP_MODES = ['none', 'aurora', 'ocean', 'stars', 'matrix', 'embers', 'synth', 'video'];
    var VIDEO_READ_ERR = 'Could not read that video file. Copy it into your home folder and pick it again.';
    var backdrop = { mode: 'none', video: '', dim: 45, active: false, raf: 0, iter: 0, last: 0, w: 0, h: 0, dpr: 1, layer: null, canvas: null, ctx: null, videoEl: null, stars: null, drops: null, parts: null, errShown: false, blobUrl: '', blobPath: '', loading: '', readFailed: false };

    function makeBackdropLayer() {
        if (backdrop.layer) return;
        var layer = document.createElement('div');
        layer.id = 'owBackdrop';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = '<canvas></canvas><video muted loop playsinline preload="auto"></video>';
        document.body.insertBefore(layer, document.body.firstChild);
        backdrop.layer = layer;
        backdrop.canvas = layer.querySelector('canvas');
        backdrop.ctx = backdrop.canvas.getContext('2d');
        backdrop.videoEl = layer.querySelector('video');
        backdrop.videoEl.muted = true;
        backdrop.videoEl.loop = true;
        backdrop.videoEl.autoplay = true;
        backdrop.videoEl.playsInline = true;
        backdrop.videoEl.addEventListener('error', function () {
            if (backdrop.active && backdrop.mode === 'video' && backdrop.videoEl.error && !backdrop.errShown) {
                backdrop.errShown = true;
                failBackdropVideo();
                if (typeof showToast === 'function') showToast(backdrop.readFailed ? VIDEO_READ_ERR : 'Could not load the background video.', 'warning');
                setTimeout(function () { backdrop.errShown = false; }, 4000);
            }
        });
        window.addEventListener('resize', function () {
            if (backdrop.active && backdrop.mode !== 'video') {
                sizeBackdropCanvas();
                drawBackdrop(reduceMotionEnabled() ? 14 : performance.now() / 1000);
            }
        });
    }

    function initBackdrop() {
        makeBackdropLayer();
        try {
            var m = localStorage.getItem('setting_backdrop') || 'none';
            backdrop.mode = BACKDROP_MODES.indexOf(m) >= 0 ? m : 'none';
            backdrop.video = localStorage.getItem('setting_backdrop_video') || '';
            var d = parseInt(localStorage.getItem('setting_backdrop_dim'), 10);
            if (isFinite(d)) backdrop.dim = Math.max(0, Math.min(85, d));
        } catch (_err) { /* storage unavailable */ }
        var sel = document.getElementById('settingBackdrop');
        if (sel) {
            sel.value = backdrop.mode;
            if (typeof syncCustomSelect === 'function') { try { syncCustomSelect(sel); } catch (_err) { /* ignore */ } }
        }
        var input = document.getElementById('backdropVideoInput');
        if (input && backdrop.video) input.value = backdrop.video;
        var dim = document.getElementById('backdropDimInput');
        var dimVal = document.getElementById('backdropDimValue');
        if (dim) dim.value = String(backdrop.dim);
        if (dimVal) dimVal.textContent = backdrop.dim + '%';
        var pick = document.getElementById('backdropVideoPick');
        if (pick) pick.addEventListener('click', function () { void pickBackdropVideo(); });
        var applyBtn = document.getElementById('backdropVideoApply');
        if (applyBtn) applyBtn.addEventListener('click', applyBackdropVideoInput);
        if (input) input.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') { event.preventDefault(); applyBackdropVideoInput(); }
        });
        if (dim) dim.addEventListener('input', function () {
            var v = parseInt(dim.value, 10);
            if (!isFinite(v)) v = 0;
            backdrop.dim = Math.max(0, Math.min(85, v));
            if (dimVal) dimVal.textContent = backdrop.dim + '%';
            if (backdrop.layer) backdrop.layer.style.setProperty('--bd-dim', String(backdrop.dim / 100));
            try { localStorage.setItem('setting_backdrop_dim', String(backdrop.dim)); } catch (_err) { /* ignore */ }
        });
        applyBackdrop();
    }

    function applyBackdrop() {
        makeBackdropLayer();
        var sel = document.getElementById('settingBackdrop');
        var mode = sel ? sel.value : backdrop.mode;
        if (BACKDROP_MODES.indexOf(mode) < 0) mode = 'none';
        backdrop.mode = mode;
        try {
            localStorage.setItem('setting_backdrop', mode);
            localStorage.setItem('setting_backdrop_video', backdrop.video);
            localStorage.setItem('setting_backdrop_dim', String(backdrop.dim));
        } catch (_err) { /* ignore */ }
        var videoRow = document.getElementById('backdropVideoRow');
        var animeRow = document.getElementById('backdropAnimeRow');
        var dimRow = document.getElementById('backdropDimRow');
        var active = mode !== 'none' && !(mode === 'video' && !backdrop.video);
        if (videoRow) videoRow.hidden = mode !== 'video';
        if (animeRow) animeRow.hidden = mode !== 'video' || animeCount <= 0;
        if (mode === 'video') void initAnimeGallery();
        if (dimRow) dimRow.hidden = !active;
        backdrop.active = active;
        document.body.classList.toggle('backdrop-active', active);
        backdrop.layer.style.setProperty('--bd-dim', String(backdrop.dim / 100));
        stopBackdropLoop();
        if (backdrop.videoEl) backdrop.videoEl.pause();
        backdrop.stars = backdrop.drops = backdrop.parts = null;
        if (!active) {
            backdrop.layer.removeAttribute('data-mode');
        } else if (mode === 'video') {
            backdrop.layer.setAttribute('data-mode', 'video');
            var src = videoSrcFor(backdrop.video);
            if (src) startBackdropVideo(src);
            else void loadBackdropFile(backdrop.video);
        } else {
            backdrop.layer.setAttribute('data-mode', 'canvas');
            startBackdropLoop();
        }
        var cur = sel && THEMES[sel.value] ? sel.value : storedTheme();
        markAnimeCard();
        applyEditorTheme(cur);
    }

    function videoSrcFor(src) {
        if (!src) return '';
        if (backdrop.blobUrl && backdrop.blobPath === src) return backdrop.blobUrl;
        if (/^(https?:|data:|blob:|asset:|tauri:)/i.test(src)) return src;
        return '';
    }

    function startBackdropVideo(src) {
        var v = backdrop.videoEl;
        if (!v) return;
        if (v.dataset.src !== src) {
            v.dataset.src = src;
            v.src = src;
        }
        var p = v.play();
        if (p && p.catch) p.catch(function () { /* autoplay blocked or bad source */ });
    }

    // A missing or broken video must not leave the interface transparent: fall back to the normal opaque look.
    function failBackdropVideo() {
        backdrop.active = false;
        document.body.classList.remove('backdrop-active');
        if (backdrop.layer) backdrop.layer.removeAttribute('data-mode');
        if (backdrop.videoEl) backdrop.videoEl.pause();
        var sel = document.getElementById('settingBackdrop');
        applyEditorTheme(sel && THEMES[sel.value] ? sel.value : storedTheme());
    }

    // WKWebView's media player cannot open asset:// URLs, so local files are read as bytes and played from a blob: URL.
    async function loadBackdropFile(path) {
        if (!path || backdrop.video !== path || backdrop.mode !== 'video' || backdrop.loading === path) return;
        backdrop.loading = path;
        var url = '';
        try {
            var fs = window.__TAURI__ && window.__TAURI__.fs;
            if (fs && typeof fs.readBinaryFile === 'function') {
                var bytes = await fs.readBinaryFile(path);
                if (bytes && !(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
                if (bytes && bytes.length) {
                    var ext = (String(path).split('.').pop() || '').toLowerCase();
                    var type = ext === 'webm' ? 'video/webm' : ext === 'mov' || ext === 'qt' ? 'video/quicktime' : ext === 'm4v' ? 'video/x-m4v' : ext === 'ogv' || ext === 'ogg' ? 'video/ogg' : 'video/mp4';
                    url = URL.createObjectURL(new Blob([bytes], { type: type }));
                }
            }
        } catch (_err) { url = ''; }
        if (backdrop.loading === path) backdrop.loading = '';
        if (backdrop.video !== path || backdrop.mode !== 'video') {
            if (url) URL.revokeObjectURL(url);
            return;
        }
        if (url) {
            var old = backdrop.blobUrl;
            backdrop.blobUrl = url;
            backdrop.blobPath = path;
            backdrop.readFailed = false;
            startBackdropVideo(url);
            // Revoke the previous blob only after the video element has moved to the new source.
            if (old && old !== url) URL.revokeObjectURL(old);
            return;
        }
        backdrop.readFailed = true;
        try {
            var t = window.__TAURI__ && window.__TAURI__.tauri;
            if (t && typeof t.convertFileSrc === 'function') url = t.convertFileSrc(path);
        } catch (_err2) { /* ignore */ }
        if (!url) {
            failBackdropVideo();
            if (typeof showToast === 'function') showToast(VIDEO_READ_ERR, 'warning');
            return;
        }
        startBackdropVideo(url);
    }

    function setBackdropVideo(src) {
        backdrop.video = String(src || '').trim();
        var input = document.getElementById('backdropVideoInput');
        if (input) input.value = backdrop.video;
        var sel = document.getElementById('settingBackdrop');
        if (sel && sel.value !== 'video') {
            sel.value = 'video';
            if (typeof syncCustomSelect === 'function') { try { syncCustomSelect(sel); } catch (_err) { /* ignore */ } }
        }
        if (backdrop.videoEl) backdrop.videoEl.dataset.src = '';
        applyBackdrop();
        if (backdrop.video && typeof showToast === 'function') showToast(backdrop.active ? 'Video background on.' : 'Video source saved.', 'success');
    }

    async function pickBackdropVideo() {
        try {
            var dialog = window.__TAURI__ && window.__TAURI__.dialog;
            if (!dialog || typeof dialog.open !== 'function') {
                if (typeof showToast === 'function') showToast('File picker is not available here. Paste a link instead.', 'info');
                return;
            }
            var selected = await dialog.open({
                multiple: false,
                title: 'Select Background Video',
                filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'mov', 'm4v'] }]
            });
            var path = Array.isArray(selected) ? selected[0] : selected;
            if (path) setBackdropVideo(path);
        } catch (err) {
            if (typeof showToast === 'function') showToast('Could not open video: ' + err, 'error');
        }
    }

    function applyBackdropVideoInput() {
        var input = document.getElementById('backdropVideoInput');
        var val = input ? input.value.trim() : '';
        if (!val) {
            if (!backdrop.video) {
                if (typeof showToast === 'function') showToast('Paste a video link or choose a file first.', 'info');
                return;
            }
            backdrop.video = '';
            applyBackdrop();
            if (typeof showToast === 'function') showToast('Video source cleared.', 'info');
            return;
        }
        setBackdropVideo(val);
    }

    function cycleBackdrop() {
        var list = BACKDROP_MODES.filter(function (m) { return m !== 'video' || backdrop.video; });
        var next = list[(list.indexOf(backdrop.mode) + 1) % list.length];
        var sel = document.getElementById('settingBackdrop');
        if (sel) {
            sel.value = next;
            if (typeof syncCustomSelect === 'function') { try { syncCustomSelect(sel); } catch (_err) { /* ignore */ } }
        }
        applyBackdrop();
        if (typeof showToast === 'function') {
            var opt = sel && sel.querySelector('option[value="' + next + '"]');
            showToast('Background: ' + (next === 'none' ? 'None' : (opt ? opt.textContent : next)), 'info');
        }
    }

    function stopBackdropLoop() {
        backdrop.iter += 1;
        if (backdrop.raf) { cancelAnimationFrame(backdrop.raf); backdrop.raf = 0; }
    }

    function sizeBackdropCanvas() {
        var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        backdrop.dpr = dpr;
        backdrop.w = Math.max(1, Math.round(window.innerWidth * dpr));
        backdrop.h = Math.max(1, Math.round(window.innerHeight * dpr));
        backdrop.canvas.width = backdrop.w;
        backdrop.canvas.height = backdrop.h;
    }

    function startBackdropLoop() {
        stopBackdropLoop();
        sizeBackdropCanvas();
        if (backdrop.mode === 'matrix') {
            backdrop.ctx.fillStyle = '#020604';
            backdrop.ctx.fillRect(0, 0, backdrop.w, backdrop.h);
        }
        if (reduceMotionEnabled()) { drawBackdrop(14); return; }
        var id = backdrop.iter;
        backdrop.last = 0;
        var step = function (now) {
            if (id !== backdrop.iter || !backdrop.active) return;
            backdrop.raf = requestAnimationFrame(step);
            if (document.hidden || now - backdrop.last < 33) return;
            backdrop.last = now;
            drawBackdrop(now / 1000);
        };
        backdrop.raf = requestAnimationFrame(step);
    }

    function drawBackdrop(t) {
        if (!backdrop.ctx || !backdrop.w || backdrop.mode === 'none' || backdrop.mode === 'video') return;
        backdrop.ctx.setTransform(1, 0, 0, 1, 0, 0);
        backdrop.ctx.globalCompositeOperation = 'source-over';
        backdrop.ctx.globalAlpha = 1;
        if (backdrop.mode === 'aurora') drawAurora(t);
        else if (backdrop.mode === 'ocean') drawOcean(t);
        else if (backdrop.mode === 'stars') drawStars(t);
        else if (backdrop.mode === 'matrix') drawMatrix(t);
        else if (backdrop.mode === 'embers') drawEmbers(t);
        else if (backdrop.mode === 'synth') drawSynth(t);
    }

    function rgba(hex, alpha) {
        var n = parseInt(hex.slice(1), 16);
        return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + alpha + ')';
    }

    function drawAurora(t) {
        var c = backdrop.ctx, w = backdrop.w, h = backdrop.h;
        var g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#050816'); g.addColorStop(0.6, '#071226'); g.addColorStop(1, '#03060f');
        c.fillStyle = g; c.fillRect(0, 0, w, h);
        var blobs = [
            [0.22, 0.35, '#22d3ee', 0.5, 0.7],
            [0.64, 0.3, '#a855f7', 0.42, 0.9],
            [0.46, 0.78, '#34d399', 0.36, 0.6],
            [0.86, 0.62, '#3b82f6', 0.4, 0.8]
        ];
        c.globalCompositeOperation = 'lighter';
        for (var i = 0; i < blobs.length; i++) {
            var b = blobs[i];
            var x = (b[0] + Math.sin(t * 0.2 * b[4] + i * 1.7) * 0.16) * w;
            var y = (b[1] + Math.cos(t * 0.16 * b[4] + i * 2.3) * 0.14) * h;
            var r = Math.max(w, h) * (0.36 + 0.05 * Math.sin(t * 0.28 + i));
            var rg = c.createRadialGradient(x, y, 0, x, y, r);
            rg.addColorStop(0, rgba(b[2], b[3]));
            rg.addColorStop(1, rgba(b[2], 0));
            c.fillStyle = rg;
            c.fillRect(x - r, y - r, r * 2, r * 2);
        }
        c.globalCompositeOperation = 'source-over';
    }

    function drawOcean(t) {
        var c = backdrop.ctx, w = backdrop.w, h = backdrop.h;
        var sky = c.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#031426'); sky.addColorStop(0.55, '#062a45'); sky.addColorStop(1, '#031019');
        c.fillStyle = sky; c.fillRect(0, 0, w, h);
        var mx = w * 0.72, my = h * 0.26, mr = Math.max(w, h) * 0.3;
        var mg = c.createRadialGradient(mx, my, 0, mx, my, mr);
        mg.addColorStop(0, 'rgba(160,220,255,0.5)'); mg.addColorStop(1, 'rgba(160,220,255,0)');
        c.fillStyle = mg; c.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
        var colors = ['rgba(10,80,120,0.55)', 'rgba(8,110,150,0.5)', 'rgba(20,150,180,0.42)', 'rgba(80,210,225,0.35)'];
        var step = Math.max(8, w / 90);
        for (var i = 0; i < 4; i++) {
            var base = h * (0.55 + i * 0.11);
            var amp = h * (0.045 - i * 0.007);
            var speed = 0.5 + i * 0.25;
            c.beginPath();
            c.moveTo(0, h);
            for (var x = 0; x <= w + step; x += step) {
                var y = base + Math.sin(x / w * (5 + i * 2.2) + t * speed + i * 1.3) * amp + Math.sin(x / w * (11 + i) - t * speed * 0.6) * amp * 0.4;
                c.lineTo(x, y);
            }
            c.lineTo(w, h); c.closePath(); c.fillStyle = colors[i]; c.fill();
        }
    }

    function drawStars(t) {
        var c = backdrop.ctx, w = backdrop.w, h = backdrop.h;
        c.fillStyle = '#04050d'; c.fillRect(0, 0, w, h);
        var ng = c.createRadialGradient(w * 0.7, h * 0.3, 0, w * 0.7, h * 0.3, Math.max(w, h) * 0.55);
        ng.addColorStop(0, 'rgba(90,70,200,0.32)'); ng.addColorStop(0.5, 'rgba(30,90,180,0.12)'); ng.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = ng; c.fillRect(0, 0, w, h);
        if (!backdrop.stars) {
            backdrop.stars = [];
            var palette = ['#ffffff', '#cfe4ff', '#ffe8c8', '#d8c8ff'];
            for (var i = 0; i < 220; i++) backdrop.stars.push({ a: Math.random() * 6.2832, o: Math.random(), s: 0.05 + Math.random() * 0.1, c: palette[i % 4] });
        }
        var cx = w / 2, cy = h / 2, reach = Math.max(w, h) * 0.78, k = backdrop.dpr * 1.5;
        for (var j = 0; j < backdrop.stars.length; j++) {
            var s = backdrop.stars[j];
            var z = (s.o + t * s.s) % 1;
            var dist = z * z * reach;
            var size = (0.4 + z * z * 1.6) * k;
            c.globalAlpha = Math.min(1, z * 1.7);
            c.fillStyle = s.c;
            c.beginPath();
            c.arc(cx + Math.cos(s.a) * dist, cy + Math.sin(s.a) * dist * 0.68, size, 0, 6.2832);
            c.fill();
        }
        c.globalAlpha = 1;
    }

    function drawMatrix(t) {
        var c = backdrop.ctx, w = backdrop.w, h = backdrop.h, dpr = backdrop.dpr;
        c.fillStyle = 'rgba(2, 6, 4, 0.13)';
        c.fillRect(0, 0, w, h);
        var fs = Math.round(15 * dpr);
        c.font = fs + 'px "SF Mono", Menlo, monospace';
        var cols = Math.max(1, Math.floor(w / fs));
        if (!backdrop.drops || backdrop.drops.length !== cols) {
            backdrop.drops = [];
            for (var i = 0; i < cols; i++) backdrop.drops.push(-Math.random() * 28);
        }
        var chars = '01アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ';
        for (var col = 0; col < cols; col++) {
            var row = backdrop.drops[col];
            var y = Math.floor(row) * fs;
            if (y > -fs && y < h + fs) {
                c.fillStyle = row > h / fs * 0.86 ? '#b6ffd0' : (col % 3 ? '#3dff9a' : '#7dffb0');
                c.fillText(chars.charAt((Math.random() * chars.length) | 0), col * fs, y);
            }
            backdrop.drops[col] = row + 0.55;
            if (y > h + Math.random() * 180) backdrop.drops[col] = -Math.random() * 24;
        }
    }

    function drawEmbers(t) {
        var c = backdrop.ctx, w = backdrop.w, h = backdrop.h, dpr = backdrop.dpr;
        var g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#12060a'); g.addColorStop(0.55, '#1f0b08'); g.addColorStop(1, '#3a1508');
        c.fillStyle = g; c.fillRect(0, 0, w, h);
        var gg = c.createRadialGradient(w / 2, h * 1.05, 0, w / 2, h * 1.05, Math.max(w, h) * 0.7);
        gg.addColorStop(0, 'rgba(255,120,30,0.38)'); gg.addColorStop(1, 'rgba(255,120,30,0)');
        c.fillStyle = gg; c.fillRect(0, 0, w, h);
        if (!backdrop.parts) {
            backdrop.parts = [];
            for (var i = 0; i < 85; i++) backdrop.parts.push({ x: Math.random(), y: Math.random(), s: 0.3 + Math.random() * 0.9, r: 0.6 + Math.random() * 1.6, p: Math.random() * 6.283 });
        }
        for (var j = 0; j < backdrop.parts.length; j++) {
            var p = backdrop.parts[j];
            var y = ((p.y - t * 0.035 * p.s) % 1 + 1) % 1;
            var px = (p.x + Math.sin(t * 0.6 * p.s + p.p) * 0.025) * w;
            var py = y * h;
            var flick = 0.55 + 0.45 * Math.sin(t * (2.2 + p.s * 2) + p.p);
            var rr = p.r * dpr * 2.4;
            var col = j % 3 === 0 ? '255,200,90' : '255,120,40';
            var rg = c.createRadialGradient(px, py, 0, px, py, rr);
            rg.addColorStop(0, 'rgba(' + col + ',' + (0.85 * flick).toFixed(3) + ')');
            rg.addColorStop(0.4, 'rgba(' + col + ',' + (0.3 * flick).toFixed(3) + ')');
            rg.addColorStop(1, 'rgba(' + col + ',0)');
            c.fillStyle = rg; c.fillRect(px - rr, py - rr, rr * 2, rr * 2);
        }
    }

    function drawSynth(t) {
        var c = backdrop.ctx, w = backdrop.w, h = backdrop.h, dpr = backdrop.dpr;
        var sky = c.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#0c0320'); sky.addColorStop(0.5, '#2a0a4a'); sky.addColorStop(0.55, '#12062a'); sky.addColorStop(1, '#05020e');
        c.fillStyle = sky; c.fillRect(0, 0, w, h);
        var hy = h * 0.56;
        var sx = w * 0.5, sy = hy - Math.min(w, h) * 0.07, sr = Math.min(w, h) * 0.25;
        var sg = c.createLinearGradient(0, sy - sr, 0, sy + sr);
        sg.addColorStop(0, '#ffe66d'); sg.addColorStop(0.5, '#ff7a59'); sg.addColorStop(1, '#c026d3');
        c.save();
        c.beginPath(); c.arc(sx, sy, sr, 0, 6.2832); c.clip();
        c.fillStyle = sg; c.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
        c.fillStyle = 'rgba(10,4,26,0.92)';
        for (var i = 0; i < 6; i++) c.fillRect(sx - sr, sy + sr * (0.05 + i * 0.16), sr * 2, sr * (0.03 + i * 0.022));
        c.restore();
        var fl = c.createLinearGradient(0, hy, 0, h);
        fl.addColorStop(0, '#1a0736'); fl.addColorStop(1, '#05020e');
        c.fillStyle = fl; c.fillRect(0, hy, w, h - hy);
        var vx = w * 0.5;
        c.strokeStyle = 'rgba(56,230,255,0.5)';
        c.lineWidth = Math.max(1, dpr * 0.8);
        for (var k = -14; k <= 14; k++) {
            c.beginPath(); c.moveTo(vx + k * w * 0.012, hy); c.lineTo(vx + k * w * 0.115, h); c.stroke();
        }
        var frac = (t * 0.5) % 1;
        c.strokeStyle = 'rgba(230,80,255,0.6)';
        for (var m = 0; m < 14; m++) {
            var f = (m + frac) / 14;
            var y = hy + (h - hy) * f * f;
            c.globalAlpha = Math.min(1, 0.15 + f * 2.4);
            c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
        }
        c.globalAlpha = 1;
        var hg = c.createLinearGradient(0, hy - 46 * dpr, 0, hy + 20 * dpr);
        hg.addColorStop(0, 'rgba(255,90,200,0)'); hg.addColorStop(0.6, 'rgba(255,90,200,0.32)'); hg.addColorStop(1, 'rgba(56,230,255,0.22)');
        c.fillStyle = hg; c.fillRect(0, hy - 46 * dpr, w, 66 * dpr);
    }

    /* ---------- Execute button feedback (official Sent / Failed state) ---------- */
    function trackToasts() {
        if (typeof window.showToast !== 'function' || window.showToast.__owTracked) return;
        var original = window.showToast;
        var tracked = function (message, type) {
            window.__owLastToast = { message: String(message || ''), type: type || 'info', at: Date.now() };
            return original.apply(this, arguments);
        };
        tracked.__owTracked = true;
        window.showToast = tracked;
    }

    function bindExecuteFeedback() {
        trackToasts();
        if (typeof window.executeActiveTabFromHeader !== 'function' || window.executeActiveTabFromHeader.__owEnhanced) return;
        var original = window.executeActiveTabFromHeader;
        var enhanced = async function () {
            var btn = document.getElementById('executeTabButton');
            if (window.__owExecBusy) return original.apply(this, arguments);
            window.__owExecBusy = true;
            var started = Date.now();
            window.__owLastToast = null;
            if (btn) {
                btn.classList.remove('is-ok', 'is-fail');
                clearTimeout(btn.__owFlashTimer);
                btn.classList.add('is-running');
            }
            try {
                return await original.apply(this, arguments);
            } finally {
                window.__owExecBusy = false;
                if (btn) btn.classList.remove('is-running');
                var toast = window.__owLastToast;
                var state = '';
                if (toast && toast.at >= started - 20) {
                    if (toast.type === 'success') state = 'is-ok';
                    else if (toast.type === 'error' || toast.type === 'warning') state = 'is-fail';
                }
                if (btn && state) {
                    btn.classList.add(state);
                    clearTimeout(btn.__owFlashTimer);
                    btn.__owFlashTimer = setTimeout(function () { btn.classList.remove('is-ok', 'is-fail'); }, state === 'is-ok' ? 1600 : 2800);
                }
            }
        };
        enhanced.__owEnhanced = true;
        window.executeActiveTabFromHeader = enhanced;
    }

    /* ---------- Console tools: copy output and jump to the latest line (Wave terminal actions) ---------- */
    function activeTerminalOutput() {
        var panel = document.getElementById('bottomPanel');
        if (panel && !panel.classList.contains('collapsed')) {
            var active = panel.querySelector('.tab-content.active .terminal-output');
            if (active) return active;
        }
        var consoleView = document.getElementById('console-view');
        if (consoleView && consoleView.classList.contains('active')) return document.getElementById('editor-console-output');
        return null;
    }

    function copyPanelOutput() {
        var output = activeTerminalOutput();
        var text = output ? String(output.innerText || output.textContent || '').trim() : '';
        if (!text) {
            if (typeof showToast === 'function') showToast('Nothing to copy.', 'info');
            return;
        }
        void copyText(text, 'Output');
    }

    function jumpPanelOutput() {
        var output = activeTerminalOutput();
        if (output) output.scrollTop = output.scrollHeight;
    }

    function bindPanelTools() {
        [['panelCopyButton', copyPanelOutput], ['panelJumpButton', jumpPanelOutput]].forEach(function (pair) {
            var el = document.getElementById(pair[0]);
            if (!el) return;
            el.addEventListener('click', pair[1]);
            el.addEventListener('keydown', function (event) {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    pair[1]();
                }
            });
        });
    }

    /* ---------- Extra command palette entries (official palette style) ---------- */
    function addPaletteCommands() {
        try {
            if (typeof commands === 'undefined' || !Array.isArray(commands)) return;
            if (commands.some(function (cmd) { return cmd && cmd.__owExtra; })) return;
            commands.push(
                { name: 'Open MCP Settings', hint: 'Tools', action: function () { openMcpSettings(); }, __owExtra: true },
                { name: 'Open Scripts Folder', hint: 'File', action: function () { void openScriptsFolder(); }, __owExtra: true },
                { name: 'Next Accent Color', hint: 'Appearance', action: cycleAccent, __owExtra: true },
                { name: 'Next Theme', hint: 'Appearance', action: cycleTheme, __owExtra: true },
                { name: 'Next Live Background', hint: 'Appearance', action: cycleBackdrop, __owExtra: true },
                { name: 'Toggle Reduce Motion', hint: 'Appearance', action: toggleReduceMotion, __owExtra: true }
            );
        } catch (_err) { /* engine commands are optional */ }
    }

    /* ---------- Roblox version card (talks to the Mko ware helper on 127.0.0.1:38474) ---------- */
    var ROBLOX_HELPER_URL = 'http://127.0.0.1:38474';
    var robloxInFlight = false;
    var robloxConfirm = false;
    var robloxConfirmTimer = null;

    async function robloxFetch(path, method) {
        method = method || 'GET';
        var url = ROBLOX_HELPER_URL + path;
        var options = { method: method };
        if (method === 'POST') options.headers = { 'X-Mko-Ware': '1' };
        try {
            if (typeof tauriHttp !== 'undefined' && tauriHttp && typeof tauriHttp.fetch === 'function') {
                var response = await tauriHttp.fetch(url, options);
                if (!response.ok) throw new Error('Mko ware helper returned HTTP ' + response.status);
                return response.data;
            }
        } catch (_tauriError) { /* the plain fetch below is tried next */ }
        var res = await fetch(url, { method: method, headers: options.headers || undefined, cache: 'no-store' });
        if (!res.ok) throw new Error('Mko ware helper returned HTTP ' + res.status);
        return await res.json();
    }

    function applyRobloxUi(status) {
        if (robloxConfirm && !(status && status.updating)) return;
        var installed = status && status.installed ? String(status.installed) : '';
        var latest = status && status.latest ? String(status.latest) : '';
        setText('robloxInstalledVersion', installed || 'Not installed');
        setText('robloxLatestVersion', latest || 'Unknown');
        var label = 'Checking';
        var text = 'Checking Roblox versions...';
        var cls = 'off';
        if (!status || !latest) {
            label = 'Offline';
            text = 'Could not reach the Roblox version service. Check your internet connection and click Check.';
            cls = 'err';
        } else if (!installed) {
            label = 'Not installed';
            text = 'Roblox was not found in /Applications. Click "Update Roblox" to install the newest Roblox.';
            cls = 'err';
        } else if (status.upToDate) {
            label = 'Up to date';
            text = 'Roblox ' + installed + ' is the newest version.';
            cls = 'on';
        } else {
            label = 'Update available';
            text = 'Roblox ' + latest + ' is the newest version. Installed: ' + installed + '. "Update Roblox" quits Roblox and installs the official newest Roblox. Opiumware may need an update afterwards (opiumwa.re).';
        }
        if (status && status.updating) {
            label = 'Updating';
            text = 'Installing the newest official Roblox. Roblox quits and reopens during the update.';
            cls = 'off';
        } else if (status && status.lastResult) {
            if (status.lastResult.ok) {
                if (!installed || !latest || status.upToDate) { label = 'Up to date'; cls = 'on'; }
                text = status.lastResult.message || text;
            } else {
                label = 'Update failed';
                text = status.lastResult.message || 'The Roblox update did not finish.';
                cls = 'err';
            }
        }
        var pill = document.getElementById('robloxStatusPill');
        if (pill) {
            pill.classList.remove('on', 'off', 'err');
            pill.classList.add(cls);
        }
        setText('robloxStatusLabel', label);
        setText('robloxStatusText', text);
        var btn = document.getElementById('robloxUpdateButton');
        if (btn) btn.disabled = !!(status && status.updating);
    }

    function applyRobloxUnreachable() {
        var pill = document.getElementById('robloxStatusPill');
        if (pill) {
            pill.classList.remove('on', 'off');
            pill.classList.add('err');
        }
        setText('robloxStatusLabel', 'Helper offline');
        setText('robloxStatusText', 'The Mko ware helper is not running. Run the Mko ware installer again to start it.');
        setText('robloxInstalledVersion', '—');
        setText('robloxLatestVersion', '—');
    }

    async function refreshRoblox(fresh) {
        if (robloxInFlight) return;
        robloxInFlight = true;
        try {
            applyRobloxUi(await robloxFetch(fresh ? '/status?fresh=1' : '/status'));
        } catch (_err) {
            applyRobloxUnreachable();
        } finally {
            robloxInFlight = false;
        }
    }

    function checkRoblox() {
        void refreshRoblox(true);
    }

    function resetRobloxConfirm() {
        robloxConfirm = false;
        if (robloxConfirmTimer) { clearTimeout(robloxConfirmTimer); robloxConfirmTimer = null; }
        var btn = document.getElementById('robloxUpdateButton');
        if (btn) btn.textContent = 'Update Roblox';
    }

    async function updateRoblox() {
        var btn = document.getElementById('robloxUpdateButton');
        if (btn && btn.disabled) return;
        if (!robloxConfirm) {
            // First click only asks: updating installs official Roblox and can stop the executor until Opiumware updates.
            robloxConfirm = true;
            if (btn) btn.textContent = 'Confirm update';
            var pill = document.getElementById('robloxStatusPill');
            if (pill) {
                pill.classList.remove('on', 'off', 'err');
                pill.classList.add('off');
            }
            setText('robloxStatusLabel', 'Confirm update');
            setText('robloxStatusText', 'Click "Confirm update" again to start. Roblox quits and the newest official Roblox is installed. Opiumware and Mko ware only work with the Roblox build they were installed with: scripts may stop working after a Roblox update until Opiumware updates (opiumwa.re).');
            robloxConfirmTimer = setTimeout(function () { resetRobloxConfirm(); void refreshRoblox(false); }, 9000);
            return;
        }
        resetRobloxConfirm();
        try {
            var res = await robloxFetch('/update-roblox', 'POST');
            if (res && res.started === false) {
                if (typeof showToast === 'function') showToast(res.message || 'A Roblox update is already running.', 'info');
            } else if (typeof showToast === 'function') {
                showToast('Roblox update started. Roblox quits and the newest official Roblox will be installed.', 'info');
            }
        } catch (_err) {
            if (typeof showToast === 'function') showToast('Could not start the Roblox update. Is the Mko ware helper running?', 'error');
        }
        setTimeout(function () { void refreshRoblox(false); }, 900);
    }

    /* ---------- Native window title (Dock, Mission Control, Window menu) ---------- */
    var lastNativeTitle = '';
    function syncNativeWindowTitle() {
        try {
            var w = window.__TAURI__ && window.__TAURI__.window;
            var appWin = w && w.appWindow;
            if (!appWin || typeof appWin.setTitle !== 'function') return;
            var el = document.getElementById('window-title');
            var title = el && el.textContent ? String(el.textContent).trim() : 'Mko ware';
            if (!title || title === lastNativeTitle) return;
            lastNativeTitle = title;
            var pending = appWin.setTitle(title);
            if (pending && typeof pending.catch === 'function') pending.catch(function () {});
        } catch (_err) { /* optional: the title bar in the window already says Mko ware */ }
    }
    function watchNativeWindowTitle() {
        syncNativeWindowTitle();
        var el = document.getElementById('window-title');
        if (el && typeof MutationObserver === 'function') {
            new MutationObserver(syncNativeWindowTitle).observe(el, { childList: true, characterData: true, subtree: true });
        }
        setTimeout(syncNativeWindowTitle, 700);
    }

    /* ---------- Startup ---------- */
    function init() {
        migrateThemeToAppleDark();
        watchNativeWindowTitle();
        initBackdrop();
        initTheme();
        watchEditorBoot();
        bindAccentPicker();
        bindReduceMotion();
        bindExecuteFeedback();
        bindPanelTools();
        addPaletteCommands();
        void refreshMcpSetting();
        setInterval(function () { void refreshMcpSetting(); }, 3000);
        void refreshRoblox(false);
        setInterval(function () { void refreshRoblox(false); }, 20000);
        window.addEventListener('focus', function () { void refreshMcpSetting(); void refreshRoblox(false); });
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) { void refreshMcpSetting(); void refreshRoblox(false); void syncWorkspaceTree(); }
        });
        startTreeSync();
        setTimeout(function () { void ensureDefaultWorkspace(); }, 900);
        // A short, soft entrance for the shell on every launch.
        var card = document.querySelector('.welcome-card');
        if (card) card.style.animationDelay = '40ms';
    }

    // Public functions used by inline handlers in the new UI markup.
    window.openMcpSettings = openMcpSettings;
    window.toggleMcpSetting = toggleMcpSetting;
    window.copyMcpEndpoint = copyMcpEndpoint;
    window.copyMcpStdioCommand = copyMcpStdioCommand;
    window.jumpSettingsSection = jumpSettingsSection;
    window.checkRoblox = checkRoblox;
    window.updateRoblox = updateRoblox;
    window.openScriptsFolder = openScriptsFolder;
    window.applyTheme = applyTheme;
    window.applyBackdrop = applyBackdrop;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
