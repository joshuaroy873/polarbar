// shellAdapter.js: the ONLY file that touches GNOME Shell internals
// (Main.panel, statusArea, layoutManager, theme context, private fields).
// After a GNOME update, if something breaks, this is the file to fix.
// Verified against GNOME Shell 51.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {DateMenuButton} from 'resource:///org/gnome/shell/ui/dateMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// ---- session (locked / unlocked) ----------------------------------------------

/** True while the lock screen (or any non-user session mode) is showing. */
export function isLocked() {
    return Main.sessionMode.isLocked || Main.sessionMode.currentMode !== 'user';
}

/** Call cb when the screen is locked or unlocked. Returns a disconnect function. */
export function onLockStateChanged(cb) {
    const id = Main.sessionMode.connect('updated', cb);
    return () => Main.sessionMode.disconnect(id);
}

// ---- stylesheets ------------------------------------------------------------

function currentTheme() {
    return St.ThemeContext.get_for_stage(global.stage).get_theme();
}

/**
 * Load a CSS file on top of the shell theme. Extension stylesheets win over
 * the theme, and GNOME carries them over when the theme is switched.
 */
export function loadStylesheet(file) {
    currentTheme().load_stylesheet(file);
}

export function unloadStylesheet(file) {
    currentTheme().unload_stylesheet(file);
}

// ---- monitors ---------------------------------------------------------------

/**
 * Active monitors as plain objects:
 *   {index, connector, identity, model, orientation, primary, x, y, width, height}
 * identity is "VENDOR:MODEL:SERIAL", model is "VENDOR:MODEL".
 */
export function getMonitors() {
    const manager = global.backend.get_monitor_manager();
    const layout = Main.layoutManager;
    const result = [];
    for (const m of manager.get_monitors()) {
        const connector = m.get_connector();
        const index = manager.get_monitor_for_connector(connector);
        const geo = layout.monitors[index];
        if (index < 0 || !geo)
            continue; // connected but switched off / mirrored
        const model = `${m.get_vendor() ?? '?'}:${m.get_product() ?? '?'}`;
        const serial = m.get_serial();
        result.push({
            index,
            connector,
            model,
            identity: serial ? `${model}:${serial}` : model,
            orientation: geo.height > geo.width ? 'portrait' : 'landscape',
            primary: index === layout.primaryIndex,
            x: geo.x, y: geo.y, width: geo.width, height: geo.height,
        });
    }
    return result.sort((a, b) => a.index - b.index);
}

/** Call cb when monitors are plugged, unplugged, rotated. Returns a disconnect function. */
export function onMonitorsChanged(cb) {
    const id = Main.layoutManager.connect('monitors-changed', cb);
    return () => Main.layoutManager.disconnect(id);
}

// ---- battery charging icon --------------------------------------------------

const BATTERY_RE = /^battery-[a-z0-9-]+-symbolic$/;

/** The battery toggle inside a system-menu button, or null if not built yet. */
function powerToggleOf(systemButton) {
    return systemButton?._system?._systemItem?.powerToggle ?? null;
}

/**
 * Make one battery toggle use our (Adwaita) battery icons instead of the icon theme's.
 *
 * GNOME's PowerToggle sets its `gicon` to a themed icon name whenever the
 * battery changes; the panel icon copies it. We listen for that and, when the
 * name is a battery icon we ship, replace it with our SVG file.
 * Returns a function that undoes the hook.
 */
export function hookBatteryIcon(powerToggle, iconsDir) {
    const swap = () => {
        const gicon = powerToggle.gicon;
        if (!(gicon instanceof Gio.ThemedIcon))
            return; // already ours, or nothing set
        const name = gicon.get_names()[0];
        if (!BATTERY_RE.test(name))
            return;
        const file = iconsDir.get_child(`${name}.svg`);
        if (file.query_exists(null))
            powerToggle.gicon = new Gio.FileIcon({file});
    };
    const id = powerToggle.connect('notify::gicon', swap);
    swap();
    return () => {
        powerToggle.disconnect(id);
        powerToggle._sync?.(); // let GNOME put its own icon back
    };
}

/**
 * The system menu is built a moment after login, so the toggle may not exist
 * yet. Try now, then once a second for a while. Returns a cancel function.
 */
export function whenPrimaryPowerToggleReady(cb, onGiveUp) {
    return whenPowerToggleReady(Main.panel.statusArea.quickSettings, cb, onGiveUp);
}

