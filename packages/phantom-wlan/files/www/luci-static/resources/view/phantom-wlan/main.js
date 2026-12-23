'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

const callStatus = rpc.declare({ object: 'phantom_wlan', method: 'status', expect: { '': {} } });
const callCheck = rpc.declare({ object: 'phantom_wlan', method: 'check', expect: { '': {} } });
const callPush = rpc.declare({ object: 'phantom_wlan', method: 'push', params: [ 'ssids' ], expect: { '': {} } });

const CSS = `
.pw-card{background:rgba(127,127,127,.06);border:1px solid rgba(127,127,127,.22);border-radius:8px;padding:14px 16px;margin:0 0 14px}
.pw-card h4{font-size:12.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;opacity:.65;margin:0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pw-card h4 .pw-btns{margin-left:auto;display:flex;gap:8px;text-transform:none;letter-spacing:0;opacity:1}
.pw-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.pw-sum span{display:block;font-size:12px;opacity:.65}
.pw-sum b{display:block;font-size:16px;font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pw-w{border:1px solid rgba(127,127,127,.22);border-radius:8px;margin:0 0 10px}
.pw-w.sel{border-color:var(--brand,#0891b2)}
.pw-head{display:flex;align-items:center;gap:12px;padding:10px 12px}
.pw-head input{width:20px;height:20px;flex:none;cursor:pointer}
.pw-open{flex:1;min-width:0;display:block!important;text-align:left!important;background:none!important;border:0!important;box-shadow:none!important;color:inherit!important;font:inherit;cursor:pointer;padding:0!important;height:auto!important;min-height:0!important}
.pw-open b{font-size:15px}
.pw-open small{display:block;opacity:.65;font-size:12px;margin-top:2px}
.pw-tag{font-size:11px;padding:2px 8px;border-radius:99px;margin-left:8px;background:rgba(22,163,74,.15);color:#16a34a}
.pw-tag.off{background:rgba(127,127,127,.15);color:inherit;opacity:.75}
.pw-s{font-size:12px;white-space:nowrap}
.pw-rows{border-top:1px solid rgba(127,127,127,.15);padding:4px 12px 8px 44px}
.pw-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:7px 0;border-top:1px solid rgba(127,127,127,.1);font-size:13px}
.pw-row:first-child{border-top:0}
.pw-row small{opacity:.6;font-family:monospace;margin-left:6px}
.pw-st{display:inline-flex;align-items:center;gap:6px;text-align:right}
.pw-st i{width:8px;height:8px;border-radius:50%;flex:none}
.pw-empty{opacity:.65;font-size:13px}
.pw-note{font-size:13px;line-height:1.6;opacity:.85;margin:0;padding-left:18px;list-style:disc}
.pw-note li{list-style:disc}
@media (max-width:600px){.pw-sum{grid-template-columns:1fr 1fr}.pw-head{flex-wrap:wrap}.pw-s{order:9;width:100%;padding-left:32px;white-space:normal}.pw-rows{padding-left:12px}.pw-row{grid-template-columns:1fr}.pw-st{text-align:left}}
`;

const C = { ok: '#16a34a', todo: '#0891b2', warn: '#d97706', err: '#dc2626', grey: '#94a3b8' };
const BAND = { '2g': '2,4 GHz', '5g': '5 GHz', '6g': '6 GHz' };
const ENC = { none: _('offen'), psk: 'WPA', psk2: 'WPA2', 'psk-mixed': 'WPA/WPA2', sae: 'WPA3', 'sae-mixed': 'WPA2/WPA3', owe: 'OWE' };

function ago(t) {
	if (!t) return _('noch nie');
	const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
	if (s < 60) return _('gerade eben');
	if (s < 3600) return _('vor %d Min').format(Math.floor(s / 60));
	const d = new Date(t * 1000);
	return '%02d.%02d. %02d:%02d'.format(d.getDate(), d.getMonth() + 1, d.getHours(), d.getMinutes());
}
function encName(e) { const k = (e || 'none').split('+')[0]; return ENC[k] || k; }

