#!/bin/bash
# Phantom router packages – builds every subfolder with a paket.conf into a signed .apk
# (runs inside the container, see docker-compose.yml). Result: out/<name>-<version>-r<release>.apk + out/index.json
# Only for packages made of scripts, configuration and LuCI pages (nothing to compile).
#
# Firmware updates (LuCI “Attended Sysupgrade”) build the new image with all installed packages.
# The update server does not know these packages, so the update would fail. That is why every
# Phantom package detaches itself from the package manager after installing: the files stay, and an
# entry in /lib/upgrade/keep.d keeps them across every firmware update.
# For this, each package has /usr/share/phantom/pkg/<name>/: version, files, uninstall, detach.
set -euo pipefail
W=/work
APK=$(ls /builder/staging_dir/host/bin/apk 2>/dev/null || command -v apk || true)
[ -x "$APK" ] || { echo "ERROR: apk (apk-tools 3) not found"; exit 1; }
echo "apk: $($APK --version)"
command -v openssl >/dev/null || { apt-get update -qq && apt-get install -y -qq openssl >/dev/null; }

# ---------- own signing key (created once; never share keys/) ----------
mkdir -p $W/keys $W/out
if [ ! -f $W/keys/phantom-router.key ]; then
	echo "Creating your own router package key (once)"
	openssl ecparam -name prime256v1 -genkey -noout -out $W/keys/phantom-router.key
	openssl ec -in $W/keys/phantom-router.key -pubout -out $W/keys/phantom-router.pem 2>/dev/null
	chmod 600 $W/keys/phantom-router.key
fi

json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
# body of a script without the shebang (embedded into the Phantom scripts)
body() { [ -f "$1" ] && sed '1{/^#!/d}' "$1" || true; }