function whenPowerToggleReady(systemButton, cb, onGiveUp) {
    let tries = 0;
    let sourceId = 0;
    const attempt = () => {
        const toggle = powerToggleOf(systemButton);
        if (toggle) {
            sourceId = 0;
            cb(toggle);
            return GLib.SOURCE_REMOVE;
        }
        if (++tries >= 30) {
            sourceId = 0;
            onGiveUp?.();
            return GLib.SOURCE_REMOVE;
        }
        return GLib.SOURCE_CONTINUE;
    };
    if (attempt() === GLib.SOURCE_CONTINUE)
        sourceId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, attempt);
    return () => {
        if (sourceId)
            GLib.source_remove(sourceId);
        sourceId = 0;
    };
}

// ---- GNOME's own (primary) bar ------------------------------------------------

/**
 * Put one of our widgets into GNOME's own top bar.
 * area is 'left' | 'center' | 'right', index is the position inside it.
 * Returns a function that removes it again.
 */
export function addToPrimaryBar(role, child, index, area) {
    const button = wrapInBarButton(role, child);
    Main.panel.addToStatusArea(role, button, index, area);
    return () => button.destroy();
}

/** Wrap one of our widgets in a standard top-bar button (no menu of its own). */
function wrapInBarButton(role, child) {
    // "true" = no dropdown menu; the widget handles its own clicks.
    const button = new PanelMenu.Button(0.5, role, true);
    button.add_style_class_name(role);
    button.track_hover = false;             // no whole-button hover highlight
    button._clickGesture?.set_enabled(false); // let clicks reach the child
    button.add_child(child);
    return button;
}

// ---- workspaces ---------------------------------------------------------------

/** [{index, active, occupied}] for every workspace. */
export function getWorkspaces() {
    const wm = global.workspace_manager;
    const activeIndex = wm.get_active_workspace_index();
    const result = [];
    for (let i = 0; i < wm.get_n_workspaces(); i++) {
        const ws = wm.get_workspace_by_index(i);
        // Windows shown on all workspaces (e.g. on non-primary monitors when
        // "workspaces on primary only" is on) do not make a workspace "used".
        const occupied = ws.list_windows()
            .some(w => !w.skip_taskbar && !w.is_on_all_workspaces());
        result.push({index: i, active: i === activeIndex, occupied});
    }
    return result;
}

export function activateWorkspace(index) {
    global.workspace_manager.get_workspace_by_index(index)
        ?.activate(global.get_current_time());
}

/**
 * Call cb (once, shortly after) whenever the workspace count, the active
 * workspace, or which workspaces have windows changes.
 * Returns a disconnect function.
 */
export function onWorkspacesChanged(cb) {
    const wm = global.workspace_manager;
    let idleId = 0;
    const notify = () => {
        if (idleId)
            return;
        idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            idleId = 0;
            cb();
            return GLib.SOURCE_REMOVE;
        });
    };

    let perWorkspace = []; // [workspace, handlerId]
    const unwire = () => {
        for (const [ws, id] of perWorkspace)
            ws.disconnect(id);
        perWorkspace = [];
    };
    const wire = () => {
        unwire();
        for (let i = 0; i < wm.get_n_workspaces(); i++) {
            const ws = wm.get_workspace_by_index(i);
            perWorkspace.push([ws, ws.connect('window-added', notify)]);
            perWorkspace.push([ws, ws.connect('window-removed', notify)]);
        }
    };
    wire();

    const wmIds = [
        wm.connect('notify::n-workspaces', () => {
            wire();
            notify();
        }),
        wm.connect('active-workspace-changed', notify),
    ];
    const displayIds = [
        global.display.connect('window-entered-monitor', notify),
        global.display.connect('window-left-monitor', notify),
    ];

    return () => {
        if (idleId)
            GLib.source_remove(idleId);
        idleId = 0;
        unwire();
        wmIds.forEach(id => wm.disconnect(id));
        displayIds.forEach(id => global.display.disconnect(id));
    };
}

// ---- apps and windows -----------------------------------------------------------

function activeWorkspace() {
    return global.workspace_manager.get_active_workspace();
}

/** The app object for a .desktop id, or null if it is not installed. */
export function lookupApp(desktopId) {
    return Shell.AppSystem.get_default().lookup_app(desktopId);
}

/** An app's windows on the current workspace (any monitor), most recently used first. */
export function appWindows(app) {
    const ws = activeWorkspace();
    return app.get_windows()
        .filter(w => !w.skip_taskbar && w.located_on_workspace(ws));
}

