// Taskbar: favourites | divider | apps with windows on the current workspace.
// One instance per bar. Talks to GNOME only through shellAdapter.js.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Config from './config.js';
import * as Log from './log.js';
import {PreviewPopup} from './preview.js';
import * as Shell from './shellAdapter.js';

const PREVIEW_SHOW_DELAY = 300; // ms the mouse must rest on an icon
const PREVIEW_HIDE_DELAY = 200; // ms of grace to move from icon to popup

/** One app icon with its indicator line, window count and notification badge. */
class AppButton {
    constructor(app, taskbar) {
        this.app = app;
        this._taskbar = taskbar;
        const cfg = taskbar.cfg.taskbar;

        this.actor = new St.Widget({
            style_class: 'panel-button polarbar-app',
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            track_hover: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.FILL,
            accessible_name: Shell.appName(app),
        });

        this._icon = new St.Icon({
            gicon: Shell.appIcon(app, cfg.iconStyle === 'symbolic', taskbar.appIconsDir),
            icon_size: cfg.iconSize,
            style_class: cfg.iconStyle === 'symbolic'
                ? 'polarbar-app-icon polarbar-app-icon-symbolic' : 'polarbar-app-icon',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(this._icon);

        this._dashes = new St.BoxLayout({
            style_class: 'polarbar-dashes',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: cfg.indicatorPosition === 'bottom'
                ? Clutter.ActorAlign.END : Clutter.ActorAlign.START,
        });
        this.actor.add_child(this._dashes);
        this._dashes.add_child(new St.Widget({
            style_class: 'polarbar-dash',
            width: Math.round(cfg.iconSize * 0.6),
        }));

        // Number of windows (shown from 2 up), bottom-left corner.
        this._count = new St.Label({
            style_class: 'polarbar-count',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.END,
            visible: false,
        });
        this.actor.add_child(this._count);

        // Notification count, bottom-right corner.
        this._badge = new St.Label({
            style_class: 'polarbar-badge',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.END,
            visible: false,
        });
        this.actor.add_child(this._badge);

        this.actor.connect('notify::hover',
            () => Log.safe('taskbar hover', () => taskbar.onButtonHover(this, this.actor.hover)));

        const click = new Clutter.ClickGesture();
        click.connect('recognize', () => Log.safe('taskbar click', () => this._onClick(click)));
        this.actor.add_action(click);

        this.sync();
    }

    /** Update the indicator from the app's current windows. */
    sync() {
        const pending = this._taskbar.notificationCount(Shell.appId(this.app));
        this._badge.visible = pending > 0;
        if (pending > 0)
            this._badge.text = pending > 9 ? '9+' : `${pending}`;

        const count = Shell.appWindows(this.app).length;
        const focused = count > 0 && Shell.appIsFocused(this.app);

        if (focused)
            this.actor.add_style_class_name('focused');
        else
            this.actor.remove_style_class_name('focused');

        // One line: grey when open, blue (via the "focused" class) when focused.
        this._dashes.visible = count > 0;
        this._count.visible = count > 1;
        if (count > 1)
            this._count.text = count > 9 ? '9+' : `${count}`;
    }

    _onClick(gesture) {
        this._taskbar.hidePreview();
        const button = gesture.get_button();
        const state = Clutter.get_current_event()?.get_state() ?? 0;
        const shift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;

        if (button === Clutter.BUTTON_SECONDARY)
            this._openMenu();
        else if (button === Clutter.BUTTON_MIDDLE && shift)
            Shell.quitApp(this.app); // everything, like Quit in the menu
        else if (button === Clutter.BUTTON_MIDDLE)
            Shell.openNewWindow(this.app);
        else
            this._activate();
    }

    _activate() {
        const windows = Shell.appWindows(this.app); // most recently used first
        if (windows.length === 0) {
            // Nothing on this workspace (even if it runs on another one):
            // open a window here.
            Shell.openNewWindow(this.app);
            return;
        }
        const focus = Shell.focusedWindow();
        if (!windows.includes(focus)) {
            // Start a round at the most recently used window.
            this._cycleStart = windows[0];
            Shell.activateWindow(windows[0]);
            return;
        }
        if (windows.length === 1) {
            Shell.minimizeWindow(focus);
            return;
        }
        // Several windows: go round once in a fixed order (the order they were
        // opened), then minimise them all; the next click starts a new round.
        if (!windows.includes(this._cycleStart))
            this._cycleStart = focus;
        const ordered = [...windows].sort(
            (a, b) => a.get_stable_sequence() - b.get_stable_sequence());
        const next = ordered[(ordered.indexOf(focus) + 1) % ordered.length];
        if (next === this._cycleStart) {
            this._cycleStart = null;
            windows.forEach(w => Shell.minimizeWindow(w));
        } else {
            Shell.activateWindow(next);
        }
    }

    _openMenu() {
        const id = Shell.appId(this.app);
        const favourites = this._taskbar.cfg.taskbar.favourites;
        const pinned = favourites.includes(id);
        const items = [];
        if (pinned) {
            items.push({
                label: 'Unpin',
                activate: () => Config.setFavourites(favourites.filter(f => f !== id)),
            });
        } else if (id.endsWith('.desktop')) {
            items.push({
                label: 'Pin',
                activate: () => Config.setFavourites([...favourites, id]),
            });
        }
        items.push({label: 'New Window', activate: () => Shell.openNewWindow(this.app)});
        if (Shell.appIsRunning(this.app))
            items.push({label: 'Quit', activate: () => Shell.quitApp(this.app)});

        this._taskbar.hidePreview();
        this._taskbar.closeMenu();
        this._taskbar.closeMenu = Shell.showMenu(this.actor, items.map(item => ({
            label: item.label,
            activate: () => Log.safe(`taskbar menu "${item.label}"`, item.activate),
        })));
    }
}

export class Taskbar {
    /**
     * cfg: the full config; appIconsDir: Gio.File of polarbar's icons/apps folder.
     */
    constructor(cfg, appIconsDir) {
        this.cfg = cfg;
        this.appIconsDir = appIconsDir;
        this.closeMenu = () => {};
        this.actor = new St.BoxLayout({
            style_class: 'polarbar-taskbar-box',
            y_expand: true,
            y_align: Clutter.ActorAlign.FILL,
        });
        this._buttons = [];
        this._key = null;
        this._missing = new Set();

        const refresh = () => Log.safe('taskbar refresh', () => this._refresh());
        this._disconnects = [
            Shell.onWorkspacesChanged(refresh),
            // after an install/uninstall, rebuild so icons are looked up again
            Shell.onAppsChanged(refresh, () => {
                this._key = null;
            }),
        ];

        // Each extra is optional: if it fails to start, the taskbar still works.
        this._notifications = Log.safe('notification badges',
            () => Shell.watchNotifications(refresh));
        this._preview = Log.safe('hover previews',
            () => new PreviewPopup(hovering => this._onPreviewHover(hovering)));
        this._showTimer = 0;
        this._hideTimer = 0;
        this.actor.connect('destroy', () => this._teardown());
        this._refresh();
    }

    notificationCount(appId) {
        if (!this.cfg.badges.enabled || !this._notifications)
            return 0;
        return this._notifications.count(appId);
    }

    // ---- hover previews ----

    _clearTimer(name) {
        if (this[name])
            GLib.source_remove(this[name]);
        this[name] = 0;
    }

    _setTimer(name, ms, fn) {
        this._clearTimer(name);
        this[name] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this[name] = 0;
            Log.safe('preview timer', fn);
            return GLib.SOURCE_REMOVE;
        });
    }