INDEX='['
SEP=''
FAIL=0
for d in $W/*/; do
	[ -f "$d/paket.conf" ] || continue
	NAME='' TITLE='' VERSION='' RELEASE=1 DESCRIPTION='' DEPENDS='' CONFFILES='' KEEP='' LICENSE='GPL-3.0-or-later'
	# shellcheck disable=SC1091
	. "$d/paket.conf"
	echo; echo "=== $NAME $VERSION-r$RELEASE ==="
	case "$NAME" in ''|*[!a-z0-9._-]*) echo "ERROR: invalid NAME in $d"; FAIL=1; continue ;; esac
	case "$VERSION" in ''|*[!0-9.]*) echo "ERROR: VERSION may only contain digits and dots"; FAIL=1; continue ;; esac
	[ -d "$d/files" ] || { echo "ERROR: files/ is missing"; FAIL=1; continue; }

	# Dependencies: official packages stay real dependencies; Phantom packages are no longer in the
	# package manager after installing → they are checked by the package itself while installing
	DEPS='' PHDEPS=''
	for x in $DEPENDS; do
		case "$x" in *phantom*) PHDEPS="$PHDEPS ${x%%[<>=]*}" ;; *) DEPS="$DEPS $x" ;; esac
	done
	DEPS=${DEPS# }; PHDEPS=${PHDEPS# }
	WORLD=''; for x in $DEPS; do WORLD="$WORLD ${x%%[<>=]*}"; done; WORLD=${WORLD# }
	INITS=''; [ -d "$d/files/etc/init.d" ] && INITS=$(cd "$d/files/etc/init.d" && ls 2>/dev/null | tr '\n' ' ')
	INITS=${INITS% }

	T=$(mktemp -d)
	S=$(mktemp -d)
	cp -a "$d/files/." "$T/"
	M=/usr/share/phantom/pkg/$NAME
	mkdir -p "$T$M" "$T/lib/upgrade/keep.d" "$T/usr/share/rpcd/acl.d"
	printf '%s\n' "$VERSION-r$RELEASE" > "$T$M/version"
	printf '%s\n' "${TITLE:-$NAME}" > "$T$M/title"

	# --- list for firmware updates: all files + autostart links + extras (KEEP) ---
	{
		echo "/lib/upgrade/keep.d/phantom-$NAME"
		for i in $INITS; do echo "/etc/rc.d/*$i"; done
		for k in $KEEP; do echo "$k"; done
	} > "$T/lib/upgrade/keep.d/phantom-$NAME"

	# --- permissions: the Phantom apps may read versions and start the removal ---
	cat > "$T/usr/share/rpcd/acl.d/phantom-pkg-$NAME.json" <<-EOF
	{
		"phantom-pkg-$NAME": {
			"description": "Phantom: $NAME lesen und entfernen (ohne Paketverwaltung)",
			"read": {
				"file": {
					"/usr/share/phantom/pkg": [ "list" ],
					"/usr/share/phantom/pkg/*": [ "list", "read" ]
				}
			},
			"write": {
				"file": {
					"$M/uninstall": [ "exec" ]
				}
			}
		}
	}
	EOF

	# --- detach: detach the package from the package manager, files stay (runs after installing) ---
	cat > "$T$M/detach" <<-EOF
	#!/bin/sh
	# Phantom: $NAME von der Paketverwaltung loesen – die Dateien bleiben, Firmware-Updates laufen durch
	N=$NAME; M=$M
	[ -f /lib/apk/packages/\$N.list ] || exit 0
	# warten, bis die laufende Installation fertig ist
	i=0; while pidof apk >/dev/null 2>&1 && [ \$i -lt 180 ]; do sleep 1; i=\$((i+1)); done
	pidof apk >/dev/null 2>&1 && exit 1
	# offizielle Abhaengigkeiten fest eintragen, sonst entfernt die Paketverwaltung sie mit
	for x in $WORLD; do grep -qx "\$x" /etc/apk/world 2>/dev/null || echo "\$x" >> /etc/apk/world; done
	L=\$(sed 's#^/##' \$M/files)
	cd / && tar -cf /tmp/phantom-\$N.tar \$L 2>/dev/null || { rm -f /tmp/phantom-\$N.tar; exit 1; }
	touch /tmp/phantom-detach-\$N
	apk del \$N >/dev/null 2>&1
	tar -xf /tmp/phantom-\$N.tar -C /
	rm -f /tmp/phantom-\$N.tar /tmp/phantom-detach-\$N
	for c in $CONFFILES; do rm -f "\$c.apk-new"; done
	# Phantom-Pakete, von denen dieses abhing und die noch in der Paketverwaltung stehen, ebenfalls loesen
	for p in $PHDEPS; do [ -f /lib/apk/packages/\$p.list ] && [ -f /usr/share/phantom/pkg/\$p/detach ] && sh /usr/share/phantom/pkg/\$p/detach; done
	rm -f /tmp/luci-indexcache* 2>/dev/null; rm -rf /tmp/luci-modulecache 2>/dev/null
	/etc/init.d/rpcd reload >/dev/null 2>&1
	exit 0
	EOF

	# --- uninstall: remove without the package manager (from the apps) ---
	{
		cat <<-EOF
		#!/bin/sh
		# Phantom: $NAME entfernen
		N=$NAME; M=$M; C="$CONFFILES"
		# noch als Paket installiert → ueber die Paketverwaltung
		if [ -f /lib/apk/packages/\$N.list ]; then apk del \$N; exit \$?; fi
		[ -f \$M/files ] || { echo "\$N ist nicht installiert"; exit 1; }
		for p in \$(ls /usr/share/phantom/pkg 2>/dev/null); do
			[ -f /usr/share/phantom/pkg/\$p/requires ] && grep -qx "\$N" /usr/share/phantom/pkg/\$p/requires && { echo "Wird noch gebraucht von \$p – zuerst \$p entfernen"; exit 1; }
		done
		(
		:
		EOF
		body "$d/scripts/pre-deinstall"
		echo ')'
		for i in $INITS; do echo "/etc/init.d/$i stop >/dev/null 2>&1; /etc/init.d/$i disable >/dev/null 2>&1"; done
		cat <<-'EOF'
		cp $M/files /tmp/phantom-files-$N
		# Einstellungen bleiben wie beim Entfernen ueber die Paketverwaltung erhalten
		while read -r f; do case " $C " in *" $f "*) continue ;; esac; rm -f "$f"; done < /tmp/phantom-files-$N
		rm -f /tmp/phantom-files-$N
		rm -rf $M
		rmdir /usr/share/phantom/pkg /usr/share/phantom 2>/dev/null
		(
		:
		EOF
		body "$d/scripts/post-deinstall"
		cat <<-'EOF'
		)
		rm -f /tmp/luci-indexcache* 2>/dev/null; rm -rf /tmp/luci-modulecache 2>/dev/null
		( sleep 2; /etc/init.d/rpcd reload ) </dev/null >/dev/null 2>&1 &
		exit 0
		EOF
	} > "$T$M/uninstall"
	[ -n "$PHDEPS" ] && printf '%s\n' $PHDEPS > "$T$M/requires"

	# file list (without package manager data) – also part of the update list
	(cd "$T" && find . -type f,l ! -path './lib/apk/packages/*' -printf "/%P\n" | sort > "$S.files")
	mv "$S.files" "$T$M/files"
	echo "$M/files" >> "$T$M/files"
	sort -o "$T$M/files" "$T$M/files"
	cat "$T$M/files" >> "$T/lib/upgrade/keep.d/phantom-$NAME"
	sort -u -o "$T/lib/upgrade/keep.d/phantom-$NAME" "$T/lib/upgrade/keep.d/phantom-$NAME"

	# set modes independent of the host folder: scripts (#!) executable, the rest readable
	find "$T" -type d -exec chmod 755 {} +
	find "$T" -type f -exec chmod 644 {} +
	find "$T" -type f -print0 | while IFS= read -r -d '' f; do if [ "$(head -c2 "$f" | tr -d '\000')" = '#!' ]; then chmod 755 "$f"; fi; done
	mkdir -p "$T/lib/apk/packages"
	(cd "$T" && find . -type f,l ! -path './lib/apk/packages/*' -printf "/%P\n" | sort > "lib/apk/packages/$NAME.list")
	for c in $CONFFILES; do echo "$c"; done > "$T/lib/apk/packages/$NAME.conffiles"
	[ -s "$T/lib/apk/packages/$NAME.conffiles" ] || rm -f "$T/lib/apk/packages/$NAME.conffiles"

	# --- package scripts: the package's own scripts embedded, plus detaching from the package manager ---
	# before installing: report missing Phantom dependencies; clear away an old, detached version
	{
		echo '#!/bin/sh'
		echo '[ -n "$IPKG_INSTROOT" ] && exit 0'
		for p in $PHDEPS; do
			echo "[ -f /usr/share/phantom/pkg/$p/version ] || [ -f /lib/apk/packages/$p.list ] || { echo \"Zuerst $p installieren\"; exit 1; }"
		done
		cat <<-EOF
		M=$M
		if [ -f \$M/files ]; then
			touch /tmp/phantom-upgrade-$NAME
			while read -r f; do case " $CONFFILES " in *" \$f "*) continue ;; esac; rm -f "\$f"; done < \$M/files
		fi
		exit 0
		EOF
	} > "$S/pre-install"
	# after installing: update of a detached version → post-upgrade, otherwise post-install; then detach
	{
		echo '#!/bin/sh'
		cat <<-EOF
		if [ -z "\$IPKG_INSTROOT" ]; then
			cp $M/detach /tmp/phantom-detach-$NAME.sh 2>/dev/null && ( sh /tmp/phantom-detach-$NAME.sh; rm -f /tmp/phantom-detach-$NAME.sh ) </dev/null >/dev/null 2>&1 200>&- &
		fi
		if [ -f /tmp/phantom-upgrade-$NAME ]; then
			rm -f /tmp/phantom-upgrade-$NAME
			(
			:
		EOF
		if [ -f "$d/scripts/post-upgrade" ]; then body "$d/scripts/post-upgrade"; else body "$d/scripts/post-install"; fi
		echo '	)'
		echo '	exit 0'
		echo 'fi'
		echo '('; echo ':'
		body "$d/scripts/post-install"
		echo ')'
		echo 'exit 0'
	} > "$S/post-install"
	# update while the package is still in the package manager (old installations)
	{
		echo '#!/bin/sh'
		cat <<-EOF
		if [ -z "\$IPKG_INSTROOT" ]; then
			cp $M/detach /tmp/phantom-detach-$NAME.sh 2>/dev/null && ( sh /tmp/phantom-detach-$NAME.sh; rm -f /tmp/phantom-detach-$NAME.sh ) </dev/null >/dev/null 2>&1 200>&- &
		fi
		EOF
		echo '('; echo ':'
		if [ -f "$d/scripts/post-upgrade" ]; then body "$d/scripts/post-upgrade"; else body "$d/scripts/post-install"; fi
		echo ')'
		echo 'exit 0'
	} > "$S/post-upgrade"
	# removal through the package manager: switch nothing off while detaching
	for s in pre-deinstall post-deinstall; do
		{
			echo '#!/bin/sh'
			echo "[ -e /tmp/phantom-detach-$NAME ] && exit 0"
			echo '('; echo ':'
			body "$d/scripts/$s"
			echo ')'
			echo 'exit 0'
		} > "$S/$s"
	done
	args=()
	BAD=0
	for s in pre-install post-install post-upgrade pre-deinstall post-deinstall; do
		bash -n "$S/$s" || { echo "ERROR: script $s of $NAME is invalid"; BAD=1; }
		args+=( --script "$s:$S/$s" )
	done
	for s in detach uninstall; do bash -n "$T$M/$s" || { echo "ERROR: $s of $NAME is invalid"; BAD=1; }; done
	if [ $BAD = 1 ]; then echo "ERROR: $NAME not built – the old package stays"; rm -rf "$T" "$S" "$S.files"; FAIL=1; continue; fi

	OUT="$W/out/$NAME-$VERSION-r$RELEASE.apk"
	# build completely first, then replace the old package – an error keeps the old one and does not stop the others
	NEW="$T.apk"
	if "$APK" mkpkg \
		--info "name:$NAME" \
		--info "version:$VERSION-r$RELEASE" \
		--info "description:$DESCRIPTION" \
		--info "arch:noarch" \
		--info "license:$LICENSE" \
		--info "origin:$NAME" \
		--info "depends:$DEPS" \
		"${args[@]}" \
		--files "$T" \
		--output "$NEW" \
		&& "$APK" adbsign --allow-untrusted --sign-key $W/keys/phantom-router.key "$NEW"; then
		rm -f "$W/out/$NAME"-[0-9]*.apk
		mv "$NEW" "$OUT"
		rm -rf "$T" "$S"
	else
		echo "ERROR: $NAME could not be built – the old package stays"
		rm -rf "$T" "$S" "$NEW"; FAIL=1; continue
	fi
	chmod 644 "$OUT"
	SIZE=$(stat -c %s "$OUT")
	INDEX="$INDEX$SEP{\"file\":\"$(basename "$OUT")\",\"name\":\"$NAME\",\"title\":\"$(json "${TITLE:-$NAME}")\",\"version\":\"$VERSION\",\"release\":$RELEASE,\"description\":\"$(json "$DESCRIPTION")\",\"size\":$SIZE}"
	SEP=','
	echo "OK: $(basename "$OUT") ($SIZE Bytes)"
done
printf '%s]\n' "$INDEX" > $W/out/index.json
# packages shipped inside the Phantom Network app (Router packages): copied only when the version changed
if [ -d /app-agent ]; then
	for n in phantom-bandwidth phantom-agent phantom-rights luci-app-phantom-sync luci-app-phantom-wlan luci-app-phantom-mesh luci-theme-phantom; do
		f=$(ls $W/out/$n-[0-9]*.apk 2>/dev/null | head -n1) || true
		[ -n "$f" ] || continue
		v=$(basename "$f" .apk); v=${v#$n-}
		if [ "$(cat /app-agent/$n.ver 2>/dev/null)" != "$v" ]; then
			cp "$f" /app-agent/$n.apk && printf '%s' "$v" > /app-agent/$n.ver
			echo "→ $n $v copied to app/www/agent"
		fi
	done
	cmp -s $W/keys/phantom-router.pem /app-agent/phantom-router.pem || cp $W/keys/phantom-router.pem /app-agent/phantom-router.pem
fi
chmod 644 $W/out/index.json
echo; echo "=== Done ==="; ls -la $W/out
exit $FAIL
