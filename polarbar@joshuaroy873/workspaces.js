// Workspace indicator: numbers 1..N, click to switch. No menu, no scrolling.
// One instance per bar. Talks to GNOME only through shellAdapter.js.

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Log from './log.js';
import * as Shell from './shellAdapter.js';

export class WorkspaceIndicator {
    constructor(cfg) {
        this._cfg = cfg;
        this.actor = new St.BoxLayout({
            style_class: 'polarbar-workspaces-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._buttons = [];
        this._disconnect = Shell.onWorkspacesChanged(
            () => Log.safe('workspace indicator refresh', () => this._refresh()));
        this.actor.connect('destroy', () => this._teardown());
        this._refresh();
    }

    update(cfg) {
        this._cfg = cfg;
        this._refresh();
    }

    _refresh() {
        const workspaces = Shell.getWorkspaces();

        // Rebuild the buttons only when the number of workspaces changes.
        if (workspaces.length !== this._buttons.length) {
            this.actor.destroy_all_children();
            this._buttons = workspaces.map(ws => {
                const button = new St.Button({
                    label: `${ws.index + 1}`,
                    style_class: 'polarbar-ws',
                    y_align: Clutter.ActorAlign.CENTER,
                    can_focus: false,
                });
                button.connect('clicked', () => Log.safe('workspace switch',
                    () => Shell.activateWorkspace(ws.index)));
                this.actor.add_child(button);
                return button;
            });
        }

        const emptyOpacity = Math.round(255 * this._cfg.workspaces.emptyOpacity);
        workspaces.forEach((ws, i) => {
            const button = this._buttons[i];
            if (ws.active)
                button.add_style_class_name('active');
            else
                button.remove_style_class_name('active');
            // Fade only the text of empty, inactive workspaces.
            const label = button.get_child();
            if (label)
                label.opacity = !ws.active && !ws.occupied ? emptyOpacity : 255;
        });
    }

    _teardown() {
        this._disconnect?.();
        this._disconnect = null;
        this._buttons = [];
    }

    destroy() {
        this.actor.destroy(); // triggers _teardown
    }
}