/** Running apps that have at least one window on the current workspace, oldest first. */
export function runningAppsHere() {
    const first = app => Math.min(...appWindows(app).map(w => w.get_stable_sequence()));
    return Shell.AppSystem.get_default().get_running()
        .filter(app => appWindows(app).length > 0)
        .sort((a, b) => first(a) - first(b));
}

export function appId(app) {
    return app.get_id();
}

export function appName(app) {
    return app.get_name();
}

export function appIsRunning(app) {
    return app.state === Shell.AppState.RUNNING;
}

/** True if the focused window belongs to this app. */
export function appIsFocused(app) {
    return Shell.WindowTracker.get_default().focus_app === app;
}

export function focusedWindow() {
    return global.display.focus_window;
}

export function activateWindow(window) {
    Main.activateWindow(window);
}

export function minimizeWindow(window) {
    window.minimize();
}

export function closeWindow(window) {
    window.delete(global.get_current_time());
}

/**
 * Open a window of the app on the current workspace: start it if it is not
 * running, otherwise ask it for a new window. Apps that cannot open a second
 * window are brought forward instead.
 */
export function openNewWindow(app) {
    if (appIsRunning(app) && app.can_open_new_window())
        app.open_new_window(-1);
    else
        app.activate();
}

export function quitApp(app) {
    app.request_quit();
}

let _iconTheme = null;

/**
 * The icon to show for an app.
 * symbolic style: 1. <name>-symbolic.svg in polarbar's icons/apps folder,
 *                 2. <name>-symbolic from the icon theme,
 *                 3. the app's regular icon.
 */
export function appIcon(app, symbolic, appIconsDir) {
    const regular = app.get_icon();
    if (!symbolic || !(regular instanceof Gio.ThemedIcon))
        return regular;
    _iconTheme ??= new St.IconTheme();
    for (const name of regular.get_names()) {
        if (name.endsWith('-symbolic'))
            continue;
        const symbolicName = `${name}-symbolic`;
        const file = appIconsDir.get_child(`${symbolicName}.svg`);
        if (file.query_exists(null))
            return new Gio.FileIcon({file});
        if (_iconTheme.has_icon(symbolicName))
            return new Gio.ThemedIcon({name: symbolicName, use_default_fallbacks: false});
    }
    return regular;
}

/**
 * Call cb (once, shortly after) when apps start/stop, get installed/removed,
 * or the focused window changes. onInstalledChanged (optional) is called first
 * when the set of installed apps changed. Returns a disconnect function.
 */
export function onAppsChanged(cb, onInstalledChanged) {
    let idleId = 0;
    const notify = () => {
        if (idleId)
            return;
        idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            idleId = 0;
            cb();
            return GLib.SOURCE_REMOVE;
        });
    };
    const appSystem = Shell.AppSystem.get_default();
    const tracker = Shell.WindowTracker.get_default();
    const pairs = [
        [appSystem, appSystem.connect('app-state-changed', notify)],
        [appSystem, appSystem.connect('installed-changed', () => {
            // An app (and maybe its icons) was installed or removed: look
            // icons up afresh instead of trusting what we found before.
            _iconTheme = null;
            onInstalledChanged?.();
            notify();
        })],
        [tracker, tracker.connect('notify::focus-app', notify)],
        [tracker, tracker.connect('tracked-windows-changed', notify)],
        [global.display, global.display.connect('notify::focus-window', notify)],
    ];
    return () => {
        if (idleId)
            GLib.source_remove(idleId);
        idleId = 0;
        for (const [obj, id] of pairs)
            obj.disconnect(id);
        _iconTheme = null;
    };
}

// ---- popup menus ----------------------------------------------------------------

/**
 * Open a small menu below sourceActor. items: [{label, activate}].
 * The menu removes itself when it closes. Returns a function that force-closes it.
 */
export function showMenu(sourceActor, items) {
    const menu = new PopupMenu.PopupMenu(sourceActor, 0.5, St.Side.TOP);
    for (const item of items)
        menu.addAction(item.label, item.activate);
    Main.uiGroup.add_child(menu.actor);
    const manager = new PopupMenu.PopupMenuManager(sourceActor);
    manager.addMenu(menu);

    let destroyed = false;
    const destroy = () => {
        if (destroyed)
            return;
        destroyed = true;
        manager.removeMenu(menu);
        menu.destroy();
    };
    menu.connect('open-state-changed', (_m, open) => {
        if (!open) {
            // Wait until the click that closed it has been handled.
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                destroy();
                return GLib.SOURCE_REMOVE;
            });
        }
    });
    menu.open();
    return destroy;
}

