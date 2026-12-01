#!/bin/sh
# Builds phantom-bandwidth.apk and signs it with your own key.
#   ./build.sh [path/to/apk] [path/to/app/www]
# With the second path, package, version file and public key are copied straight into the app
# (www/agent/phantom-bandwidth.apk, .ver and phantom-router.pem).
# apk = apk-tools 3 with "mkpkg" (e.g. from the OpenWrt Image Builder: staging_dir/host/bin/apk)
# Keys live in keys/ – if they are missing, a new pair is created once.
# German LuCI texts: po/de.po → files/usr/lib/lua/luci/i18n/phantom-bandwidth.de.lmo (po2lmo from luci-base).
set -e
WWW="${2:+$(cd "$2" && pwd)}"
cd "$(dirname "$0")"
APK="${1:-apk}"
NAME=phantom-bandwidth
. ./paket.conf
VER="$VERSION-r$RELEASE"

mkdir -p keys out
if [ ! -f keys/phantom-router.key ]; then
	openssl ecparam -name prime256v1 -genkey -noout -out keys/phantom-router.key
	openssl ec -in keys/phantom-router.key -pubout -out keys/phantom-router.pem
fi

rm -rf out/root && cp -a files out/root
find out/root -type d -exec chmod 755 {} +
find out/root -type f -exec chmod 644 {} +
chmod 755 out/root/usr/sbin/phantom-bandwidth out/root/etc/init.d/phantom-bandwidth
mkdir -p out/root/lib/apk/packages
(cd out/root && find . -type f,l ! -path './lib/apk/packages/*' -printf "/%P\n" | sort > lib/apk/packages/$NAME.list)
echo "$CONFFILES" > out/root/lib/apk/packages/$NAME.conffiles

"$APK" mkpkg \
	--info "name:$NAME" \
	--info "version:$VER" \
	--info "description:$DESCRIPTION" \
	--info "arch:noarch" \
	--info "license:GPL-3.0-or-later" \
	--info "origin:$NAME" \
	--info "depends:$DEPENDS" \
	--script "post-install:scripts/post-install" \
	--script "post-upgrade:scripts/post-upgrade" \
	--script "pre-deinstall:scripts/pre-deinstall" \
	--script "post-deinstall:scripts/post-deinstall" \
	--files out/root \
	--output "out/$NAME.apk"

"$APK" adbsign --allow-untrusted --sign-key keys/phantom-router.key "out/$NAME.apk"
rm -rf out/root
echo "done: out/$NAME.apk ($VER)"

if [ -n "$WWW" ]; then
	mkdir -p "$WWW/agent"
	cp "out/$NAME.apk" "$WWW/agent/$NAME.apk"
	cp keys/phantom-router.pem "$WWW/agent/phantom-router.pem"
	printf '%s' "$VER" > "$WWW/agent/$NAME.ver"
	echo "copied into the app: $WWW/agent/"
fi
