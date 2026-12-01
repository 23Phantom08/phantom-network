# phantom-bandwidth

Speed limit and live speed per device for the Phantom Network app. Runs on the master router only.
Needs only packages OpenWrt 25.12 already ships (ucode, rpcd-mod-ucode, nftables).

The app installs the package by itself (More → Router packages → Bandwidth). Without it,
the app simply hides limits and live speed. This folder holds its source.

## What it does

- limits download and upload per device (MAC) with nftables in its own table `inet phantom_bw` –
  this also works for devices behind access points or mesh routers, as all traffic passes the master
- counts the traffic per device, so the app shows each device's speed live (every 2 seconds)
- shows and switches flow offloading: with offloading on, traffic bypasses the firewall,
  so limits and live speed have no effect
- follows address changes of devices (DHCP, IPv6) by itself; the WAN side is left out
- LuCI page under Services → Phantom Bandwidth (English and German)

## Contents

| File | Purpose |
|---|---|
| `files/usr/sbin/phantom-bandwidth` | builds the nftables table, measures, `apply` / `watch` / `clear` / `status` / `stats` |
| `files/etc/init.d/phantom-bandwidth` | service (procd), keeps the table up to date |
| `files/etc/config/phantom_bandwidth` | settings and the limited devices |
| `files/usr/share/rpcd/ucode/phantom_bandwidth.uc` | ubus object for the app and LuCI (`status`, `stats`, `set`, `remove`, `setup`) |
| `files/usr/share/rpcd/acl.d/phantom-bandwidth.json` | permissions |
| `files/www/luci-static/resources/view/phantom-bandwidth/main.js` | LuCI page |
| `po/de.po` | German texts (compiled to `files/usr/lib/lua/luci/i18n/phantom-bandwidth.de.lmo`) |
| `scripts/*` | install / upgrade / remove hooks |
| `paket.conf` | name, version, dependencies |
| `build.sh` | builds and signs `out/phantom-bandwidth.apk` |

## Command line

```sh
phantom-bandwidth status                     # JSON: running, offloading, limited devices
uci set phantom_bandwidth.tv=device
uci set phantom_bandwidth.tv.mac='aa:bb:cc:dd:ee:ff'
uci set phantom_bandwidth.tv.down='5000'     # kbit/s, 0 = unlimited
uci set phantom_bandwidth.tv.up='1000'
uci set phantom_bandwidth.tv.enabled='1'
uci commit phantom_bandwidth
/etc/init.d/phantom-bandwidth reload         # or wait – the service picks it up within 15 s
```
