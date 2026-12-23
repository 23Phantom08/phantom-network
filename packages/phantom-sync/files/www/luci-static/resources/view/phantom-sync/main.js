'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require poll';
'require ui';

const callStatus = rpc.declare({ object: 'phantom_sync', method: 'status', expect: { '': {} } });
const callPush = rpc.declare({ object: 'phantom_sync', method: 'push', params: [ 'leases', 'dns' ], expect: { '': {} } });

const CSS = `
.ps-card{background:rgba(127,127,127,.06);border:1px solid rgba(127,127,127,.22);border-radius:8px;padding:14px 16px;margin:0 0 14px}
.ps-card h4{font-size:12.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;opacity:.65;margin:0 0 10px;display:flex;align-items:center;gap:8px}
.ps-card h4 .btn,.ps-card h4 .cbi-button{margin-left:auto;text-transform:none;letter-spacing:0;opacity:1}
.ps-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.ps-sum span{display:block;font-size:12px;opacity:.65}
.ps-sum b{display:block;font-size:16px;font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ps-warn{border-color:rgba(217,119,6,.55);background:rgba(217,119,6,.10)}
.ps-warn b{color:#d97706}
.ps-warn ul{margin:6px 0 0;padding-left:18px;font-size:13px}
.ps-mono{font-family:monospace;font-size:12.5px}
.ps-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;align-items:center;padding:10px 0;border-top:1px solid rgba(127,127,127,.15)}
.ps-row:first-child{border-top:0;padding-top:0}
.ps-row small{display:block;opacity:.65;font-size:12px}
.ps-st{display:inline-flex;align-items:center;gap:6px;font-size:13px;text-align:right}
.ps-st i{width:8px;height:8px;border-radius:50%;flex:none}
.ps-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
.ps-chip{border:1px solid rgba(127,127,127,.35);background:transparent;color:inherit;border-radius:99px;padding:6px 12px;font-size:13px;cursor:pointer}
.ps-chip.on{border-color:currentColor;color:var(--brand,#0891b2)}
.ps-tbl{width:100%;border-collapse:collapse;font-size:13px}
.ps-tbl th{text-align:left;font-size:11px;letter-spacing:.05em;text-transform:uppercase;opacity:.65;padding:6px 8px}
.ps-tbl td{padding:7px 8px;border-top:1px solid rgba(127,127,127,.15);overflow-wrap:break-word}
.ps-tbl td.ps-mono{white-space:nowrap}
.ps-tbl tr.own td{opacity:.45}
.ps-empty{opacity:.65;font-size:13px}
@media (max-width:600px){.ps-sum{grid-template-columns:1fr 1fr}.ps-tbl .m{display:none}.ps-row{grid-template-columns:1fr}.ps-st{text-align:left}}
`;

const ST = { ok: [ '#16a34a', _('synchron') ], error: [ '#dc2626', '' ], new: [ '#94a3b8', _('noch nicht verteilt') ] };

function ago(t) {
	if (!t) return '–';
	const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
	if (s < 60) return _('gerade eben');
	if (s < 3600) return _('vor %d Min').format(Math.floor(s / 60));
	const d = new Date(t * 1000);
	return '%02d.%02d. %02d:%02d'.format(d.getDate(), d.getMonth() + 1, d.getHours(), d.getMinutes());
}
const KIND = { mac: _('MAC-Adresse'), ip: _('IP-Adresse'), name: _('Name') };

