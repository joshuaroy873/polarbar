// Hover preview: a small popup under a taskbar icon listing the app's windows
// on the current workspace, each with a live thumbnail and its title.
// Talks to GNOME only through shellAdapter.js.

import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Log from './log.js';
import * as Shell from './shellAdapter.js';

const GAP = 2; // px between the bar and the popup

export class PreviewPopup {
    /** onHoverChanged(hovering) is called when the mouse enters/leaves the popup. */
    constructor(onHoverChanged) {
        this.actor = new St.BoxLayout({
            style_class: 'polarbar-preview',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            track_hover: true,
            visible: false,
        });
        this.actor.connect('notify::hover', () => onHoverChanged(this.actor.hover));
        this._removeFromStage = Shell.addPopup(this.actor);
        this.button = null; // the AppButton being previewed
    }

    get isOpen() {
        return this.button !== null;
    }

    /** Show (or refresh) the preview for a taskbar button. cfg: the full config. */
    show(button, cfg) {
        const windows = Shell.appWindows(button.app);
        if (windows.length === 0) {
            this.hide();
            return;
        }
        this.button = button;
        this.actor.destroy_all_children();

        const thumbW = cfg.previews.thumbnailSize;
        const thumbH = Math.round(thumbW * 0.6);
        for (const window of windows) {
            const row = new St.Button({
                style_class: 'polarbar-preview-row',
                x_expand: true,
                can_focus: false,
            });
            const box = new St.BoxLayout({
                style_class: 'polarbar-preview-row-box',
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
            });
            row.set_child(box);

            const frame = new St.Bin({
                style_class: 'polarbar-preview-thumb',
                width: thumbW,
                height: thumbH,
            });
            const thumb = Log.safe('window thumbnail',
                () => Shell.windowThumbnail(window, thumbW, thumbH));
            if (thumb)
                frame.set_child(thumb);
            box.add_child(frame);

            const title = new St.Label({
                text: Shell.windowTitle(window),
                style_class: 'polarbar-preview-title',
                y_align: Clutter.ActorAlign.CENTER,
            });
            title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            box.add_child(title);

            row.connect('clicked', () => Log.safe('preview click', () => {
                this.hide();
                Shell.activateWindow(window);
            }));
            this.actor.add_child(row);
        }

        this.actor.show();
        this._place(button.actor);
    }

    _place(anchor) {
        const [ax, ay] = anchor.get_transformed_position();
        const [aw, ah] = anchor.get_transformed_size();
        const [, width] = this.actor.get_preferred_width(-1);
        const area = Shell.monitorAreaForActor(anchor);
        const x = Math.max(area.x, Math.min(
            Math.round(ax + aw / 2 - width / 2),
            area.x + area.width - width));
        this.actor.set_position(x, Math.round(ay + ah + GAP));
    }

    hide() {
        this.button = null;
        this.actor.hide();
        this.actor.destroy_all_children();
    }

    destroy() {
        this.button = null;
        this._removeFromStage();
        this.actor.destroy();
    }
}