// ---- bars on the other monitors ---------------------------------------------------
//
// Techniques (both GPL-2.0-or-later, used here under GPL-3.0):
//  - fresh clock / system-menu instances per bar: App Icons Taskbar
//    (panel.js, itself crediting Dash to Panel)
//  - mirroring other extensions' buttons with a live clone and opening the
//    original menu under the clone: Multi Monitor Bar (mirroredIndicatorButton.js)

// config item name -> how to find the matching button(s) in GNOME's own bar
const MIRROR_ROLES = {
    arcmenu: role => role === 'ArcMenu',
    clipboard: role => role === 'clipboardIndicator',
    tiling: role => role.startsWith('tilingshell@'),
    vitals: role => role === 'vitalsMenu',
    tray: role => role.startsWith('appindicator-'),
};

function primaryBoxes() {
    return [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox].filter(b => b);
}

/** A number that sorts buttons the way they appear in GNOME's own bar, left to right. */
export function primaryBarOrder(role) {
    const container = Main.panel.statusArea[role]?.container;
    const parent = container?.get_parent();
    if (!parent)
        return Number.MAX_SAFE_INTEGER;
    const boxIndex = Math.max(0, primaryBoxes().indexOf(parent));
    return boxIndex * 1000 + parent.get_children().indexOf(container);
}

/** Roles (button names) in GNOME's own bar that a config item stands for, in bar order. */
export function mirrorRolesFor(item) {
    const matches = MIRROR_ROLES[item];
    if (!matches)
        return [];
    const position = role => {
        const container = Main.panel.statusArea[role]?.container;
        const parent = container?.get_parent();
        return parent ? parent.get_children().indexOf(container) : 0;
    };
    return Object.keys(Main.panel.statusArea)
        .filter(role => matches(role) && Main.panel.statusArea[role])
        .sort((x, y) => position(x) - position(y));
}

/**
 * Call cb (once, shortly after) when buttons are added to or removed from
 * GNOME's own bar, e.g. a tray icon appears. Returns a disconnect function.
 */
export function onPrimaryBarItemsChanged(cb) {
    let timeoutId = 0;
    const notify = () => {
        if (timeoutId)
            return;
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
            timeoutId = 0;
            cb();
            return GLib.SOURCE_REMOVE;
        });
    };
    const pairs = [];
    for (const box of primaryBoxes()) {
        pairs.push([box, box.connect('child-added', notify)]);
        pairs.push([box, box.connect('child-removed', notify)]);
    }
    return () => {
        if (timeoutId)
            GLib.source_remove(timeoutId);
        timeoutId = 0;
        for (const [obj, id] of pairs)
            obj.disconnect(id);
    };
}

// GNOME never cleanly destroys clock / system-menu buttons, so instead of
// destroying them we park them here and reuse them for the next bar.
const _parked = {clock: [], system: []};

class SecondaryBar {
    constructor(monitor) {
        this._cleanups = [];

        // name "panel" makes every "#panel ..." theme rule apply to this bar too.
        this.actor = new St.Widget({
            name: 'panel',
            style_class: 'panel polarbar-panel',
            reactive: true,
            layout_manager: new Clutter.BinLayout(),
        });
        const makeBox = (name, styleClass, align) => {
            const box = new St.BoxLayout({
                name,
                style_class: styleClass,
                x_expand: true,
                y_expand: true,
                x_align: align,
                y_align: Clutter.ActorAlign.FILL,
            });
            this.actor.add_child(box);
            return box;
        };
        this._boxes = {
            left: makeBox('panelLeft', 'polarbar-left', Clutter.ActorAlign.START),
            center: makeBox('panelCenter', 'polarbar-center', Clutter.ActorAlign.CENTER),
            right: makeBox('panelRight', 'polarbar-right', Clutter.ActorAlign.END),
        };
        this._menuManager = new PopupMenu.PopupMenuManager(this.actor);

        // "Chrome" = part of the shell UI: reserves screen space (struts) so
        // windows do not go under it, and hides for fullscreen windows.
        Main.layoutManager.addChrome(this.actor, {
            affectsStruts: true,
            trackFullscreen: true,
        });
        const place = () => {
            this.actor.set_position(monitor.x, monitor.y);
            this.actor.set_size(monitor.width, Main.panel.height);
        };
        place();
        const heightId = Main.panel.connect('notify::height', place);
        this._cleanups.push(() => Main.panel.disconnect(heightId));
    }

