'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require poll';

const callStatus = rpc.declare({ object: 'phantom_mesh', method: 'status', expect: { '': {} } });

const CSS = `
.pm-card{background:rgba(127,127,127,.06);border:1px solid rgba(127,127,127,.22);border-radius:8px;padding:14px 16px;margin:0 0 14px}
.pm-card h4{font-size:12.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;opacity:.65;margin:0 0 10px;display:flex;align-items:center;gap:8px}
.pm-live{margin-left:auto;font-size:11px;letter-spacing:0;text-transform:none;color:#16a34a;display:inline-flex;align-items:center;gap:5px;opacity:1}
.pm-live i{width:7px;height:7px;border-radius:50%;background:#16a34a}
.pm-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.pm-sum span{display:block;font-size:12px;opacity:.65}
.pm-sum b{display:block;font-size:16px;font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:1px}
.pm-conn{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,2fr) auto;gap:6px 16px;align-items:center;padding:10px 0;border-top:1px solid rgba(0,0,0,.08)}
.pm-conn:first-child{border-top:0;padding-top:0}
.pm-conn .n{font-weight:500;font-family:monospace;font-size:13px}
.pm-conn .n small{display:block;font-family:inherit;font-weight:400;opacity:.65;font-size:12px}
.pm-meter{display:flex;align-items:center;gap:10px}
.pm-meter .t{flex:1;height:8px;background:rgba(0,0,0,.08);border-radius:99px;overflow:hidden}
.pm-meter .t i{display:block;height:100%;border-radius:99px}
.pm-meter b{font-variant-numeric:tabular-nums;font-size:15px;width:46px;text-align:right}
.pm-conn .m{opacity:.65;font-size:12px;text-align:right;white-space:nowrap}
.pm-tag{font-family:sans-serif;font-size:11px;font-weight:500;padding:2px 8px;border-radius:99px;background:#dcfce7;color:#166534;margin-left:6px}
.pm-tag.g{background:rgba(0,0,0,.06);color:inherit;opacity:.8}
.pm-empty{opacity:.65;font-size:13px}
@media (max-width:600px){.pm-sum{grid-template-columns:1fr 1fr}.pm-conn{grid-template-columns:1fr auto}.pm-conn .pm-meter{grid-column:1/-1;grid-row:2}}
`;

// Signal in Prozent: -100 dBm = 0 %, -50 dBm = 100 %
function pct(dbm) { return Math.max(0, Math.min(100, Math.round(2 * (dbm + 100)))); }
function col(p) { return p >= 60 ? '#16a34a' : p >= 40 ? '#d97706' : '#dc2626'; }
function meter(dbm) {
	const p = pct(dbm);
	return E('div', { 'class': 'pm-meter' }, [
		E('div', { 'class': 't' }, [ E('i', { 'style': 'width:%d%%;background:%s'.format(p, col(p)) }) ]),
		E('b', {}, [ p + ' %' ])
	]);
}
function dur(s) {
	if (!s) return '';
	const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
	return d ? _('seit %d Tg %d Std').format(d, h) : h ? _('seit %d Std %d Min').format(h, m) : _('seit %d Min').format(m);
}
function band(freq) { return freq > 5900 ? '6 GHz' : freq > 4900 ? '5 GHz' : freq ? '2,4 GHz' : ''; }
function dot(c, t) { return [ E('span', { 'class': 'pm-dot', 'style': 'background:' + c }), t ]; }

