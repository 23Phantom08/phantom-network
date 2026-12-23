# phantom-rights

Router permissions for the Phantom Network app, as a tiny package.

Stock OpenWrt does not allow every ubus call and file read for `root` over the RPC interface the app uses
(for example the Wi‑Fi client list, the ARP table and the temperature). This package only adds one rpcd ACL file,
`/usr/share/rpcd/acl.d/phantom-rights.json`. It survives firmware updates with "keep settings" (see `../README.md`).
Nothing else is installed or changed.

The app installs it on all routers with one tap (More → Router packages) and removes it again
from the same page. It can coexist with a `root.json` that was added by hand via SSH.