    /** Add one of polarbar's own widgets. area: 'left' | 'center' | 'right'. */
    addWidget(area, role, child) {
        const button = wrapInBarButton(role, child);
        this._boxes[area].add_child(button.container);
        this._cleanups.push(() => button.destroy());
    }

    /** A fresh GNOME clock (with calendar/notifications menu). */
    addClock(area) {
        this._addParked('clock', area, () => new DateMenuButton());
    }

    /** A fresh GNOME system menu (battery, Wi-Fi, volume...). */
    addSystem(area, batteryIconsDir) {
        const button = this._addParked('system', area,
            () => new Main.panel.statusArea.quickSettings.constructor());
        let unhook = null;
        const cancel = whenPowerToggleReady(button, toggle => {
            unhook = hookBatteryIcon(toggle, batteryIconsDir);
        });
        this._cleanups.push(() => {
            cancel();
            unhook?.();
        });
    }

    _addParked(kind, area, create) {
        const button = _parked[kind].pop() ?? create();
        this._boxes[area].add_child(button.container);
        this._menuManager.addMenu(button.menu);
        this._cleanups.push(() => {
            button.menu.close();
            this._menuManager.removeMenu(button.menu);
            button.container.get_parent()?.remove_child(button.container);
            _parked[kind].push(button);
        });
        return button;
    }

    /**
     * A live copy of another extension's button from GNOME's own bar.
     * Clicking it opens the original's menu under the copy.
     * Returns false if there is no such button right now.
     */
    addMirror(area, role) {
        const source = Main.panel.statusArea[role];
        if (!source)
            return false;
        const content = source.get_first_child() ?? source;

        const button = new PanelMenu.Button(0.5, `polarbar-mirror-${role}`, true);
        button.add_style_class_name('polarbar-mirror');
        button._clickGesture?.set_enabled(false);
        // Use the original button's own spacing: extensions set their padding
        // through style classes or an inline style on the button.
        const syncStyle = () => {
            for (const cls of (source.style_class ?? '').split(/\s+/).filter(c => c))
                button.add_style_class_name(cls);
            button.style = source.style;
        };
        syncStyle();

        const clone = new Clutter.Clone({
            source: content,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        button.add_child(clone);

        // A clone paints the original at the original's allocated size, so
        // give the clone exactly that size or it looks squashed.
        const syncSize = () => {
            const box = content.get_allocation_box();
            const [w, h] = [Math.round(box.get_width()), Math.round(box.get_height())];
            if (w > 0 && h > 0)
                clone.set_size(w, h);
        };
        const syncVisible = () => {
            button.container.visible = source.visible;
        };
        syncSize();
        syncVisible();
        const pairs = [
            [content, content.connect('notify::allocation', syncSize)],
            [source, source.connect('notify::visible', syncVisible)],
            [source, source.connect('notify::style', syncStyle)],
            [source, source.connect('notify::style-class', syncStyle)],
        ];

        let restoreId = 0;
        let restore = null;
        const toggleMenu = () => {
            const menu = source.menu ?? source.arcMenu; // ArcMenu keeps its menu elsewhere
            if (!menu)
                return;
            if (menu.isOpen) {
                menu.close();
                return;
            }
            if (restoreId) {
                GLib.source_remove(restoreId);
                restoreId = 0;
                restore?.();
            }
            const pointer = menu._boxPointer;
            const original = {
                sourceActor: menu.sourceActor,
                focusActor: menu.focusActor,
                pointerSource: pointer?._sourceActor,
            };
            const anchorTo = actor => {
                menu.sourceActor = actor;
                if (pointer) {
                    pointer._sourceActor = actor;
                    pointer._sourceAllocation = null;
                }
            };
            restore = () => {
                restore = null;
                menu.sourceActor = original.sourceActor;
                if ('focusActor' in menu)
                    menu.focusActor = original.focusActor;
                if (pointer) {
                    pointer._sourceActor = original.pointerSource;
                    pointer._sourceAllocation = null;
                }
            };
            anchorTo(button);
            button.add_style_pseudo_class('active');
            const openId = menu.connect('open-state-changed', (_m, open) => {
                if (open)
                    return;
                menu.disconnect(openId);
                button.remove_style_pseudo_class('active');
                // Put the menu back on its real button once the closing
                // animation is over.
                restoreId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
                    restoreId = 0;
                    restore?.();
                    return GLib.SOURCE_REMOVE;
                });
            });
            menu.open();
            if (menu.isOpen) {
                source.remove_style_pseudo_class('active'); // not the original button
            } else {
                menu.disconnect(openId);
                button.remove_style_pseudo_class('active');
                restore();
            }
        };

        const click = new Clutter.ClickGesture();
        click.connect('recognize', () => {
            try {
                toggleMenu();
            } catch (e) {
                console.error(`[polarbar] mirrored "${role}" click failed: ${e.message}\n${e.stack}`);
            }
        });
        button.add_action(click);

        this._boxes[area].add_child(button.container);
        this._cleanups.push(() => {
            if (restoreId)
                GLib.source_remove(restoreId);
            restoreId = 0;
            try {
                restore?.();
                for (const [obj, id] of pairs)
                    obj.disconnect(id);
            } catch (e) {
                // the original button is already gone (its extension was disabled)
            }
            button.destroy();
        });
        return true;
    }