// Was passiert mit diesem WLAN auf diesem Router?
function verdict(w, r) {
	if (r.state === 'error') return [ C.err, r.text || _('Fehler') ];
	if (r.state !== 'ok') return [ C.grey, _('noch nicht geprüft') ];
	const it = (r.items || []).filter(function(i) { return i.ssid === w.ssid; });
	if (!it.length) return [ C.grey, _('noch nicht geprüft') ];
	const by = function(st) { return it.filter(function(i) { return i.state === st; }).map(function(i) { return BAND[i.band] || i.band; }); };
	const out = [];
	let col = C.ok;
	if (by('create').length) { out.push(_('wird angelegt (%s)').format(by('create').join(', '))); col = C.todo; }
	if (by('update').length) { out.push(_('wird angeglichen (%s)').format(by('update').join(', '))); col = C.todo; }
	if (by('nonet').length) { out.push(_('Netz „%s“ fehlt – übersprungen').format(w.network || '?')); if (col === C.ok) col = C.warn; }
	if (by('noband').length) { out.push(_('kein %s-Funk').format(by('noband').join('/'))); if (col === C.ok) col = C.warn; }
	return out.length ? [ col, out.join(' · ') ] : [ C.ok, _('gleich') ];
}

return view.extend({
	sel: null,
	open: null,
	checked: false,

	load: function() { return L.resolveDefault(callStatus(), {}); },

	// gleiche SSID auf mehreren Bändern zu einem Eintrag zusammenfassen
	group: function(st) {
		const m = {}, list = [];
		(st.wlans || []).forEach(function(w) {
			if (!m[w.ssid]) { m[w.ssid] = { ssid: w.ssid, bands: [], network: w.network, encryption: w.encryption, on: false }; list.push(m[w.ssid]); }
			m[w.ssid].bands.push(BAND[w.band] || w.band);
			m[w.ssid].on = m[w.ssid].on || w.on;
		});
		return list;
	},

	paint: function(box, st) {
		const self = this;
		if (st.role !== 'master') {
			box.replaceChildren(E('div', { 'class': 'pw-card' }, [
				E('h4', {}, _('Übersicht')),
				E('div', { 'class': 'pw-sum' }, [
					E('div', {}, [ E('span', {}, _('Rolle')), E('b', {}, _('Empfänger')) ]),
					E('div', {}, [ E('span', {}, _('Letzter Empfang')), E('b', {}, ago(st.received)) ]),
					E('div', {}, [ E('span', {}, _('Geändert')), E('b', {}, st.received ? _('%d WLANs').format(st.changed) : '–') ])
				]),
				E('p', { 'class': 'pw-empty', 'style': 'margin:10px 0 0' },
					_('Dieser Router übernimmt die WLANs vom Master. Eingerichtet wird das unter Dienste → Phantom Sync (Rolle und Sync-Passwort).'))
			]));
			return;
		}

		const wl = this.group(st), routers = st.routers || [];
		if (this.sel === null) {
			this.sel = {};
			wl.forEach(function(w) { self.sel[w.ssid] = st.init ? (st.selected || []).indexOf(w.ssid) >= 0 : true; });
		}
		const nSel = wl.filter(function(w) { return self.sel[w.ssid]; }).length;
		const out = [];

		out.push(E('div', { 'class': 'pw-card' }, [
			E('h4', {}, _('Übersicht')),
			E('div', { 'class': 'pw-sum' }, [
				E('div', {}, [ E('span', {}, _('WLANs auf dem Master')), E('b', {}, String(wl.length)) ]),
				E('div', {}, [ E('span', {}, _('Zum Verteilen gewählt')), E('b', {}, String(nSel)) ]),
				E('div', {}, [ E('span', {}, _('Router')), E('b', {}, String(routers.length)) ]),
				E('div', {}, [ E('span', {}, _('Letzter Abgleich')), E('b', {}, st.running ? _('läuft …') : ago(st.last)) ])
			]),
			st.password ? '' : E('p', { 'class': 'pw-empty', 'style': 'margin:10px 0 0' }, _('Erst unter Dienste → Phantom Sync ein Sync-Passwort setzen.'))
		]));

		const busy = st.running || !st.password;
		const head = E('h4', {}, [ _('WLANs'), E('span', { 'class': 'pw-btns' }, [
			E('button', { 'class': 'btn cbi-button', 'disabled': busy ? '' : null,
				'click': ui.createHandlerFn(this, function() { return callCheck().then(function() { return self.refresh(box); }); }) }, _('Prüfen')),
			E('button', { 'class': 'btn cbi-button cbi-button-action', 'disabled': (busy || !nSel) ? '' : null,
				'click': ui.createHandlerFn(this, function() {
					const list = wl.filter(function(w) { return self.sel[w.ssid]; }).map(function(w) { return w.ssid; });
					return callPush(list).then(function() { return self.refresh(box); });
				}) }, st.running ? _('Läuft …') : _('Ausgewählte verteilen'))
		]) ]);

		const cards = wl.length ? wl.map(function(w) {
			const on = !!self.sel[w.ssid], isOpen = self.open === w.ssid;
			const v = routers.map(function(r) { return verdict(w, r); });
			const todo = v.filter(function(x) { return x[0] === C.todo; }).length;
			const warn = v.filter(function(x) { return x[0] === C.warn; }).length;
			const err = v.filter(function(x) { return x[0] === C.err; }).length;
			const sum = !on ? [ C.grey, '–' ] : todo ? [ C.todo, _('%d Router ändern').format(todo) ]
				: err ? [ C.err, _('%d Router nicht erreicht').format(err) ] : warn ? [ C.warn, _('Hinweis') ] : v.some(function(x) { return x[0] === C.grey; }) ? [ C.grey, _('ungeprüft') ] : [ C.ok, _('überall gleich') ];
			return E('div', { 'class': 'pw-w' + (on ? ' sel' : '') }, [
				E('div', { 'class': 'pw-head' }, [
					E('input', { 'type': 'checkbox', 'checked': on ? '' : null, 'aria-label': w.ssid,
						'change': function(ev) { self.sel[w.ssid] = ev.target.checked; self.paint(box, st); } }),
					E('button', { 'class': 'pw-open', 'click': function() { self.open = isOpen ? null : w.ssid; self.paint(box, st); } }, [
						E('b', {}, w.ssid), E('span', { 'class': 'pw-tag' + (w.on ? '' : ' off') }, w.on ? _('an') : _('aus')),
						E('small', {}, '%s · %s %s · %s'.format(w.bands.join(' + '), _('Netz'), w.network || '–', encName(w.encryption)))
					]),
					E('span', { 'class': 'pw-s', 'style': 'color:' + sum[0] }, sum[1]),
					E('span', { 'style': 'opacity:.5;font-size:12px' }, isOpen ? '▾' : '▸')
				]),
				isOpen ? E('div', { 'class': 'pw-rows' }, routers.length ? routers.map(function(r, i) {
					return E('div', { 'class': 'pw-row' }, [
						E('span', {}, [ r.name, E('small', {}, r.ip) ]),
						E('span', { 'class': 'pw-st', 'style': 'color:' + v[i][0] }, [ E('i', { 'style': 'background:' + v[i][0] }), v[i][1] ])
					]);
				}) : E('div', { 'class': 'pw-empty' }, _('Keine Router gefunden (siehe Phantom Sync).'))) : ''
			]);
		}) : [ E('div', { 'class': 'pw-empty' }, _('Auf diesem Router sind keine WLANs eingerichtet.')) ];

		out.push(E('div', { 'class': 'pw-card' }, [ head, E('p', { 'class': 'pw-empty', 'style': 'margin:0 0 10px' },
			_('Haken = wird verteilt. Antippen zeigt, was auf jedem Router passiert.')) ].concat(cards)));

		out.push(E('div', { 'class': 'pw-card' }, [ E('h4', {}, _('So wird verteilt')), E('ul', { 'class': 'pw-note' }, [
			E('li', {}, _('Fehlt ein WLAN, wird es auf demselben Band und im selben Netz wie auf dem Master angelegt.')),
			E('li', {}, _('Gibt es das Netz dort nicht, wird nichts angelegt – du siehst einen Hinweis.')),
			E('li', {}, _('Passwort, Verschlüsselung, Versteckt und An/Aus werden angeglichen. Ist alles gleich, startet nichts neu.')),
			E('li', {}, _('Kanal, Kanalbreite und Sendeleistung bleiben unangetastet. Gelöscht wird nie etwas, die Phantom-Mesh-Verbindung wird nicht angefasst.'))
		]) ]));

		box.replaceChildren.apply(box, out);
	},

	refresh: function(box) {
		const self = this;
		return L.resolveDefault(callStatus(), {}).then(function(st) { self.paint(box, st); });
	},

	render: function(st) {
		const self = this;
		const box = E('div');
		this.paint(box, st);
		// beim Öffnen einmal prüfen, damit die Vorschau aktuell ist
		if (st.role === 'master' && st.password && !st.running) callCheck();
		poll.add(function() { return self.refresh(box); }, 5);
		return E('div', {}, [
			E('style', {}, [ CSS ]),
			E('h2', { 'name': 'content' }, _('Phantom WLAN')),
			E('div', { 'class': 'cbi-map-descr' }, _('WLANs nur auf dem Master einrichten – die anderen Router legen fehlende WLANs an und übernehmen Passwort und An/Aus. Nutzt den Zugang von Phantom Sync.')),
			box
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
