# Phantom WLAN – Empfaengerseite. Wird von "phantom-sync apply" eingebunden (JSON ist dort schon geladen).
# Nutzdaten: {"wlan":[{ssid,band,network,encryption,key,disabled,hidden,isolate}], "dry":true|false}
# Antwort je WLAN: same | update | create | nonet (Netz fehlt) | noband (kein Funk mit diesem Band)
# Angefasst werden nur WLAN-Eintraege (wifi-iface), nie Kanal/Sendeleistung (wifi-device) und nie phantom_link.

wlan_esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

wlan_radio_band() { # radio -> 2g|5g|6g
	local b; b=$(uci -q get wireless."$1".band)
	if [ -z "$b" ]; then
		case "$(uci -q get wireless."$1".hwmode)" in *a) b=5g ;; *) b=2g ;; esac
	fi
	echo "$b"
}

apply_wlan() {
	json_is_a wlan array || return 0
	local dry=0 i=1 out='' n=0 r s st radio
	json_get_var dry dry; [ "$dry" = 1 ] || dry=0
	local radios ifaces
	radios=$(uci -q show wireless | sed -n "s/^wireless\.\([^.]*\)=wifi-device$/\1/p")
	json_select wlan
	while json_is_a $i object; do
		json_select $i
		local ssid band network encryption key disabled hidden isolate
		json_get_vars ssid band network encryption key disabled hidden isolate
		[ -n "$disabled" ] || disabled=0; [ -n "$hidden" ] || hidden=0; [ -n "$isolate" ] || isolate=0
		radio=''; for r in $radios; do [ "$(wlan_radio_band $r)" = "$band" ] && { radio=$r; break; }; done
		s=''
		ifaces=$(uci -q show wireless | sed -n "s/^wireless\.\([^.]*\)=wifi-iface$/\1/p")
		for r in $ifaces; do
			[ "$r" = phantom_link ] && continue
			[ "$(uci -q get wireless.$r.device)" = "$radio" ] || continue
			[ "$(uci -q get wireless.$r.mode || echo ap)" = ap ] || continue
			[ "$(uci -q get wireless.$r.ssid)" = "$ssid" ] && { s=$r; break; }
		done
		if [ -z "$radio" ]; then
			st=noband
		elif [ -n "$s" ]; then
			st=same
			[ "$(uci -q get wireless.$s.key)" = "$key" ] || st=update
			[ "$(uci -q get wireless.$s.encryption)" = "$encryption" ] || st=update
			[ "$(uci -q get wireless.$s.disabled || echo 0)" = "$disabled" ] || st=update
			[ "$(uci -q get wireless.$s.hidden || echo 0)" = "$hidden" ] || st=update
			[ "$(uci -q get wireless.$s.isolate || echo 0)" = "$isolate" ] || st=update
			if [ $st = update ] && [ $dry = 0 ]; then
				uci set wireless.$s.key="$key"; uci set wireless.$s.encryption="$encryption"
				uci set wireless.$s.disabled="$disabled"; uci set wireless.$s.hidden="$hidden"; uci set wireless.$s.isolate="$isolate"
			fi
		elif [ -z "$network" ] || [ "$(uci -q get network."$network")" != interface ]; then
			st=nonet
		else
			st=create
			if [ $dry = 0 ]; then
				s=$(uci add wireless wifi-iface)
				uci set wireless.$s.device="$radio"; uci set wireless.$s.mode=ap; uci set wireless.$s.ssid="$ssid"
				uci set wireless.$s.network="$network"; uci set wireless.$s.encryption="$encryption"; uci set wireless.$s.key="$key"
				uci set wireless.$s.disabled="$disabled"; uci set wireless.$s.hidden="$hidden"; uci set wireless.$s.isolate="$isolate"
			fi
		fi
		[ $st = update ] || [ $st = create ] && n=$((n + 1))
		out="$out${out:+,}{\"ssid\":\"$(wlan_esc "$ssid")\",\"band\":\"$band\",\"state\":\"$st\"}"
		json_select ..; i=$((i + 1))
	done
	json_select ..
	if [ $dry = 0 ]; then mkdir -p /tmp/phantom-wlan; echo "$(date +%s)|$n" > /tmp/phantom-wlan/received; fi
	EXT="$EXT,\"wlan\":[$out]"
}