    destroy() {
        // Each cleanup on its own, so one failure cannot leave the rest behind.
        for (const cleanup of this._cleanups.reverse()) {
            try {
                cleanup();
            } catch (e) {
                console.error(`[polarbar] bar cleanup step failed: ${e.message}\n${e.stack}`);
            }
        }
        this._cleanups = [];
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}

/** Create an empty bar at the top of the given monitor (from getMonitors()). */
export function createSecondaryBar(monitor) {
    return new SecondaryBar(monitor);
}

// ---- notifications ------------------------------------------------------------------
// Technique from Dash to Dock / App Icons Taskbar (notificationsMonitor.js).

/**
 * Count pending notifications per app. Calls cb whenever the counts change.
 * Returns {count(appId), stop()}.
 */
export function watchNotifications(cb) {
    let counts = {};
    let handlers = []; // [object, handlerId]
    let idleId = 0;

    const clear = () => {
        for (const [obj, id] of handlers) {
            try {
                obj.disconnect(id);
            } catch (e) {
                // object already destroyed
            }
        }
        handlers = [];
    };
    const check = () => {
        clear();
        counts = {};
        for (const source of Main.messageTray.getSources()) {
            handlers.push([source, source.connect('notification-added', queue)]);
            for (const n of source.notifications ?? []) {
                const app = n.source?.app ?? n.source?._app;
                const id = app?.id ?? app?._appId;
                if (!id)
                    continue;
                handlers.push([n, n.connect('destroy', queue)]);
                counts[id] = (counts[id] ?? 0) + 1;
            }
        }
        cb();
    };
    // Wait a moment so that a just-removed notification is really gone.
    function queue() {
        if (idleId)
            return;
        idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            idleId = 0;
            try {
                check();
            } catch (e) {
                console.error(`[polarbar] notification count failed: ${e.message}\n${e.stack}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    const tray = Main.messageTray;
    const trayIds = [
        tray.connect('source-added', queue),
        tray.connect('source-removed', queue),
    ];
    queue();

    return {
        count: appId => counts[appId] ?? 0,
        stop: () => {
            if (idleId)
                GLib.source_remove(idleId);
            idleId = 0;
            trayIds.forEach(id => tray.disconnect(id));
            clear();
        },
    };
}

// ---- window previews ----------------------------------------------------------------

export function windowTitle(window) {
    return window.get_title() ?? '';
}

/** A live, scaled-down picture of a window fitting maxWidth x maxHeight, or null. */
export function windowThumbnail(window, maxWidth, maxHeight) {
    const actor = window.get_compositor_private();
    if (!actor)
        return null;
    const [w, h] = actor.get_size();
    if (!(w > 0 && h > 0))
        return null;
    const scale = Math.min(maxWidth / w, maxHeight / h, 1);
    return new Clutter.Clone({
        source: actor,
        width: Math.round(w * scale),
        height: Math.round(h * scale),
    });
}

/**
 * Put a free-floating popup on screen so that it can receive the mouse.
 * Returns a function that takes it off again (it does not destroy the actor).
 */
export function addPopup(actor) {
    Main.layoutManager.addChrome(actor);
    return () => Main.layoutManager.removeChrome(actor);
}

/** {x, y, width, height} of the monitor an actor is on. */
export function monitorAreaForActor(actor) {
    const m = Main.layoutManager.findMonitorForActor(actor) ??
        Main.layoutManager.primaryMonitor;
    return {x: m.x, y: m.y, width: m.width, height: m.height};
}
