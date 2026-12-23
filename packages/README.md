# Router packages

Every subfolder with a `paket.conf` becomes a signed OpenWrt package (`.apk`, apk-tools 3, OpenWrt 25.12).
The packages only contain scripts, configuration and LuCI pages – nothing is compiled.

| Folder | Package | Purpose |
|---|---|---|
| `phantom-rights/` | `phantom-rights` | rpcd permissions the app needs |
| `phantom-agent/` | `phantom-agent` | daily limit and usage counter (master) |
| `phantom-bandwidth/` | `phantom-bandwidth` | speed limit and live speed per device (master) |
| `phantom-sync/` | `luci-app-phantom-sync` | static leases and host names from the master to the other routers |
| `phantom-wlan/` | `luci-app-phantom-wlan` | Wi‑Fi networks from the master to the other routers (uses Sync) |
| `phantom-mesh/` | `luci-app-phantom-mesh` | wireless link (WDS) with VLAN trunk for routers without a cable |
| `phantom-theme/` | `luci-theme-phantom` | LuCI theme in the app's design |

## Layout of a package

```
paket.conf   NAME, TITLE, VERSION, RELEASE, DESCRIPTION, DEPENDS, CONFFILES, KEEP, LICENSE
files/       files exactly as they end up on the router
scripts/     optional: post-install, post-upgrade, pre-deinstall, post-deinstall
```

New version: raise `VERSION` (or `RELEASE` for small fixes) in `paket.conf`.

## Build

```sh
cd packages
docker compose up
```

`build.sh` runs inside the OpenWrt SDK container (only for its apk-tools 3). On the first run it creates
your own signing key in `keys/` – never share that folder. Results:

- `out/<name>-<version>-r<release>.apk` and `out/index.json`
- the packages the app ships are copied to `../app/www/agent/` (`<name>.apk`, `<name>.ver`, `phantom-router.pem`) when their version changed

## Firmware updates

LuCI's Attended Sysupgrade builds the new image with every installed package. The update server does not know
these packages, so the update would fail. `build.sh` therefore adds the following to every package:

- After installing, the package detaches itself from the package manager. Its files stay on the router.
- `/lib/upgrade/keep.d/phantom-<name>` lists all its files, so they survive every firmware update.
- `/usr/share/phantom/pkg/<name>/` holds `version`, `title`, `files`, `uninstall`, `detach` and, if needed, `requires`. The apps read the version there and remove the package with `uninstall`.
- Dependencies on other Phantom packages are checked by the package itself while installing. Official dependencies are written to `/etc/apk/world`, so the package manager keeps them.
- Updating a detached package removes its old files first (settings in `CONFFILES` stay) and runs `post-upgrade`.

Nothing has to be done for this in the package folders.

## Licenses

The packages are GPL-3.0-or-later, except `phantom-theme`: it is based on `luci-theme-bootstrap` and is
Apache-2.0 (notices in its templates). Its fonts (Sora, JetBrains Mono) are under the SIL Open Font License,
see `phantom-theme/files/www/luci-static/phantom/fonts/`. The CSS contains Tailwind CSS (MIT).
