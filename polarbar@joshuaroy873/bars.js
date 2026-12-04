// Builds the contents of every monitor's bar from the "layout" part of the
// config: polarbar's own items on GNOME's (primary) bar, and a complete bar
// on every other monitor. Rebuilds when monitors or the config change.
// Talks to GNOME only through shellAdapter.js.

import GLib from 'gi://GLib';

import * as Config from './config.js';
import * as Log from './log.js';
import * as Shell from './shellAdapter.js';
import {Taskbar} from './taskbar.js';
import {WorkspaceIndicator} from './workspaces.js';

const AREAS = ['left', 'center', 'right'];
const MIRRORED = ['arcmenu', 'clipboard', 'tiling', 'vitals', 'tray'];

export class BarsFeature {
    name = 'bars';

    constructor(extensionDir) {
        const icons = extensionDir.get_child('icons');
        this._appIconsDir = icons.get_child('apps');
        this._batteryIconsDir = icons.get_child('battery');
        this._teardowns = [];
        this._disconnects = [];
        this._idleId = 0;
    }

    enable(cfg) {
        this._cfg = cfg;
        this._build();
        this._disconnects = [
            Shell.onMonitorsChanged(() => this._queueRebuild()),
            // e.g. a tray icon appeared: rebuild only if the mirrored set changed
            Shell.onPrimaryBarItemsChanged(() => {
                if (this._mirrorKey() !== this._builtMirrorKey)
                    this._queueRebuild();
            }),
        ];
    }

    update(cfg) {
        this._cfg = cfg;
        this._rebuild();
    }

    disable() {
        if (this._idleId)
            GLib.source_remove(this._idleId);
        this._idleId = 0;
        this._disconnects.forEach(d => Log.safe('bars disconnect', d));
        this._disconnects = [];
        this._teardown();
    }

    _queueRebuild() {
        if (this._idleId)
            return;
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idleId = 0;
            Log.safe('bars rebuild', () => this._rebuild());
            return GLib.SOURCE_REMOVE;
        });
    }

    _rebuild() {
        this._teardown();
        this._build();
    }

    _teardown() {
        for (const t of this._teardowns.reverse())
            Log.safe('bars teardown step', t);
        this._teardowns = [];
    }

    /** Which mirrored buttons exist right now; changes when e.g. a tray icon appears. */
    _mirrorKey() {
        return MIRRORED.map(item => Shell.mirrorRolesFor(item).join(',')).join('|');
    }

    _build() {
        for (const monitor of Shell.getMonitors()) {
            const {rule, layout} = Config.layoutForMonitor(this._cfg, monitor);
            Log.safe(`bar on ${monitor.connector}`, () => {
                if (monitor.primary)
                    this._buildPrimary(layout);
                else
                    this._buildSecondary(monitor, layout);
                Log.info(`bar on ${monitor.connector} built from layout rule "${rule}"`);
            });
        }
        this._builtMirrorKey = this._mirrorKey();
    }

    _ownWidget(item) {
        if (item === 'workspaces')
            return new WorkspaceIndicator(this._cfg);
        if (item === 'taskbar')
            return new Taskbar(this._cfg, this._appIconsDir);
        return null;
    }

    /**
     * GNOME's own bar: only polarbar's own items are placed here. The clock,
     * system menu and other extensions' buttons are already there.
     */
    _buildPrimary(layout) {
        for (const area of AREAS) {
            layout[area].forEach((item, index) => {
                Log.safe(`primary bar item "${item}"`, () => {
                    const widget = this._ownWidget(item);
                    if (!widget)
                        return;
                    const remove = Shell.addToPrimaryBar(
                        `polarbar-${item}`, widget.actor, index, area);
                    this._teardowns.push(remove);
                });
            });
        }
    }

    _buildSecondary(monitor, layout) {
        const bar = Shell.createSecondaryBar(monitor);
        this._teardowns.push(() => bar.destroy());
        for (const area of AREAS) {
            // Expand the list: one entry per button to add.
            const entries = [];
            for (const item of layout[area]) {
                if (item === 'workspaces' || item === 'taskbar' ||
                    item === 'clock' || item === 'system') {
                    entries.push({item});
                } else {
                    // best effort: nothing to mirror if that extension is off
                    for (const role of Shell.mirrorRolesFor(item))
                        entries.push({item, role});
                }
            }
            // Copied buttons keep the config's slots but appear in the same
            // order as on GNOME's own bar (e.g. Vitals before a tray icon).
            const ordered = entries.filter(e => e.role)
                .map(e => e.role)
                .sort((x, y) => Shell.primaryBarOrder(x) - Shell.primaryBarOrder(y));
            for (const entry of entries) {
                if (entry.role)
                    entry.role = ordered.shift();
            }

            for (const {item, role} of entries) {
                Log.safe(`${monitor.connector} bar item "${role ?? item}"`, () => {
                    const widget = this._ownWidget(item);
                    if (role)
                        bar.addMirror(area, role);
                    else if (widget)
                        bar.addWidget(area, `polarbar-${item}`, widget.actor);
                    else if (item === 'clock')
                        bar.addClock(area);
                    else if (item === 'system')
                        bar.addSystem(area, this._batteryIconsDir);
                });
            }
        }
    }
}