    onButtonHover(button, hovering) {
        if (!this._preview || !this.cfg.previews.enabled)
            return;
        if (!hovering) {
            this._clearTimer('_showTimer');
            if (this._preview.isOpen)
                this._setTimer('_hideTimer', PREVIEW_HIDE_DELAY, () => this._preview.hide());
            return;
        }
        this._clearTimer('_hideTimer');
        if (this._preview.button === button)
            return;
        // Already showing one: switch at once. Otherwise wait for the mouse to rest.
        const delay = this._preview.isOpen ? 0 : PREVIEW_SHOW_DELAY;
        this._setTimer('_showTimer', delay, () => {
            if (button.actor.hover)
                this._preview.show(button, this.cfg);
        });
    }

    _onPreviewHover(hovering) {
        if (hovering)
            this._clearTimer('_hideTimer');
        else
            this._setTimer('_hideTimer', PREVIEW_HIDE_DELAY, () => this._preview.hide());
    }

    hidePreview() {
        this._clearTimer('_showTimer');
        this._clearTimer('_hideTimer');
        this._preview?.hide();
    }

    update(cfg) {
        this.cfg = cfg;
        this._key = null; // force a rebuild: sizes, style or favourites may differ
        this._refresh();
    }

    _refresh() {
        const favourites = [];
        for (const id of this.cfg.taskbar.favourites) {
            const app = Shell.lookupApp(id);
            if (app) {
                favourites.push(app);
            } else if (!this._missing.has(id)) {
                this._missing.add(id);
                Log.warn(`taskbar: favourite "${id}" is not installed; skipped`);
            }
        }
        const running = Shell.runningAppsHere().filter(app => !favourites.includes(app));

        // Rebuild only when the set or order of icons changes.
        const key = [
            ...favourites.map(Shell.appId), '|', ...running.map(Shell.appId),
        ].join(' ');
        if (key !== this._key) {
            this._key = key;
            this.closeMenu();
            this.hidePreview();
            this.actor.destroy_all_children();
            this._buttons = [];
            const add = app => {
                const button = Log.safe(`taskbar icon for ${Shell.appId(app)}`,
                    () => new AppButton(app, this));
                if (button) {
                    this._buttons.push(button);
                    this.actor.add_child(button.actor);
                }
            };
            favourites.forEach(add);
            if (this.cfg.taskbar.divider && favourites.length > 0 && running.length > 0) {
                this.actor.add_child(new St.Widget({
                    style_class: 'polarbar-divider',
                    y_align: Clutter.ActorAlign.CENTER,
                }));
            }
            running.forEach(add);
        } else {
            for (const button of this._buttons)
                button.sync();
            // keep an open preview in step with the app's windows
            if (this._preview?.isOpen)
                this._preview.show(this._preview.button, this.cfg);
        }
    }

    _teardown() {
        this.closeMenu();
        this._clearTimer('_showTimer');
        this._clearTimer('_hideTimer');
        Log.safe('preview teardown', () => this._preview?.destroy());
        this._preview = null;
        Log.safe('notification watcher stop', () => this._notifications?.stop());
        this._notifications = null;
        this._disconnects.forEach(d => d());
        this._disconnects = [];
        this._buttons = [];
    }

    destroy() {
        this.actor.destroy(); // triggers _teardown
    }
}
