// polarbar: entry point. Wires independent "features" together.
// Each feature has enable(cfg), update(cfg) and disable(); each call is
// wrapped so one broken feature cannot take the others down.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {BarsFeature} from './bars.js';
import * as Config from './config.js';
import * as Log from './log.js';
import * as Shell from './shellAdapter.js';
import {generateCss} from './style.js';

/** Bar styling generated from the config. */
class StyleFeature {
    name = 'styling';

    enable(cfg) {
        const dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'polarbar']);
        GLib.mkdir_with_parents(dir, 0o755);
        this._path = GLib.build_filenamev([dir, 'generated.css']);
        this._file = Gio.File.new_for_path(this._path);
        this._loaded = false;
        this.update(cfg);
    }

    update(cfg) {
        const css = generateCss(cfg);
        if (this._loaded)
            Shell.unloadStylesheet(this._file);
        this._loaded = false;
        GLib.file_set_contents(this._path, css);
        Shell.loadStylesheet(this._file);
        this._loaded = true;
    }

    disable() {
        if (this._loaded)
            Shell.unloadStylesheet(this._file);
        this._loaded = false;
    }
}

/** Adwaita's big-bolt charging icons, whatever the icon theme. */
class BatteryIconFeature {
    name = 'battery icons';
    onLockScreen = true; // the lock screen shows the battery too

    constructor(extensionDir) {
        this._iconsDir = extensionDir.get_child('icons').get_child('battery');
    }

    enable() {
        this._cancelWait = Shell.whenPrimaryPowerToggleReady(
            toggle => {
                this._unhook = Shell.hookBatteryIcon(toggle, this._iconsDir);
            },
            () => Log.warn('battery icons: system menu battery toggle not found; skipped'));
    }

    update() {}

    disable() {
        this._cancelWait?.();
        this._cancelWait = null;
        this._unhook?.();
        this._unhook = null;
    }
}

/** Logs the connected monitors and writes ~/.config/polarbar/monitors.txt. */
class MonitorReportFeature {
    name = 'monitor report';

    enable(cfg) {
        this._cfg = cfg;
        this._disconnect = Shell.onMonitorsChanged(
            () => Log.safe('monitor report', () => this._report()));
        this._report();
    }

    update(cfg) {
        this._cfg = cfg;
        this._report();
    }

    _report() {
        const monitors = Shell.getMonitors();
        for (const m of monitors) {
            const {rule} = Config.layoutForMonitor(this._cfg, m);
            Log.info(`monitor ${m.connector}: "${m.identity}", ${m.orientation}` +
                `${m.primary ? ', primary' : ''} -> layout rule "${rule}"`);
        }
        Config.writeMonitorReport(this._cfg, monitors);
    }

    disable() {
        this._disconnect?.();
        this._disconnect = null;
    }
}

export default class PolarbarExtension extends Extension {
    // metadata.json lists the session mode "unlock-dialog", so GNOME keeps
    // polarbar loaded while the screen is locked instead of disabling it.
    // While locked, ONLY features marked onLockScreen run; the bars, taskbar,
    // previews and styling are taken down so nothing of the session shows or
    // can be clicked on the lock screen.
    enable() {
        this._config = Config.load();
        this._features = [
            new StyleFeature(),
            new BatteryIconFeature(this.dir),
            new MonitorReportFeature(),
            new BarsFeature(this.dir),
        ];
        this._enabled = [];
        this._syncFeatures();
        this._stopSessionWatch = Log.safe('session watcher',
            () => Shell.onLockStateChanged(() => this._syncFeatures()));
        this._stopWatching = Log.safe('config watcher',
            () => Config.watch(() => this._reload()));
        Log.info('enabled');
    }

    /** Start/stop features so that exactly the ones allowed right now are running. */
    _syncFeatures() {
        // If we cannot tell, assume locked: showing too little is the safe side.
        let locked = true;
        try {
            locked = Shell.isLocked();
        } catch (e) {
            Log.error('lock state check failed; treating the screen as locked', e);
        }
        if (locked !== this._locked) {
            this._locked = locked;
            Log.info(locked ? 'screen locked: only lock-screen features stay on'
                : 'session active: all features on');
        }

        // Stop first (in reverse order), then start.
        for (const f of [...this._enabled].reverse()) {
            if (locked && !f.onLockScreen) {
                Log.safe(`feature "${f.name}" teardown`, () => f.disable());
                this._enabled.splice(this._enabled.indexOf(f), 1);
            }
        }
        for (const f of this._features) {
            if (this._enabled.includes(f) || (locked && !f.onLockScreen))
                continue;
            try {
                f.enable(this._config);
                this._enabled.push(f);
            } catch (e) {
                Log.error(`feature "${f.name}" failed to start`, e);
                Log.safe(`cleanup of "${f.name}"`, () => f.disable());
            }
        }
    }

    _reload() {
        Log.info('config file changed, re-applying');
        this._config = Config.load();
        for (const f of this._enabled)
            Log.safe(`feature "${f.name}" update`, () => f.update(this._config));
    }

    disable() {
        Log.safe('session watcher stop', () => this._stopSessionWatch?.());
        this._stopSessionWatch = null;
        Log.safe('config watcher stop', () => this._stopWatching?.());
        this._stopWatching = null;
        for (const f of (this._enabled ?? []).reverse())
            Log.safe(`feature "${f.name}" teardown`, () => f.disable());
        this._enabled = null;
        this._features = null;
        this._config = null;
        this._locked = undefined;
        Log.info('disabled');
    }
}