return view.extend({
	sel: null,

	load: function() {
		return Promise.all([ uci.load('phantom_sync'), L.resolveDefault(callStatus(), {}) ]);
	},

	paint: function(box, st) {
		const self = this;
		if (st.role !== 'master') {
			const r = st.received || {};
			box.replaceChildren(E('div', { 'class': 'ps-card' }, [
				E('h4', {}, [ _('Übersicht') ]),
				E('div', { 'class': 'ps-sum' }, [
					E('div', {}, [ E('span', {}, _('Rolle')), E('b', {}, _('Empfänger')) ]),
					E('div', {}, [ E('span', {}, _('Letzter Empfang')), E('b', {}, ago(r.time)) ]),
					E('div', {}, [ E('span', {}, _('Leases')), E('b', {}, r.time ? String(r.hosts) : '–') ]),
					E('div', {}, [ E('span', {}, _('Eigener Eintrag')), E('b', {}, r.time ? (r.skipped ? _('ausgelassen') : _('nicht in Liste')) : '–') ])
				]),
				st.password ? '' : E('p', { 'class': 'ps-empty', 'style': 'margin:10px 0 0' }, _('Noch kein Sync-Passwort gesetzt – der Master kann diesen Router erst danach erreichen.'))
			]));
			return;
		}

		const routers = st.routers || [], hosts = st.hosts || [], dups = st.dups || [];
		const ok = routers.filter(function(r) { return r.state === 'ok'; }).length;
		const last = st.last || 0;
		const hard = dups.filter(function(d) { return d.kind !== 'name'; });
		const soft = dups.filter(function(d) { return d.kind === 'name'; });
		const dupMac = {};
		hard.forEach(function(d) { if (d.kind === 'mac') dupMac[d.value] = true; });

		const out = [];
		out.push(E('div', { 'class': 'ps-card' }, [
			E('h4', {}, [ _('Übersicht') ]),
			E('div', { 'class': 'ps-sum' }, [
				E('div', {}, [ E('span', {}, _('Rolle')), E('b', {}, _('Master')) ]),
				E('div', {}, [ E('span', {}, _('Router')), E('b', {}, _('%d von %d synchron').format(ok, routers.length)) ]),
				E('div', {}, [ E('span', {}, _('Einträge')), E('b', {}, _('%d Leases').format(hosts.length)) ]),
				E('div', {}, [ E('span', {}, _('Letzter Abgleich')), E('b', {}, st.running ? _('läuft …') : ago(last)) ])
			])
		]));

		if (hard.length || soft.length || st.blocked) {
			const li = function(d) {
				return E('li', {}, [ KIND[d.kind] + ' ', E('span', { 'class': 'ps-mono' }, d.value), ': ' + d.names ]);
			};
			out.push(E('div', { 'class': 'ps-card ps-warn' }, [
				E('b', {}, hard.length ? _('Doppelte Einträge – es wird nichts verteilt, bis sie behoben sind')
					: st.blocked ? st.blocked : _('Doppelte Namen (wird trotzdem verteilt)')),
				(hard.length || soft.length) ? E('ul', {}, hard.concat(soft).map(li)) : ''
			]));
		}

		const btn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'disabled': (st.running || hard.length || !st.password) ? '' : null,
			'click': function() { self.askPush(box); }
		}, st.running ? _('Verteilt …') : _('Jetzt verteilen'));

		out.push(E('div', { 'class': 'ps-card' }, [
			E('h4', {}, [ _('Router'), btn ]),
			routers.length ? E('div', {}, routers.map(function(r) {
				const s = ST[r.state] || ST.error;
				return E('div', { 'class': 'ps-row' }, [
					E('div', {}, [ E('b', {}, r.name), E('small', { 'class': 'ps-mono' }, r.ip) ]),
					E('div', { 'class': 'ps-st', 'style': 'color:' + s[0] }, [ E('i', { 'style': 'background:' + s[0] }),
						(s[1] || r.text) + (r.time ? ' · ' + ago(r.time) : '') ])
				]);
			})) : E('div', { 'class': 'ps-empty' }, _('Keine Router gefunden. Router werden an statischen Leases erkannt, deren Name mit dem Router-Präfix beginnt.'))
		]));

		// Vorschau: was bekommt der gewaehlte Router?
		if (routers.length && hosts.length) {
			if (!this.sel || !routers.some(function(r) { return r.ip === self.sel; })) this.sel = routers[0].ip;
			const me = hosts.filter(function(h) { return h.ip === self.sel; })[0] || {};
			const myMacs = (me.mac || '').split(' ');
			const own = function(h) { return h.mac && (h.mac.split(' ').some(function(m) { return myMacs.indexOf(m) >= 0; })); };
			out.push(E('div', { 'class': 'ps-card' }, [
				E('h4', {}, [ _('Vorschau je Router') ]),
				E('div', { 'class': 'ps-chips' }, routers.map(function(r) {
					return E('button', { 'class': 'ps-chip' + (r.ip === self.sel ? ' on' : ''), 'click': function() { self.sel = r.ip; self.paint(box, st); } }, r.name);
				})),
				E('table', { 'class': 'ps-tbl' }, [
					E('tr', {}, [ E('th', {}, _('Hostname')), E('th', { 'class': 'm' }, _('MAC')), E('th', {}, _('IPv4')), E('th', {}, _('Auf diesem Router')) ])
				].concat(hosts.map(function(h) {
					const o = own(h), dup = (h.mac || '').split(' ').some(function(m) { return dupMac[m]; });
					return E('tr', { 'class': o ? 'own' : '' }, [
						E('td', {}, h.name || '–'), E('td', { 'class': 'm ps-mono' }, h.mac || '–'), E('td', { 'class': 'ps-mono' }, h.ip || '–'),
						E('td', { 'style': 'color:' + (o ? 'inherit' : dup ? '#d97706' : '#16a34a') },
							o ? _('eigener – ausgelassen') : dup ? _('MAC doppelt!') : _('übernommen'))
					]);
				})))
			]));
		}
		box.replaceChildren.apply(box, out);
	},

	// Auswahl, was diesmal verteilt wird (vorbelegt mit den Einstellungen)
	askPush: function(box) {
		const self = this;
		const items = [ [ 'leases', _('Statische Leases') ], [ 'dns', _('Hostnamen (DNS-Einträge)') ] ];
		const boxes = {};
		ui.showModal(_('Was soll verteilt werden?'), [
			E('div', { 'style': 'display:flex;flex-direction:column;gap:12px;margin:4px 0 16px' }, items.map(function(it) {
				const def = uci.get('phantom_sync', 'main', it[0]);
				boxes[it[0]] = E('input', { 'type': 'checkbox', 'id': 'ps-' + it[0], 'checked': def !== '0' ? '' : null });
				return E('label', { 'for': 'ps-' + it[0], 'style': 'display:flex;align-items:center;gap:10px;cursor:pointer' }, [ boxes[it[0]], it[1] ]);
			})),
			E('p', { 'class': 'ps-empty', 'style': 'margin:0 0 16px' }, _('Nicht gewählte Bereiche bleiben auf den anderen Routern unverändert. Router, bei denen sich nichts ändert, werden nicht neu geladen.')),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'btn', 'click': ui.hideModal }, _('Abbrechen')), ' ',
				E('button', { 'class': 'btn cbi-button-action', 'click': ui.createHandlerFn(this, function() {
					const v = {}; items.forEach(function(it) { v[it[0]] = boxes[it[0]].checked; });
					if (!v.leases && !v.dns) return;
					ui.hideModal();
					return callPush(v.leases, v.dns).then(function() { return self.refresh(box); });
				}) }, _('Verteilen'))
			])
		]);
	},

	refresh: function(box) {
		const self = this;
		return L.resolveDefault(callStatus(), {}).then(function(st) { self.paint(box, st); });
	},

	render: function(data) {
		const self = this;
		const box = E('div');
		let m, s, o;

		m = new form.Map('phantom_sync', _('Phantom Sync'),
			_('Statische Leases und Hostnamen nur noch auf dem Master pflegen – die anderen Router übernehmen sie automatisch. Jeder Router lässt dabei seinen eigenen Eintrag aus.'));

		s = m.section(form.NamedSection, 'main', 'sync', _('Einstellungen'));
		s.addremove = false;

		o = s.option(form.ListValue, 'role', _('Rolle'),
			_('Master: hier pflegst du die Liste, er verteilt sie nach jedem Speichern. Empfänger: übernimmt die Liste vom Master.'));
		o.value('master', _('Master'));
		o.value('slave', _('Empfänger'));
		o.widget = 'radio';
		o.orientation = 'horizontal';
		o.default = 'slave';

		o = s.option(form.Value, 'password', _('Sync-Passwort'), _('Auf allen Routern gleich. Mindestens 8 Zeichen.'));
		o.password = true;
		o.rmempty = true;
		o.validate = function(id, v) { return (!v || v.length >= 8) ? true : _('Mindestens 8 Zeichen'); };

		o = s.option(form.Value, 'prefix', _('Router-Präfix'), _('Statische Leases mit diesem Namensanfang gelten als Router.'));
		o.placeholder = 'Cudy-';
		o.depends('role', 'master');

		o = s.option(form.Flag, 'auto', _('Automatisch verteilen'), _('Nach jedem Speichern von Leases sofort verteilen. Aus: nur über „Jetzt verteilen“.'));
		o.default = '0'; o.rmempty = false; o.depends('role', 'master');

		o = s.option(form.Flag, 'leases', _('Statische Leases verteilen'));
		o.default = '1'; o.rmempty = false; o.depends('role', 'master');
		o = s.option(form.Flag, 'dns', _('Hostnamen (DNS-Einträge) verteilen'));
		o.default = '1'; o.rmempty = false; o.depends('role', 'master');

		return m.render().then(function(node) {
			self.paint(box, data[1] || {});
			poll.add(function() { return self.refresh(box); }, 5);
			node.insertBefore(E('div', {}, [ E('style', {}, [ CSS ]), box ]), node.querySelector('.cbi-section'));
			return node;
		});
	}
});
