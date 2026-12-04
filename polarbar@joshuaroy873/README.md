# polarbar

A polybar-style top bar for GNOME Shell 51, on every monitor. One extension that
replaces Space Bar, App Icons Taskbar and Multi Monitor Bar.

- **Workspace indicator**: numbers 1..N, click to switch. No menu, no scrolling.
- **Taskbar**: favourites, a divider, then apps with windows on the current workspace.
- **A bar on every monitor**, with a per-monitor layout chosen automatically.
- **Styling** of the bar on top of any shell theme (tested with stock Nordic-darker-v40).
- **Bundled icons**: Adwaita battery icons and monochrome app icons, so the icon theme
  can stay stock (tested with stock Tela-nord-dark).

There is no settings window. Everything is in one file:
`~/.config/polarbar/config.json`. It is created with defaults on first run and
re-applied the moment you save it; no restart needed.

Licence: GPL-3.0 (see `LICENSE`). Icon credits: `icons/CREDITS.md`.

## Taskbar behaviour

| Action | Result |
|---|---|
| Left-click | Focus the app. One window, already focused: minimise. Several windows: each click goes to the next; after one full round they are all minimised; the next click starts again. |
| Left-click, no window on this workspace | Open a window here (even if the app runs on another workspace). |
| Middle-click | New window. |
| Shift+middle-click | Quit the app (all windows, all workspaces). |
| Right-click | Menu: Pin/Unpin (edits `taskbar.favourites` in the config), New Window, Quit. |
| Hover | Popup with the app's windows on this workspace: live thumbnail + title. Click a row to focus it. |

On each icon: a line at the top (grey = open, blue = focused), the number of windows
bottom-left (from 2 up), and the number of notifications bottom-right.

## Config reference

Colours are CSS colours: `"#2e3440"`, `"rgb(53,132,228)"`, `"rgba(255,255,255,0.3)"`,
`"transparent"`. If a value is invalid, polarbar uses the default for that one key and
logs which key is wrong. If the file is not valid JSON, all defaults are used.

### `colors`
| Key | Default | Meaning |
|---|---|---|
| `background` | `"#2e3440"` | Bar background |
| `text` | `null` | Bar text colour. `null` = leave to the shell theme |
| `highlightHover` | `null` | Button highlight on hover. `null` = shell theme |
| `highlightActive` | `null` | Button highlight when pressed/open. `null` = shell theme |
| `divider` | `"rgba(255,255,255,0.25)"` | Taskbar divider; also the preview popup border |
| `indicatorRunning` | `"rgb(204,204,204)"` | Line above an open app |
| `indicatorFocused` | `"rgb(53,132,228)"` | Line above the focused app |
| `badgeBackground` | `"#bf616a"` | Notification count pill |
| `badgeText` | `"#ffffff"` | Notification count text |
| `countBackground` | `"#5e81ac"` | Window count pill |
| `countText` | `"#ffffff"` | Window count text |

### `font`
| Key | Default | Meaning |
|---|---|---|
| `family` | `"JetBrainsMono Nerd Font"` | Bar font |
| `size` | `11` | Bar font size in pt (6 to 30) |

### `bar`
| Key | Default | Meaning |
|---|---|---|
| `edgePadding` | `6` | Gap in px at the far left/right, placed inside the edge buttons so the screen edges stay clickable |
| `squareButtons` | `true` | Square (not rounded) button highlights |
| `gnomeSlider` | `true` | GNOME's thin sliders instead of the theme's (affects all shell sliders) |

### `workspaces`
| Key | Default | Meaning |
|---|---|---|
| `margin` | `4` | Space left/right of each number, px |
| `paddingVertical` / `paddingHorizontal` | `3` / `8` | Padding inside each number, px |
| `radius` | `4` | Corner radius, px |
| `bold` | `true` | Bold numbers |
| `activeBackground` / `activeText` | `"rgba(255,255,255,0.3)"` / `"#ffffff"` | Current workspace |
| `inactiveBackground` / `inactiveText` | `"transparent"` / `"#ffffff"` | Other workspaces |
| `emptyOpacity` | `0.5` | Text opacity of workspaces with no windows (0 to 1) |

### `taskbar`
| Key | Default | Meaning |
|---|---|---|
| `iconSize` | `18` | Icon size, px |
| `iconStyle` | `"symbolic"` | `"symbolic"` (monochrome) or `"regular"` |
| `spacing` | `3` | Space between icons, px |
| `divider` | `true` | Divider between favourites and other running apps |
| `indicatorPosition` | `"top"` | `"top"` or `"bottom"` |
| `favourites` | 5 apps | List of `.desktop` IDs, always shown. Independent of GNOME's favourites |

Symbolic icons are looked up in this order: `icons/apps/<icon-name>-symbolic.svg` in
the extension folder, then `<icon-name>-symbolic` in the icon theme, then the app's
regular icon. To add your own, drop an SVG into `icons/apps/`; `<icon-name>` is the
`Icon=` value of the app's `.desktop` file.

### `previews`
| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Hover previews on/off |
| `thumbnailSize` | `160` | Thumbnail width, px (height is 60% of it) |

