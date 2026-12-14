const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'seat-selection.js'), 'utf8');

function seatPage(size = 4, quickTimeout = false, marker = 'class', inventory = [], greyCount = 0) {
  const clicks = [];
  const visited = [];
  const work = {layoutReads: 0, observers: 0};
  const observers = new Set();
  const events = new EventTarget();
  let scans = 0;
  let nextVisible = false;
  let completed = 0;
  let paid = 0;
  const doc = {
    documentElement: {clientWidth: 100, clientHeight: 100},
    defaultView: {getComputedStyle(element) {
      return {visibility: 'visible', pointerEvents: 'auto',
        stroke: marker === 'style-stroke' && element.selected ? 'rgb(0, 0, 0)' : 'none',
        strokeWidth: marker === 'style-stroke' && element.selected ? '2px' : '0px',
        backgroundColor: element === complete && clicks.length ? 'rgb(65, 210, 107)' : 'rgb(136, 136, 136)'};
    }},
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    elementFromPoint() { return complete; },
    querySelectorAll(selector) {
      if (selector === '.area_tit') return labels;
      if (selector === '#ez_canvas') return [map];
      if (selector.startsWith('#ez_canvas rect')) return marker === 'class' ? seats.filter(seat => seat.selected) : [];
      if (selector === 'a#nextTicketSelection') return [complete];
      if (selector === 'a#nextPayment') return nextVisible ? [next] : [];
      if (selector.includes('a#nextPayment')) return nextVisible ? [next] : [];
      if (selector === '#ez_canvas, .seat_name, .area_tit') return [map];
      return [];
    }
  };
  const box = (y = 0) => ({left: 0, right: 10, top: y, bottom: y + 10, width: 10, height: 10});
  const base = {ownerDocument: doc, getClientRects: () => [{}],
    getBoundingClientRect: () => box(), scrollIntoView() {}, contains: () => true};
  const map = {...base, querySelectorAll: () => [], closest: () => null};
  const complete = {...base, closest: () => null,
    click() { completed++; nextVisible = true; }};
  const next = {...base, isConnected: true, closest: () => null,
    click() { paid++; this.isConnected = false; }};
  const makeSeats = (count, area) => Array.from({length: Math.max(1, count) + greyCount}, (_, i) => ({
    ...base,
    getClientRects() { work.layoutReads++; return this.hidden ? [] : [{}]; },
    selected: false,
    isConnected: true,
    getBoundingClientRect: () => box(i * 20),
    getAttribute(name) { return name === 'data-seat-id' ? String(i + 1) :
      name === 'fill' ? (i < count ? '#ff0000' : '#dddddd') :
      name === 'stroke' && marker === 'attribute-stroke' ? (this.selected ? '#000000' : 'none') : null; },
    querySelector: () => null,
    closest(selector) { return selector === '#ez_canvas' ? map : null; },
    matches() { return marker === 'class' && this.selected; },
    dispatchEvent() { this.selected = true; clicks.push(area ? area + (i + 1) : i + 1); }
  }));
  let seats = makeSeats(size);
  const labels = inventory.map((count, i) => {
    const name = 'ABCD'[i];
    return {...base, textContent:name, closest: () => null, parentElement: {
      textContent:name, getAttribute: () => null, closest: () => null,
      click() {
        const pass = visited.filter(id => id === name).length;
        if (pass && (!Array.isArray(count) || pass >= count.length)) throw new Error('Unexpected extra pass');
        visited.push(name);
        if (count === 'hidden') seats = makeSeats(0, name).map(seat => ({...seat, hidden: true}));
        else seats = count === null ? [] : makeSeats(Array.isArray(count) ? count[pass] : count, name);
      }
    }};
  });
  map.querySelectorAll = selector => {
    if (selector !== 'rect') return [];
    scans++;
    return seats;
  };
  const storage = new Map();
  const context = {
    document: doc,
    melonAreaList: value => value,
    sessionStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)},
    performance: {now: () => quickTimeout ? Date.now() * 3000 : performance.now()},
    setTimeout: (callback, delay) => setTimeout(callback, quickTimeout ? Math.min(delay, 5) : delay),
    clearTimeout, setInterval, clearInterval,
    AbortController, queueMicrotask,
    Event, MouseEvent: class MouseEvent {},
    MutationObserver: class MutationObserver {
      constructor(callback) { work.observers++; this.callback = callback; }
      observe() { observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    }
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  return {run: count => context.melonSeatSelection.run(labels.map(l => l.textContent), () => {}, 'top', false, count),
    visited, work,
    observers, stop: context.melonSeatSelection.stop,
    get scans() { return scans; },
    update(count) {
      seats = makeSeats(count);
      for (const notify of observers) notify();
    },
    clicks, get completed() { return completed; }, get paid() { return paid; }};
}

test('ready map skips grey seat layout checks and creates no wait observers', async t => {
  const page = seatPage(2, false, 'class', [], 2000);
  await page.run(2);
  assert.deepEqual(page.clicks, [1, 2]);
  assert.equal(page.paid, 1);
  t.diagnostic(JSON.stringify(page.work));
  assert.ok(page.work.layoutReads < 20);
  assert.equal(page.work.observers, 0);
});

