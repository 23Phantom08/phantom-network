'use strict';
'require view';
'require rpc';
'require poll';
'require ui';
'require dom';

/* Phantom Bandwidth – same settings as in the Phantom Network app. German texts: phantom-bandwidth.de.lmo */
const callStatus = rpc.declare({ object: 'phantom_bandwidth', method: 'status' });
const callStats = rpc.declare({ object: 'phantom_bandwidth', method: 'stats' });
const callSet = rpc.declare({ object: 'phantom_bandwidth', method: 'set', params: [ 'mac', 'name', 'down', 'up', 'enabled' ] });
const callRemove = rpc.declare({ object: 'phantom_bandwidth', method: 'remove', params: [ 'mac' ] });
const callSetup = rpc.declare({ object: 'phantom_bandwidth', method: 'setup', params: [ 'enabled', 'offload' ] });
const callHints = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });

const comma = /^de/.test((L.env && L.env.lang) || document.documentElement.lang || '');
const num = (v) => comma ? String(v).replace('.', ',') : String(v);
const mbit = (kbit) => kbit > 0 ? num(Math.round(kbit / 100) / 10) : '';
const kbitOf = (s) => { const v = parseFloat(String(s || '').replace(',', '.')); return v > 0 ? Math.round(v * 1000) : 0; };
const rate = (b) => num((b / 1e6).toFixed(1));

return view.extend({
	prev: null,

	load() {
		return Promise.all([ callStatus(), callHints().catch(() => ({})), callStats() ]);
	},

	nameOf(mac, hints, cfg) {
		const h = hints[mac.toUpperCase()] || hints[mac] || {};
		return (cfg && cfg.name) || h.name || mac;
	},

	render([ st, hints, stats ]) {
		st = st || {};
		const cfg = {};
		(st.devices || []).forEach((d) => { cfg[d.mac] = d; });
		const macs = Object.keys(Object.assign({}, (stats && stats.devices) || {}, cfg)).sort((a, b) =>
			this.nameOf(a, hints, cfg[a]).localeCompare(this.nameOf(b, hints, cfg[b])));
		this.prev = stats;

		const off = st.offload || {};
		const offOn = off.sw || off.hw;
		const head = E('div', { 'class': 'cbi-section' }, [
			E('div', { 'style': 'display:flex;gap:12px;flex-wrap:wrap;align-items:center' }, [
				E('label', {}, [
					E('input', { 'type': 'checkbox', 'checked': st.enabled ? '' : null, 'change': (ev) =>
						callSetup(ev.target.checked, undefined).then(() => location.reload()) }),
					' ', _('Service enabled')
				]),
				E('span', { 'class': 'label ' + (offOn ? 'warning' : 'success') },
					offOn ? _('Flow offloading is on – limits and live speed have no effect') : _('Flow offloading is off – limits are active')),
				E('button', { 'class': 'btn cbi-button', 'click': ui.createHandlerFn(this, () =>
					callSetup(undefined, !offOn).then(() => location.reload())) },
					offOn ? _('Turn off flow offloading') : _('Turn on flow offloading'))
			]),
			st.error ? E('p', { 'class': 'alert-message warning' }, _('Last error: ') + st.error) : ''
		]);

		const rows = macs.map((mac) => {
			const c = cfg[mac];
			const limited = !!(c && c.enabled && (c.down || c.up));
			return E('tr', { 'class': 'tr', 'data-mac': mac }, [
				E('td', { 'class': 'td' }, this.nameOf(mac, hints, c)),
				E('td', { 'class': 'td', 'style': 'font-family:monospace' }, mac),
				E('td', { 'class': 'td', 'data-live': mac, 'style': 'font-family:monospace' }, '–'),
				E('td', { 'class': 'td' }, [ E('input', { 'class': 'cbi-input-text', 'data-k': 'down', 'style': 'width:5em', 'placeholder': _('unlimited'), 'value': c ? mbit(c.down) : '' }), ' Mbit/s' ]),
				E('td', { 'class': 'td' }, [ E('input', { 'class': 'cbi-input-text', 'data-k': 'up', 'style': 'width:5em', 'placeholder': _('unlimited'), 'value': c ? mbit(c.up) : '' }), ' Mbit/s' ]),
				E('td', { 'class': 'td' }, E('input', { 'type': 'checkbox', 'data-k': 'on', 'checked': limited ? '' : null }))
			]);
		});

		const table = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Device')), E('th', { 'class': 'th' }, _('MAC')), E('th', { 'class': 'th' }, _('Now ↓ / ↑ Mbit/s')),
				E('th', { 'class': 'th' }, _('Download max.')), E('th', { 'class': 'th' }, _('Upload max.')), E('th', { 'class': 'th' }, _('Limited'))
			])
		].concat(rows.length ? rows : [ E('tr', { 'class': 'tr' }, E('td', { 'class': 'td', 'colspan': 6 }, _('No devices measured yet'))) ]));

		poll.add(() => callStats().then((s) => this.updateLive(s)), 2);

		return E([], [
			E('h2', {}, _('Phantom Bandwidth')),
			E('div', { 'class': 'cbi-map-descr' }, _('Limit the speed per device and show it live. Same settings as in the Phantom Network app.')),
			head,
			E('div', { 'class': 'cbi-section' }, [ table ]),
			E('div', { 'class': 'cbi-page-actions' }, [
				E('button', { 'class': 'btn cbi-button cbi-button-save', 'click': ui.createHandlerFn(this, 'save', cfg, hints) }, _('Save & Apply'))
			])
		]);
	},

	updateLive(s) {
		const p = this.prev;
		this.prev = s;
		if (!s || !p || !s.devices) return;
		const dt = (s.time - p.time) / 1000;
		if (dt <= 0) return;
		Object.keys(s.devices).forEach((mac) => {
			const el = document.querySelector('[data-live="' + mac + '"]');
			const a = s.devices[mac], b = (p.devices || {})[mac];
			if (!el || !b || a.rx < b.rx || a.tx < b.tx) return;
			el.textContent = rate((a.rx - b.rx) * 8 / dt) + ' / ' + rate((a.tx - b.tx) * 8 / dt);
		});
	},

	save(cfg, hints) {
		const jobs = [];
		document.querySelectorAll('tr[data-mac]').forEach((tr) => {
			const mac = tr.getAttribute('data-mac');
			const down = kbitOf(tr.querySelector('[data-k=down]').value);
			const up = kbitOf(tr.querySelector('[data-k=up]').value);
			const on = tr.querySelector('[data-k=on]').checked;
			const c = cfg[mac];
			if (on && (down || up)) {
				if (!c || c.down !== down || c.up !== up || !c.enabled) jobs.push(() => callSet(mac, this.nameOf(mac, hints, c), down, up, true));
			} else if (c) jobs.push(() => callRemove(mac));
		});
		return jobs.reduce((p, f) => p.then(f), Promise.resolve()).then(() => {
			ui.addNotification(null, E('p', _('Saved and applied.')), 'info');
			setTimeout(() => location.reload(), 800);
		});
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