const STATES = {
	off: [ '#94a3b8', _('Aus') ],
	inactive: [ '#d97706', _('Startet …') ],
	ready: [ '#16a34a', _('Bereit') ],
	connected: [ '#16a34a', _('Verbunden') ],
	searching: [ '#dc2626', _('Sucht Master') ]
};

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('phantom_mesh'), uci.load('network'), uci.load('wireless'),
			L.resolveDefault(callStatus(), {})
		]);
	},

	// VLANs der Bridge, an der das Netz "lan" haengt; Heimnetz = das VLAN des lan-Interface
	bridgeVlans: function() {
		const net = uci.get('phantom_mesh', 'main', 'network') || 'lan';
		const dev = uci.get('network', net, 'device') || '';
		const br = dev.split('.')[0];
		const home = dev.indexOf('.') > 0 ? +dev.split('.')[1] : 0;
		const names = {};
		uci.sections('network', 'interface').forEach(function(s) {
			const m = (s.device || '').match(/^(.+)\.(\d+)$/);
			if (m && m[1] === br) names[+m[2]] = s['.name'];
		});
		const list = uci.sections('network', 'bridge-vlan')
			.filter(function(s) { return s.device === br && +s.vlan > 0; })
			.map(function(s) { return { vid: +s.vlan, name: names[+s.vlan] || '' }; })
			.sort(function(a, b) { return a.vid - b.vid; });
		return { home: home, list: list };
	},

	paint: function(sum, conns, title, st) {
		const role = st.role || uci.get('phantom_mesh', 'main', 'role');
		const s = STATES[st.state] || STATES.off;
		const list = Array.isArray(st.conns) ? st.conns : [];
		const vl = Array.isArray(st.vlans) && st.vlans.length ? st.vlans.join(' · ') : '–';
		const cur = list.filter(function(c) { return c.current; })[0];

		let third;
		if (role === 'slave')
			third = [ E('span', {}, [ _('Signal') ]), E('b', {}, [ cur ? pct(cur.signal) + ' %' : '–' ]) ];
		else
			third = [ E('span', {}, [ _('Funk') ]), E('b', {}, [ st.channel ? '%s · K%d'.format(band(st.freq), st.channel) : '–' ]) ];

		sum.replaceChildren(
			E('div', {}, [ E('span', {}, [ _('Zustand') ]), E('b', {}, dot(s[0], s[1])) ]),
			E('div', {}, [ E('span', {}, [ _('Rolle') ]), E('b', {}, [ role === 'slave' ? _('Slave') : _('Master') ]) ]),
			E('div', {}, third),
			E('div', {}, [ E('span', {}, [ _('VLANs') ]), E('b', {}, [ vl ]) ])
		);

		title.firstChild.textContent = role === 'slave' ? _('Master in Reichweite') : _('Verbundene Slaves');

		if (st.state === 'off') {
			conns.replaceChildren(E('div', { 'class': 'pm-empty' }, [ _('Phantom Mesh ist ausgeschaltet.') ]));
			return;
		}
		if (!list.length) {
			conns.replaceChildren(E('div', { 'class': 'pm-empty' }, [
				role === 'slave' ? _('Noch kein Master gefunden.') : _('Noch kein Slave verbunden.')
			]));
			return;
		}
		list.sort(function(a, b) { return (b.current - a.current) || (b.signal - a.signal); });
		conns.replaceChildren.apply(conns, list.map(function(c) {
			const tag = role === 'slave'
				? E('span', { 'class': 'pm-tag' + (c.current ? '' : ' g') }, [ c.current ? _('verbunden') : _('Reserve') ])
				: '';
			return E('div', { 'class': 'pm-conn' }, [
				E('div', { 'class': 'n' }, [ c.mac.toUpperCase(), tag, E('small', {}, [ c.current ? dur(c.since) : '' ]) ]),
				meter(c.signal),
				E('div', { 'class': 'm' }, [ c.rate ? c.rate + ' Mbit/s' : '–' ])
			]);
		}));
	},

	render: function(data) {
		const self = this;
		const vlans = this.bridgeVlans();
		let m, s, o;

		m = new form.Map('phantom_mesh', _('Phantom Mesh'),
			_('Funk-Anbindung für Router ohne Kabel. Master bieten ein verstecktes Backhaul-WLAN an, der Slave verbindet sich mit dem stärksten Master. Kabel-Router funken nie untereinander.'));

		s = m.section(form.NamedSection, 'main', 'phantom_mesh', _('Einstellungen'));
		s.addremove = false;

		o = s.option(form.Flag, 'enabled', _('Aktiviert'));
		o.rmempty = false;

		o = s.option(form.ListValue, 'role', _('Rolle'));
		o.value('master', _('Master'));
		o.value('slave', _('Slave'));
		o.widget = 'radio';
		o.orientation = 'horizontal';
		o.default = 'master';
		o.description = _('Master: Router mit LAN-Kabel, bietet das Backhaul-WLAN an. Slave: Router ohne Kabel, verbindet sich mit dem stärksten Master und wechselt bei Ausfall automatisch.');

		o = s.option(form.DummyValue, '_warn', ' ');
		o.depends('role', 'slave');
		o.rawhtml = true;
		o.cfgvalue = function() { return '<div class="alert-message warning" style="margin:0">' + _('Dieser Router darf kein LAN-Kabel zu einem anderen Router haben.') + '</div>'; };

		o = s.option(form.ListValue, 'radio', _('Funkgerät'));
		uci.sections('wireless', 'wifi-device').forEach(function(r) {
			const b = { '2g': '2,4 GHz', '5g': '5 GHz', '6g': '6 GHz' }[r.band] || r.band || '';
			o.value(r['.name'], '%s · %s (%s)'.format(b, r.channel && r.channel !== 'auto' ? _('Kanal %s').format(r.channel) : _('Kanal auto'), r['.name']));
		});
		o.description = _('Auf allen Routern dasselbe Band, möglichst mit gleichem Kanal.');

		o = s.option(form.Value, 'ssid', _('Backhaul-Name'));
		o.datatype = 'and(maxlength(32),minlength(1))';
		o.validate = function(sid, v) { return /^[A-Za-z0-9_.-]+$/.test(v) ? true : _('Nur Buchstaben, Zahlen, Punkt, Unterstrich und Bindestrich.'); };
		o.description = _('Versteckt, auf allen Routern gleich.');

		o = s.option(form.Value, 'key', _('Passwort'));
		o.password = true;
		o.datatype = 'wpakey';
		o.rmempty = false;
		o.description = _('WPA3, 8–63 Zeichen, auf allen Routern gleich.');

		o = s.option(form.Flag, 'vlan_sync', _('VLAN-Trunk'));
		o.rmempty = false;
		o.description = _('Gibt die ausgewählten VLANs getaggt über die Funkverbindung weiter. Auf Master und Slave gleich einstellen.');

		function setVlan(sid, vid, on) {
			const cur = L.toArray(uci.get('phantom_mesh', sid, 'vlans')).filter(function(v) { return +v !== vid; });
			if (on) cur.push(String(vid));
			cur.sort(function(a, b) { return a - b; });
			uci.set('phantom_mesh', sid, 'vlans', cur.length ? cur : null);
		}

		vlans.list.forEach(function(v) {
			const label = _('VLAN %d').format(v.vid) + (v.name ? ' · ' + v.name : '');
			if (v.vid === vlans.home) {
				o = s.option(form.DummyValue, '_home', label);
				o.cfgvalue = function() { return _('Heimnetz – immer an (ungetaggt)'); };
			} else {
				o = s.option(form.Flag, '_vlan' + v.vid, label);
				o.rmempty = false;
				o.cfgvalue = function(sid) { return L.toArray(uci.get('phantom_mesh', sid, 'vlans')).indexOf(String(v.vid)) >= 0 ? '1' : '0'; };
				o.write = function(sid, val) { setVlan(sid, v.vid, val === '1'); };
				o.remove = function(sid) { setVlan(sid, v.vid, false); };
			}
			o.depends('vlan_sync', '1');
		});
		if (!vlans.list.length) {
			o = s.option(form.DummyValue, '_novlan', ' ');
			o.depends('vlan_sync', '1');
			o.cfgvalue = function() { return _('Auf dieser Bridge sind keine VLANs (bridge-vlan) eingerichtet.'); };
		}

		return m.render().then(function(node) {
			const sum = E('div', { 'class': 'pm-sum' });
			const conns = E('div');
			const title = E('h4', {}, [ E('span', {}, [ _('Verbindungen') ]), E('span', { 'class': 'pm-live' }, [ E('i'), _('live') ]) ]);
			const status = E('div', {}, [
				E('style', {}, [ CSS ]),
				E('div', { 'class': 'pm-card' }, [ E('h4', {}, [ _('Übersicht') ]), sum ]),
				E('div', { 'class': 'pm-card' }, [ title, conns ])
			]);
			self.paint(sum, conns, title, data[3] || {});
			poll.add(function() {
				return L.resolveDefault(callStatus(), {}).then(function(st) { self.paint(sum, conns, title, st); });
			}, 5);
			const first = node.querySelector('.cbi-section');
			node.insertBefore(status, first);
			return node;
		});
	}
});