test('a burst of map updates triggers a leading scan and keeps the final change', async () => {
  const page = seatPage(0);
  const result = page.run(1);
  assert.equal(page.scans, 1);
  page.update(0);
  assert.equal(page.scans, 2);
  for (let i = 0; i < 100; i++) page.update(0);
  page.update(1);
  assert.match(await result, /다음 버튼을 눌렀습니다/);
  assert.ok(page.scans < 10);
  assert.deepEqual(page.clicks, [1]);
  assert.equal(page.observers.size, 0);
});

test('stop cancels a queued rescan before it can select a seat', async () => {
  const page = seatPage(0);
  const result = page.run(1);
  page.update(0);
  page.update(1);
  page.stop();
  assert.match(await result, /중지/);
  assert.equal(page.observers.size, 0);
  assert.deepEqual(page.clicks, []);
});

test('takes both seats in the first area when possible', async () => {
  const page = seatPage(0, true, 'class', [2, 1, 1, 1]);
  await page.run(2);
  assert.deepEqual(page.visited, ['A']);
  assert.deepEqual(page.clicks, ['A1', 'A2']);
  assert.equal(page.completed, 1);
});

test('keeps the first seat and searches through the fourth area for the second seat', async () => {
  const page = seatPage(0, true, 'attribute-stroke', [1, 0, 0, 1]);
  await page.run(2);
  assert.deepEqual(page.visited, ['A', 'B', 'C', 'D']);
  assert.deepEqual(page.clicks, ['A1', 'D1']);
  assert.equal(page.completed, 1);
});

for (const inventory of [[1], [1, 0], [0, 1, 0, 0], [0, 0, 0, 1]]) {
  test('finishes with one seat at the last configured area: ' + inventory, async () => {
    const page = seatPage(0, true, 'class', inventory);
    const result = await page.run(2);
    assert.deepEqual(page.visited, Array.from('ABCD').slice(0, inventory.length));
    assert.equal(page.clicks.length, 1);
    assert.equal(page.completed, 1, result);
    assert.equal(page.paid, 1);
    assert.match(result, /1석/);
  });
}

for (const count of [1, 3, 4]) {
  test(`selects ${count} distinct seats before moving to the price step`, async () => {
    const page = seatPage();
    const result = await page.run(count);
    assert.deepEqual(page.clicks, Array.from({length: count}, (_, i) => i + 1));
    assert.equal(page.completed, 1);
    assert.equal(page.paid, 1);
    assert.match(result, /다음 버튼을 눌렀습니다/);
  });
}

test('rejects a request above the four-seat limit', async () => {
  const page = seatPage();
  assert.match(await page.run(5), /1~4|1∼4/);
  assert.deepEqual(page.clicks, []);
  assert.equal(page.completed, 0);
});

test('continues with two of three seats when only the current area is used', async () => {
  const page = seatPage(2, true);
  const result = await page.run(3);
  assert.deepEqual(page.clicks, [1, 2]);
  assert.equal(page.completed, 1);
  assert.equal(page.paid, 1);
  assert.match(result, /2석/);
});

test('fills three seats across areas without opening unnecessary ranks', async () => {
  const page = seatPage(0, true, 'class', [1, 0, 2, 1]);
  await page.run(3);
  assert.deepEqual(page.visited, ['A','B','C']);
  assert.deepEqual(page.clicks, ['A1','C1','C2']);
  assert.equal(page.completed, 1);
});

test('keeps three of four requested seats when the last rank is empty', async () => {
  const page = seatPage(0, true, 'style-stroke', [2, 0, 1, 0]);
  const result = await page.run(4);
  assert.deepEqual(page.visited, ['A','B','C','D']);
  assert.deepEqual(page.clicks, ['A1','A2','C1']);
  assert.equal(page.completed, 1, result);
  assert.match(result, /3석/);
});

test('does not continue with zero seats, and starts the next pass', async () => {
  const page = seatPage(0, true, 'class', [[0, 4], 0]);
  await page.run(4);
  assert.deepEqual(page.visited, ['A','B','A']);
  assert.deepEqual(page.clicks, ['A1','A2','A3','A4']);
  assert.equal(page.completed, 1);
});

for (const lastArea of [null, 'hidden']) {
  test('an unconfirmed final map prevents partial submission: ' + lastArea, async () => {
    const page = seatPage(0, true, 'class', [1, lastArea]);
    await page.run(2);
    assert.deepEqual(page.visited, ['A', 'B']);
    assert.deepEqual(page.clicks, ['A1']);
    assert.equal(page.completed, 0);
    assert.equal(page.paid, 0);
  });
}

for (const marker of ['attribute-stroke', 'style-stroke']) {
  test(`recognizes the second selected seat by its ${marker} outline`, async () => {
    const page = seatPage(2, true, marker);
    const result = await page.run(2);
    assert.deepEqual(page.clicks, [1, 2]);
    assert.equal(page.completed, 1);
    assert.equal(page.paid, 1);
    assert.match(result, /다음 버튼을 눌렀습니다/);
  });
}
