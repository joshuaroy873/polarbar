# Bundled icons

## `battery/`
Charging battery icons (`battery-level-*-charging-symbolic.svg`,
`battery-level-100-charged-symbolic.svg`) copied unmodified from the GNOME
Adwaita icon theme (`/usr/share/icons/Adwaita/symbolic/status/`).
Licence: CC-BY-SA 3.0 / LGPL-3.0, see the adwaita-icon-theme project.

## `apps/`
Monochrome application icons from the MoreWaita project
(https://github.com/somepaulo/MoreWaita), licensed GPL-3.0.

`java-25-openjdk-symbolic.svg` is MoreWaita's `java-openjdk-symbolic.svg` under
the icon name this system uses.

Three brand icons come from Simple Icons (https://simpleicons.org, CC0-1.0),
renamed to the apps' icon names; the logos remain trademarks of their owners:
`nordvpn-gui-symbolic.svg` (NordVPN), `cisco-secure-client-symbolic.svg` (Cisco),
`org.fedoraproject.MediaWriter-symbolic.svg` (Fedora).

To add your own: drop `<icon-name>-symbolic.svg` into `apps/`, where
`<icon-name>` is the `Icon=` value in the app's .desktop file.
