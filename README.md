# Phantom Network

Android app for home networks with one main OpenWrt router and any number of additional OpenWrt access points – devices, family profiles with pauses, schedules and daily limits, data usage, Wi‑Fi, VPN and firewall. Local only, no cloud.

The app works on top of an existing setup: it does not set up routers, access points or the mesh itself – that stays in LuCI.

The app talks directly to your routers through the same interface the OpenWrt web interface (LuCI) uses: ubus JSON‑RPC via `rpcd`. There is no server, no account and no analytics. The UI is available in German and English.

> Built and tested on Cudy routers (WR3000E / WR3000P) running OpenWrt 25.12 – one router as master, the others as mesh access points. Other OpenWrt routers should work as long as they run OpenWrt 25.12 with LuCI.

![Overview, devices, family profile and network with all routers](docs/screenshots/preview-1.png)

![Wi-Fi channels, firewall, router packages and custom pause time](docs/screenshots/preview-2.png)

![Data usage per device, recent months, all devices and top users](docs/screenshots/preview-3.png)

## Features

- **Overview** – internet status, devices online, today's data usage, recent events
- **Devices** – grouped by network (any number of networks and VLANs, each with its own tile and color); rename, set the device type, pause internet (30 min, 1 h, until 7 am or any custom duration / time of day), prioritize, fixed IP, data per day and month
- **Bandwidth** (optional package) – live download/upload speed of every device, per family profile and for the whole network; limit the speed of single devices (own values in Mbit/s), also behind access points; shows and switches flow offloading
- **Data usage** – per device and for all devices: total this month, change per day vs. last month, average per day, peak day and projection to month end; the last 10 days with the exact value on every bar, recent months with average line, top users of the month
- **Family** – group devices into profiles; pause a whole profile, bedtime/homework schedules, daily time limit with weekend limit and one‑tap bonus time
- **Network** – map of all routers with their connected devices, Wi‑Fi networks on all routers, guest Wi‑Fi with QR code and timer, night mode, speed test, ping/traceroute, Wi‑Fi channel scan and channel suggestion for 2.4 GHz (radios carrying a mesh link are left alone)
- **Firewall** – read‑only view of port forwards, rules and zones
- **Routers** – system info, ports, storage (internal and USB with usage, warning when almost full), firmware update check (newer release in the same OpenWrt branch), backups to a folder of your choice, restart
- **Router packages** – overview of all app packages with status and “update all”; install, update or remove every package per router (permissions, daily limit counter, bandwidth, Sync, Wi‑Fi, wireless link and LuCI theme), no SSH needed. The packages never block a firmware update through LuCI (Attended Sysupgrade)
- **Device log** – connections, roaming between routers and bands, new devices and IP assignments from all routers
- **VPN** – WireGuard server on the master: create phone access with QR code, switch the tunnel on this phone
- **Notifications** – background check about every 15 minutes (over plain HTTP only on Wi‑Fi, LAN or VPN, never over mobile data): new devices, errors, routers offline, firmware updates, daily limit reached (with “+30 min” action)
- **Security** – HTTP by default (works on every OpenWrt router), optional HTTPS per router with certificate pinning on first use, optional app login with password and fingerprint

## Installation

1. Download the latest `PhantomNetwork-*.apk` from [Releases](../../releases).
2. Open it on your Android phone and allow installing apps from this source.
3. Start the app – it finds the master router on your Wi‑Fi by itself; sign in with the router's root password.

## How it works

| Part | Where it runs | What it does |
|---|---|---|
| `app/` | Android phone | Capacitor app (plain HTML/CSS/JS, no framework) plus a small native plugin for HTTPS pinning, notifications, fingerprint and backups |
| `packages/phantom-rights/` | every router | `phantom-rights` package: only the rpcd permission file the app needs |
| `packages/phantom-agent/` | master router | optional `phantom-agent` package (ucode service): counts usage time and data per device for daily limits and usage statistics, and cuts running connections when a device gets blocked |
| `packages/phantom-bandwidth/` | master router | optional `phantom-bandwidth` package (nftables + ucode): speed limit and live speed per device, with its own LuCI page (Services → Phantom Bandwidth) |
| `packages/phantom-sync/` | every router | optional `luci-app-phantom-sync`: static leases and host names are kept on the master only, the other routers take them over (Services → Phantom Sync) |
| `packages/phantom-wlan/` | every router | optional `luci-app-phantom-wlan` (needs Sync): Wi‑Fi networks are set up on the master only, the other routers add missing ones and take over password and on/off (Services → Phantom WLAN) |
| `packages/phantom-mesh/` | routers without a cable | optional `luci-app-phantom-mesh`: wireless link (WDS) with VLAN trunk for a router that cannot be wired (Services → Phantom Mesh) |
| `packages/phantom-theme/` | any router | optional `luci-theme-phantom`: LuCI theme in the app's design (dark/light) |

Profiles, pauses, schedules and limits are stored as normal firewall rules in the router's UCI configuration, so every phone with the app sees the same state. The agent package ships inside the app and is installed with one tap (Family → profile → set up daily limit).

### Router requirements

- OpenWrt 25.12 with LuCI (`rpcd`, `uhttpd`); `luci-ssl` for HTTPS
- The app signs in as `root`. On stock OpenWrt some ubus calls are not allowed for `root` over RPC. The app installs the small `phantom-rights` package (one ACL file) on every router with one tap (More → Router packages) – no SSH needed. For routers without a package manager there is an equivalent SSH snippet.
- Optional: the `phantom-agent` package on the master (installed from within the app) for daily limits and usage statistics. It also cuts running connections when a device gets paused – without it, a pause only affects new connections.
- Optional: the `phantom-bandwidth` package on the master (More → Router packages) for speed limits and live speed. Flow offloading has to be off for it to work – the app shows the state and switches it with one tap.
- Firmware updates through LuCI (Attended Sysupgrade) keep working: the update server does not know these packages, so each one detaches itself from the package manager right after installing. Its files stay and are kept across firmware updates (`/lib/upgrade/keep.d`). Packages installed with an older app version show up as “Update” under More → Router packages.

## Project layout

```
docs/screenshots/   screenshots for this README (demo data)
app/                Capacitor project
  www/              the app itself (index.html, js/, css/, fonts, agent package)
  android/          Android project incl. native plugin (de.phantomnetwork.app)
packages/           router packages (one folder each) and their build script, see packages/README.md
build.sh            APK build script (runs inside the container)
docker-compose.yml  build container
```

Code comments are mostly in German.

## Privacy

The app only talks to your own routers, the router in front of them (UPnP status, home network only) and `downloads.openwrt.org` (public list of OpenWrt versions for the update check). Router passwords are stored encrypted in the Android keystore.

## Disclaimer

Private, non‑commercial project, provided without warranty. OpenWrt is a trademark of the OpenWrt project; Cudy and FRITZ!Box are trademarks of their respective owners. This project is not affiliated with them.

## Support

Phantom Network is a free hobby project. If it is useful to you, you can buy me a coffee via [PayPal](https://paypal.me/23Phantom08) – thank you!

## License

Copyright © 2026 Phantom

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [`LICENSE`](LICENSE).

Third‑party components (Capacitor, AndroidX, qrcode‑generator, Sora and JetBrains Mono fonts, …) keep their own licenses; they are listed in the app under About → Open source licenses.

Contact: phantoms.fritzbox@gmail.com
