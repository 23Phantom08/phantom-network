// rpcd-Plugin Phantom Bandbreite – fuer die App Phantom Network und die LuCI-Seite
'use strict';

import { popen } from 'fs';
import { cursor } from 'uci';

const BIN = '/usr/sbin/phantom-bandwidth';
const MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;

function run(cmd) {
	const p = popen(BIN + ' ' + cmd + ' 2>/dev/null', 'r');
	if (!p) return { error: 'Dienst nicht gefunden' };
	const out = p.read('all');
	p.close();
	try { return json(out ?? '') ?? {}; } catch (e) { return { error: 'Keine Antwort vom Dienst' }; }
}

function kbit(v) {
	v = int(v ?? 0);
	return v > 0 ? '' + min(v, 10000000) : '0';
}

function find(c, mac) {
	let sec = null;
	c.foreach('phantom_bandwidth', 'device', (s) => { if (lc(s.mac ?? '') == mac) sec = s['.name']; });
	return sec;
}

return {
	phantom_bandwidth: {
		status: { call: () => run('status') },
		stats: { call: () => run('stats') },

		/* Grenze fuer ein Geraet setzen: down/up in kbit/s, 0 = frei */
		set: {
			args: { mac: '', name: '', down: 0, up: 0, enabled: true },
			call: (req) => {
				const a = req.args ?? {};
				const mac = lc(a.mac ?? '');
				if (!match(mac, MAC_RE)) return { error: 'MAC-Adresse ungueltig' };
				const c = cursor();
				const sec = find(c, mac) ?? c.add('phantom_bandwidth', 'device');
				c.set('phantom_bandwidth', sec, 'mac', mac);
				if (a.name != null) c.set('phantom_bandwidth', sec, 'name', '' + a.name);
				c.set('phantom_bandwidth', sec, 'down', kbit(a.down));
				c.set('phantom_bandwidth', sec, 'up', kbit(a.up));
				c.set('phantom_bandwidth', sec, 'enabled', a.enabled === false ? '0' : '1');
				c.commit('phantom_bandwidth');
				system(BIN + ' apply >/dev/null 2>&1');
				return run('status');
			}
		},

		/* Grenze fuer ein Geraet entfernen */
		remove: {
			args: { mac: '' },
			call: (req) => {
				const mac = lc(req.args?.mac ?? '');
				const c = cursor();
				const sec = find(c, mac);
				if (sec) {
					c.delete('phantom_bandwidth', sec);
					c.commit('phantom_bandwidth');
					system(BIN + ' apply >/dev/null 2>&1');
				}
				return run('status');
			}
		},

		/* Dienst an/aus (enabled) und Flow Offloading an/aus (offload) – beides optional */
		setup: {
			args: { enabled: true, offload: false },
			call: (req) => {
				const a = req.args ?? {};
				const c = cursor();
				if (type(a.offload) == 'bool') {
					let fw = null;
					c.foreach('firewall', 'defaults', (s) => { fw ??= s['.name']; });
					if (fw) {
						c.set('firewall', fw, 'flow_offloading', a.offload ? '1' : '0');
						if (!a.offload) c.set('firewall', fw, 'flow_offloading_hw', '0');
						c.commit('firewall');
						system('/etc/init.d/firewall reload >/dev/null 2>&1');
					}
				}
				if (type(a.enabled) == 'bool') {
					c.set('phantom_bandwidth', 'main', 'enabled', a.enabled ? '1' : '0');
					c.commit('phantom_bandwidth');
					system('/etc/init.d/phantom-bandwidth ' + (a.enabled ? 'enable' : 'disable') + ' >/dev/null 2>&1');
					system('/etc/init.d/phantom-bandwidth restart >/dev/null 2>&1');
				}
				return run('status');
			}
		}
	}
};