### `badges`
| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Notification counts on/off |
| `radius` | `6` | Corner radius of both pills, px |
| `fontSize` | `6` | Text size of both pills, pt |

### `layout`: what each monitor's bar shows

Each entry is a rule name with three lists, `left`, `center`, `right`:

```json
"layout": {
  "primary":   { "left": ["arcmenu", "workspaces", "taskbar"], "center": ["clock"],
                 "right": ["tray", "vitals", "clipboard", "tiling", "system"] },
  "secondary": { "left": ["arcmenu", "workspaces", "taskbar"], "center": ["clock"],
                 "right": ["tray", "clipboard", "tiling", "system"] }
}
```

Items: `workspaces`, `taskbar` (polarbar's own), `clock`, `system` (GNOME's, a fresh
copy per bar), and `arcmenu`, `clipboard`, `tiling`, `vitals`, `tray` (live copies of
other extensions' buttons). Leave an item out to hide it on that monitor. By default
Vitals is shown on the primary monitor only.

Copied buttons that sit next to each other appear in the same order as on the primary
bar, whatever order the list gives them.

**Which rule a monitor gets.** For every connected monitor the first match wins:

1. the exact screen: `"VENDOR:MODEL:SERIAL"`
2. the screen model: `"VENDOR:MODEL"`
3. orientation: `"portrait"` or `"landscape"`
4. connector: `"DP-5"`, `"eDP-1"`
5. `"primary"` or `"secondary"` (these two always exist)

So one file works at several desks without switching anything: for example, a
`"portrait"` rule applies to any rotated screen, wherever it is plugged in.
`~/.config/polarbar/monitors.txt` lists the monitors currently connected, the exact
names you can use as rule names, and which rule each one is using. It is rewritten on
every plug/unplug.

Limits:
- On the primary monitor the bar is GNOME's own. The layout places only `workspaces`
  and `taskbar` there; the clock, system menu and other extensions' buttons stay where
  GNOME and those extensions put them.
- Copied buttons open their menu on a normal click only.
- Quick-settings toggles added by other extensions (e.g. Caffeine) appear only in the
  primary bar's system menu.
- If a bar's contents are wider than the screen, they overlap rather than shrink.

## Lock screen

polarbar stays loaded while the screen is locked (`"session-modes"` in
`metadata.json` includes `unlock-dialog`), for one reason: so the lock screen's
battery icon is the Adwaita one too. While locked, only the battery-icon feature runs.
The bars, taskbar, previews and polarbar's styling are removed on lock and rebuilt on
unlock, so nothing from your session is visible or clickable on the lock screen.
The log shows `screen locked: ...` and `session active: ...` at each change.

## Debugging

```bash
journalctl --user -f | grep -i polarbar      # live log
journalctl --user -b | grep -i polarbar      # since login
```

Every message starts with `[polarbar]`. Each feature starts and stops on its own: if
one fails you get one `... failed` line with the reason, and the rest keeps working.
Config problems are logged with the name of the wrong key.

On Wayland, GNOME loads extension code only at login. After editing any `.js` file,
log out and back in. Editing `config.json` never needs that.

```bash
gnome-extensions disable polarbar@joshuaroy873   # turn off; everything it added is removed
gnome-extensions enable  polarbar@joshuaroy873
```

## After a GNOME update

All code that touches GNOME Shell internals is in **`shellAdapter.js`**; that is the
file to fix. The other files only call functions from it.

1. Add the new version to `"shell-version"` in `metadata.json`.
2. Log in and read the log. A broken feature names itself and the failing function.
3. Likely places, all in `shellAdapter.js`:
   - battery icons: `hookBatteryIcon` / `powerToggleOf` (private fields `_system`,
     `_systemItem`, `powerToggle` of the system menu)
   - bars on other monitors: `SecondaryBar` (`DateMenuButton`, the quick-settings
     constructor, `Main.layoutManager.addChrome`)
   - copied buttons: `addMirror` (popup menu fields `sourceActor`, `_boxPointer`)
     and `MIRROR_ROLES` (the names other extensions register their buttons under)
   - monitors: `getMonitors` (`Meta.MonitorManager`)
   - notification counts: `watchNotifications` (`Main.messageTray`)

## Files

| File | Role |
|---|---|
| `extension.js` | Entry point; starts/stops the features |
| `shellAdapter.js` | The only file touching GNOME Shell internals |
| `config.js` | Defaults, validation, file watching, monitor rules |
| `style.js` | Generates the CSS from the config (written to `~/.cache/polarbar/generated.css`) |
| `bars.js` | Builds every monitor's bar from `layout` |
| `workspaces.js`, `taskbar.js`, `preview.js` | The widgets |
| `icons/battery/`, `icons/apps/` | Bundled icons |

## Credits

Techniques adapted from App Icons Taskbar and Dash to Panel (fresh clock and system
menu per bar), Multi Monitor Bar (copying other extensions' buttons), Dash to Dock
(notification counts), and the look of Space Bar's workspace labels. All GPL-2.0-or-later.
