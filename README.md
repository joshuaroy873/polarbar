# polarbar

A polybar-style top bar for GNOME Shell 51, on every monitor: workspace numbers,
a taskbar with per-workspace apps, hover previews, notification and window counts,
a bar on each monitor with a per-monitor layout, and bar styling on top of any
shell theme. Configured by one JSON file, re-applied on save.

It replaces Space Bar, App Icons Taskbar and Multi Monitor Bar with one extension.

Full documentation, including every config key:
[`polarbar@joshuaroy873/README.md`](polarbar@joshuaroy873/README.md)

## Install

```bash
git clone https://github.com/joshuaroy873/polarbar
mkdir -p ~/.local/share/gnome-shell/extensions
cp -a polarbar/polarbar@joshuaroy873 ~/.local/share/gnome-shell/extensions/
```

Log out and back in (GNOME on Wayland loads new extensions only at login), then:

```bash
gnome-extensions enable polarbar@joshuaroy873
```

`~/.config/polarbar/config.json` is created with defaults on first run.

For development, symlink the folder instead of copying it:

```bash
ln -s "$PWD/polarbar/polarbar@joshuaroy873" ~/.local/share/gnome-shell/extensions/
```

## Notes

- Written for and tested on GNOME Shell 51 only (Fedora, Wayland).
- The mirrored buttons target these extensions if present: ArcMenu, Clipboard
  Indicator, Tiling Shell, Vitals, AppIndicator support. None is required.
- Turn off other extensions that create bars on secondary monitors.

## Licence

GPL-3.0. Bundled icons and borrowed techniques are credited in
[`polarbar@joshuaroy873/icons/CREDITS.md`](polarbar@joshuaroy873/icons/CREDITS.md)
and the extension README.
