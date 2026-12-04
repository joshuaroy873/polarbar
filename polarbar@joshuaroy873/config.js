// Config file handling: defaults, validation, file watching, monitor rules.
// No GNOME Shell internals here (only GLib/Gio).

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Log from './log.js';

export const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'polarbar']);
export const CONFIG_PATH = GLib.build_filenamev([CONFIG_DIR, 'config.json']);

// ---- value types --------------------------------------------------------

const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+|-st-accent-color)$/i;
const FONT_RE = /^[^"';{}\\\n]+$/;

const color = (def, nullable = false) => ({
    leaf: true, def, nullable,
    check: v => typeof v === 'string' && COLOR_RE.test(v.trim()),
    hint: 'a CSS color like "#2e3440" or "rgba(255,255,255,0.3)"',
});
const num = (def, min, max) => ({
    leaf: true, def,
    check: v => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
    hint: `a number from ${min} to ${max}`,
});
const bool = def => ({
    leaf: true, def,
    check: v => typeof v === 'boolean',
    hint: 'true or false',
});
const oneOf = (def, values) => ({
    leaf: true, def,
    check: v => values.includes(v),
    hint: `one of ${values.map(v => `"${v}"`).join(', ')}`,
});
const font = def => ({
    leaf: true, def,
    check: v => typeof v === 'string' && v.trim() !== '' && FONT_RE.test(v),
    hint: 'a font family name',
});
const stringList = def => ({
    leaf: true, def,
    check: v => Array.isArray(v) && v.every(s => typeof s === 'string'),
    hint: 'a list of strings',
});

// ---- the schema: every key, with its default ------------------------------

const SPEC = {
    colors: {
        background: color('#2e3440'),
        text: color(null, true),            // null = leave to the shell theme
        highlightHover: color(null, true),  // null = leave to the shell theme
        highlightActive: color(null, true), // null = leave to the shell theme
        divider: color('rgba(255,255,255,0.25)'),
        badgeBackground: color('#bf616a'), // Nord red
        badgeText: color('#ffffff'),
        countBackground: color('#5e81ac'), // Nord blue
        countText: color('#ffffff'),
        indicatorRunning: color('rgb(204,204,204)'),
        indicatorFocused: color('rgb(53,132,228)'),
    },
    font: {
        family: font('JetBrainsMono Nerd Font'),
        size: num(11, 6, 30),
    },
    bar: {
        edgePadding: num(6, 0, 100),
        squareButtons: bool(true),
        gnomeSlider: bool(true),
    },
    workspaces: {
        margin: num(4, 0, 40),
        paddingVertical: num(3, 0, 40),
        paddingHorizontal: num(8, 0, 40),
        radius: num(4, 0, 40),
        bold: bool(true),
        activeBackground: color('rgba(255,255,255,0.3)'),
        activeText: color('#ffffff'),
        inactiveBackground: color('transparent'),
        inactiveText: color('#ffffff'),
        emptyOpacity: num(0.5, 0, 1),
    },
    taskbar: {
        iconSize: num(18, 8, 96),
        iconStyle: oneOf('symbolic', ['symbolic', 'regular']),
        spacing: num(3, 0, 40),
        divider: bool(true),
        indicatorPosition: oneOf('top', ['top', 'bottom']),
        favourites: stringList([
            'md.obsidian.Obsidian.desktop',
            'org.gnome.Ptyxis.desktop',
            'com.microsoft.VSCode.desktop',
            'org.mozilla.firefox.desktop',
            'org.gnome.Nautilus.desktop',
        ]),
    },
    previews: {
        enabled: bool(true),
        thumbnailSize: num(160, 40, 800),
    },
    badges: {
        enabled: bool(true),
        radius: num(6, 0, 20),
        fontSize: num(6, 4, 20),
    },
};

export const ITEMS = [
    'workspaces', 'taskbar', 'clock', 'system',
    'arcmenu', 'clipboard', 'tiling', 'vitals', 'tray',
];
const AREAS = ['left', 'center', 'right'];

const FULL_LAYOUT = {
    left: ['arcmenu', 'workspaces', 'taskbar'],
    center: ['clock'],
    right: ['tray', 'vitals', 'clipboard', 'tiling', 'system'],
};
const DEFAULT_LAYOUT = {
    primary: FULL_LAYOUT,
    // every other monitor: the same, without Vitals
    secondary: {
        ...FULL_LAYOUT,
        right: FULL_LAYOUT.right.filter(i => i !== 'vitals'),
    },
};

// ---- validation -----------------------------------------------------------

function clone(v) {
    return JSON.parse(JSON.stringify(v));
}

function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function applySpec(spec, user, path, problems) {
    const out = {};
    if (user !== undefined && !isObject(user)) {
        problems.push(`"${path}" should be an object {...}; using defaults for it`);
        user = undefined;
    }
    for (const [key, s] of Object.entries(spec)) {
        const p = path ? `${path}.${key}` : key;
        const v = user?.[key];
        if (!s.leaf) {
            out[key] = applySpec(s, v, p, problems);
        } else if (v === undefined) {
            out[key] = clone(s.def);
        } else if ((v === null && s.nullable) || (v !== null && s.check(v))) {
            out[key] = clone(v);
        } else {
            problems.push(`"${p}" is ${JSON.stringify(v)} but must be ${s.hint}` +
                `${s.nullable ? ' or null' : ''}; using default ${JSON.stringify(s.def)}`);
            out[key] = clone(s.def);
        }
    }
    for (const key of Object.keys(user ?? {})) {
        if (!(key in spec) && !(path === '' && key === 'layout'))
            problems.push(`unknown key "${path ? `${path}.` : ''}${key}" (ignored)`);
    }
    return out;
}

function applyLayout(user, problems) {
    const out = clone(DEFAULT_LAYOUT);
    if (user === undefined)
        return out;
    if (!isObject(user)) {
        problems.push('"layout" should be an object {...}; using default layout');
        return out;
    }
    // The user's file decides which rules exist; primary/secondary always do.
    for (const key of Object.keys(out)) {
        if (!(key in user) && key !== 'primary' && key !== 'secondary')
            delete out[key];
    }
    for (const [rule, areas] of Object.entries(user)) {
        const p = `layout.${rule}`;
        if (!isObject(areas)) {
            problems.push(`"${p}" should be an object with left/center/right lists; ` +
                `${rule in out ? 'using default for it' : 'ignored'}`);
            continue;
        }
        const r = {};
        for (const area of AREAS) {
            const list = areas[area];
            if (list === undefined) {
                r[area] = [];
            } else if (!Array.isArray(list)) {
                problems.push(`"${p}.${area}" should be a list like ["clock"]; treated as empty`);
                r[area] = [];
            } else {
                r[area] = list.filter(item => {
                    if (ITEMS.includes(item))
                        return true;
                    problems.push(`"${p}.${area}" has unknown item ${JSON.stringify(item)} ` +
                        `(ignored); known items: ${ITEMS.join(', ')}`);
                    return false;
                });
            }
        }
        for (const key of Object.keys(areas)) {
            if (!AREAS.includes(key))
                problems.push(`unknown key "${p}.${key}" (ignored); use left, center, right`);
        }
        out[rule] = r;
    }
    return out;
}

/** Turn whatever the user wrote into a complete, valid config. */
export function validate(user, problems = []) {
    if (!isObject(user)) {
        problems.push('the file must contain one JSON object {...}; using all defaults');
        user = {};
    }
    const cfg = applySpec(SPEC, user, '', problems);
    cfg.layout = applyLayout(user.layout, problems);
    return cfg;
}

export function defaults() {
    return validate({});
}

// ---- monitor rules --------------------------------------------------------

/**
 * Pick the layout for one monitor. First match wins:
 *   1. the exact screen   "VENDOR:MODEL:SERIAL"
 *   2. the screen model   "VENDOR:MODEL"
 *   3. orientation        "portrait" / "landscape"
 *   4. connector          "DP-5"
 *   5. "primary" / "secondary"
 * Returns {rule, layout}.
 */
export function layoutForMonitor(cfg, mon) {
    const candidates = [
        mon.identity,
        mon.model,
        mon.orientation,
        mon.connector,
        mon.primary ? 'primary' : 'secondary',
    ];
    for (const rule of candidates) {
        if (rule && cfg.layout[rule])
            return {rule, layout: cfg.layout[rule]};
    }
    return {rule: 'secondary', layout: cfg.layout.secondary};
}

// ---- file handling --------------------------------------------------------

function writeText(path, text) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, text);
}

