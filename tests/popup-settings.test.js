const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'popup.js'), 'utf8');
const pageUrl = 'https://ticket.melon.com/performance/index.htm?prodId=214071';

function control() {
  const listeners = new Map();
  return {
    value: '', textContent: '', disabled: false, hidden: false,
    addEventListener(type, handler) { listeners.set(type, handler); },
    async dispatch(type, extra = {}) {
      await listeners.get(type)?.({preventDefault() {}, ...extra});
      await new Promise(resolve => setImmediate(resolve));
    },
    focus() {}, select() {}
  };
}

async function popup(stored = {}, activeUrl = pageUrl, missingScript = false) {
  const ids = ['form', 'seat-select', 'status', 'saved', 'stage-direction', 'seat-count',
    'click-hour', 'click-minute', 'click-second', 'click-millisecond',
    'save-settings', 'clear-settings', 'settings-status', 'clear-time', 'pc-clock',
    'time-hint', 'time-shortcuts'];
  const controls = Object.fromEntries(ids.map(id => [id, control()]));
  controls['stage-direction'].value = 'auto';
  controls['seat-count'].value = '1';
  const areas = Array.from({length: 4}, control);
  const injections = [];
  const document = {
    querySelector(selector) { return controls[selector.replace(/^#/, '')] || null; },
    querySelectorAll(selector) { return selector === '.rank-area' ? areas : []; }
  };
  const chrome = {
    tabs: {query: async query => query.url ? [{
      id: 12, url: 'https://ticket.melon.com/reservation/popup/onestop.htm', openerTabId: 9
    }] : [{id: 9, url: activeUrl}]},
    storage: {local: {
      get: async keys => Object.fromEntries([].concat(keys).map(key => [key, stored[key]])),
      set: async values => Object.assign(stored, values),
      remove: async key => {
        for (const name of Array.isArray(key) ? key : [key]) delete stored[name];
      }
    }},
    scripting: {executeScript: async options => {
      injections.push(options);
      if (options.files) missingScript = false;
      return [{result: missingScript ? {missingScript: true} : 'ok'}];
    }}
  };
  vm.runInNewContext(source, {document, chrome, URL, setInterval() {}, melonAreaList: value =>
    (Array.isArray(value) ? value : [value]).filter(Boolean)}, {filename: 'popup.js'});
  await new Promise(resolve => setImmediate(resolve));
  return {controls, areas, stored, injections};
}

test('blank time cancels a saved click and saves seat choices outside a show page', async () => {
  const {controls, areas, stored, injections} = await popup({
    bookingTimePreset: {pageUrl, h: 20, m: 0, s: 0, ms: 0}
  }, 'https://ticket.melon.com/reservation/popup/onestop.htm');
  areas[0].value = '9';
  controls['seat-count'].value = '2';
  await controls['clear-time'].dispatch('click');
  await controls['save-settings'].dispatch('click');
  assert.ok(!stored.bookingTimePreset);
  assert.equal(stored.autoSeatPreset.areas[0], '9');
  assert.equal(stored.autoSeatPreset.seatCount, 2);
  assert.equal(injections.length, 0);
});

test('a quick time and a negative offset carry across the hour', async () => {
  const {controls, stored} = await popup();
  for (const dataset of [{hour: '20'}, {offset: '-50'}]) {
    await controls['time-shortcuts'].dispatch('click', {target: {dataset}});
  }
  await controls['save-settings'].dispatch('click');
  assert.deepEqual({...stored.bookingTimePreset}, {pageUrl, h:19, m:59, s:59, ms:950});
});

test('pasting a full clock time preserves milliseconds and zero values', async () => {
  const {controls, stored} = await popup();
  await controls['click-hour'].dispatch('paste', {clipboardData: {getData: () => '06:03:00.009'}});
  await controls['save-settings'].dispatch('click');
  assert.deepEqual({...stored.bookingTimePreset}, {pageUrl, h:6, m:3, s:0, ms:9});
});

test('partial clock input never silently clears or replaces an existing time', async () => {
  const {controls, stored} = await popup();
  stored.bookingTimePreset = {pageUrl, h: 20, m: 0, s: 0, ms: 0};
  controls['click-hour'].value = '18';
  await controls['save-settings'].dispatch('click');
  assert.equal(stored.bookingTimePreset.h, 20);
  assert.equal(stored.autoSeatPreset, undefined);
});

test('one save button stores PC time, seat areas, and up to four seats', async () => {
  const {controls, areas, stored, injections} = await popup();
  controls['click-hour'].value = '19';
  controls['click-minute'].value = '59';
  controls['click-second'].value = '59';
  controls['click-millisecond'].value = '950';
  areas[0].value = 'A';
  areas[1].value = 'B';
  controls['seat-count'].value = '4';
  await controls['save-settings'].dispatch('click');
  assert.deepEqual(JSON.parse(JSON.stringify(stored.bookingTimePreset)), {
    pageUrl, h: 19, m: 59, s: 59, ms: 950
  });
  assert.deepEqual(JSON.parse(JSON.stringify(stored.autoSeatPreset)), {
    areas: ['A', 'B'], direction: 'auto', seatCount: 4
  });
  assert.deepEqual(JSON.parse(JSON.stringify(injections)), [
    {target: {tabId: 9}, files: ['booking-page.js'], world: 'MAIN'},
    {target: {tabId: 9}, files: ['booking-config.js']}
  ]);
});

test('invalid millisecond value is not saved', async () => {
  const {controls, stored} = await popup();
  controls['click-hour'].value = '19';
  controls['click-minute'].value = '59';
  controls['click-second'].value = '59';
  controls['click-millisecond'].value = '1000';
  await controls['save-settings'].dispatch('click');
  assert.equal(stored.bookingTimePreset, undefined);
  assert.equal(stored.autoSeatPreset, undefined);
});

test('seat count above four is not saved', async () => {
  const {controls, stored} = await popup();
  controls['click-hour'].value = '19';
  controls['click-minute'].value = '59';
  controls['click-second'].value = '59';
  controls['click-millisecond'].value = '950';
  controls['seat-count'].value = '5';
  await controls['save-settings'].dispatch('click');
  assert.equal(stored.autoSeatPreset, undefined);
});

test('manual seat selection sends the chosen count to the booking window', async () => {
  const {controls, areas, injections} = await popup();
  areas[0].value = 'A';
  controls['seat-count'].value = '3';
  await controls.form.dispatch('submit');
  assert.equal(injections.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(injections.at(-1).args)), [['A'], 'auto', 3]);
});

test('manual selection loads scripts once if the popup predates installation', async () => {
  const {controls, injections} = await popup({}, pageUrl, true);
  await controls.form.dispatch('submit');
  assert.equal(injections.length, 3);
  assert.deepEqual(Array.from(injections[1].files), ['area-priorities.js', 'seat-selection.js']);
  assert.equal(controls.status.textContent, 'ok');
});

test('one clear button removes both saved settings', async () => {
  const {controls, stored} = await popup();
  stored.bookingTimePreset = {pageUrl, h: 19, m: 59, s: 59, ms: 950};
  stored.autoSeatPreset = {areas: ['A'], direction: 'auto'};
  await controls['clear-settings'].dispatch('click');
  assert.equal(stored.bookingTimePreset, undefined);
  assert.equal(stored.autoSeatPreset, undefined);
});