/** Save a config object (used on first run and by Pin/Unpin). */
export function save(cfg) {
    writeText(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`);
}

/** Read + validate the config file. Never throws; logs every problem. */
export function load() {
    if (!GLib.file_test(CONFIG_PATH, GLib.FileTest.EXISTS)) {
        const cfg = defaults();
        Log.safe('creating default config', () => {
            save(cfg);
            Log.info(`created ${CONFIG_PATH} with defaults`);
        });
        return cfg;
    }

    let user;
    try {
        const [, bytes] = GLib.file_get_contents(CONFIG_PATH);
        user = JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
        Log.warn(`config: ${CONFIG_PATH} is not valid JSON (${e.message}); using all defaults`);
        return defaults();
    }

    const problems = [];
    const cfg = validate(user, problems);
    for (const p of problems)
        Log.warn(`config: ${p}`);
    Log.info(`config loaded${problems.length ? ` with ${problems.length} problem(s)` : ''}`);
    return cfg;
}

/**
 * Watch the config file; call onChange() shortly after it is saved.
 * Returns a function that stops watching.
 */
export function watch(onChange) {
    const file = Gio.File.new_for_path(CONFIG_PATH);
    const monitor = file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
    let timeoutId = 0;
    const handlerId = monitor.connect('changed', () => {
        // Editors save in several steps; wait until it goes quiet.
        if (timeoutId)
            GLib.source_remove(timeoutId);
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            timeoutId = 0;
            onChange();
            return GLib.SOURCE_REMOVE;
        });
    });
    return () => {
        if (timeoutId)
            GLib.source_remove(timeoutId);
        monitor.disconnect(handlerId);
        monitor.cancel();
    };
}

/** Write the list of detected monitors next to the config, for copy/paste. */
export function writeMonitorReport(cfg, monitors) {
    const lines = [
        '# Monitors polarbar currently sees (rewritten on every plug/unplug).',
        '# Any of the quoted names can be used as a key under "layout" in config.json.',
        '# First match wins: screen, model, orientation, connector, primary/secondary.',
        '',
    ];
    for (const m of monitors) {
        const {rule} = layoutForMonitor(cfg, m);
        lines.push(
            `${m.connector}${m.primary ? '  (primary)' : ''}`,
            `  this exact screen : "${m.identity}"`,
            `  this screen model : "${m.model}"`,
            `  orientation       : "${m.orientation}"`,
            `  connector         : "${m.connector}"`,
            `  layout rule in use: "${rule}"`,
            '');
    }
    writeText(GLib.build_filenamev([CONFIG_DIR, 'monitors.txt']), lines.join('\n'));
}

/**
 * Change only taskbar.favourites in the file on disk (Pin/Unpin), keeping
 * everything else the user wrote. The file watcher then re-applies it.
 */
export function setFavourites(list) {
    let user = {};
    if (GLib.file_test(CONFIG_PATH, GLib.FileTest.EXISTS)) {
        try {
            const [, bytes] = GLib.file_get_contents(CONFIG_PATH);
            user = JSON.parse(new TextDecoder().decode(bytes));
        } catch (e) {
            Log.warn(`config: not saving favourites because ${CONFIG_PATH} ` +
                `is not valid JSON (${e.message}); fix the file first`);
            return false;
        }
    }
    if (!isObject(user))
        user = {};
    if (!isObject(user.taskbar))
        user.taskbar = {};
    user.taskbar.favourites = list;
    save(user);
    return true;
}
