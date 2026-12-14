const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const scriptPath = path.join(__dirname, '..', 'booking-page.js');

function harness(startAt, buttonPresent = true, config = {h: 19, m: 59, s: 59, ms: 950}) {
  let now = startAt;
  let nextTimer = 1;
  const timers = new Map();
  const observers = new Set();
  const notify = () => { for (const callback of observers) callback(); };
  const calls = [];
  let clickHandler;
  const button = {
    clicks: 0,
    getAttribute(name) {
      return {
        'data-prodid': '214071',
        'data-prodtypecode': 'PT0001',
        'data-autheTypeCode': '',
        'data-authyn': null
      }[name] ?? null;
    },
    click() {
      this.clicks++;
      clickHandler?.call(this);
    }
  };
  const document = {
    currentButton: buttonPresent ? button : null,
    get button() { return this.currentButton; },
    set button(value) { this.currentButton = value; notify(); },
    buttonReads: 0,
    readyState: 'complete',
    addEventListener() {},
    querySelector(selector) {
      if (selector === '#ticketReservation_Btn') { this.buttonReads++; return this.button; }
      if (selector === '#tciketProcessBox_preSaleAutheTypeCode') return {value: ''};
      return null;
    }
  };
  const jq = target => {
    if (target === document) return {
      off(_event, _selector) { clickHandler = undefined; return this; },
      on(_event, _selector, handler) { clickHandler = handler; return this; }
    };
    if (target === '#tciketProcessBox_preSaleAutheTypeCode') return {val: () => ''};
    throw new Error('unexpected jQuery target');
  };
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const source = fs.readFileSync(scriptPath, 'utf8');
  const windowListeners = new Map();
  const window = {
    addEventListener(type, handler) { windowListeners.set(type, handler); },
    dispatchEvent(event) { windowListeners.get(event.type)?.(event); }
  };
  const context = {
    document, Date: ClockDate, $: jq,
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    },
    window,
    CustomEvent: class CustomEvent {
      constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
    },
    require: (_modules, callback) => callback({service: {
      reservationInit: params => calls.push(params)
    }}),
    commonCode: {POC_CODE_PC: 'SC0002', RESERVATION_CLASS_TYPE_DEFAULT: 'D'},
    setInterval(callback, delay) {
      const id = nextTimer++;
      timers.set(id, {callback, delay, next: now + delay, repeat: true});
      return id;
    },
    clearInterval(id) { timers.delete(id); },
    setTimeout(callback, delay) {
      const id = nextTimer++;
      timers.set(id, {callback, delay, next: now + delay, repeat: false});
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    console: {log() {}}
  };
  context.globalThis = context;
  vm.runInNewContext(source, context, {filename: scriptPath});
  if (config) window.dispatchEvent({type: 'melon-booking-time-config', detail: config});

  function advanceTo(target) {
    while (true) {
      const due = [...timers].sort((a, b) => a[1].next - b[1].next)[0];
      if (!due || due[1].next > target) break;
      now = due[1].next;
      if (due[1].repeat) due[1].next += due[1].delay;
      else timers.delete(due[0]);
      due[1].callback();
    }
    now = target;
  }
  return {document, button, calls, advanceTo, observers, notify, timers,
    configure: detail => window.dispatchEvent({type: 'melon-booking-time-config', detail})};
}

test('clicks once after the configured 19:59:59.950 PC time and calls Melon reservation service', () => {
  const day = new Date(2030, 0, 2);
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 19, 59, 59, 500).getTime();
  const page = harness(start);
  page.advanceTo(new Date(2030, 0, 2, 19, 59, 59, 949).getTime());
  assert.equal(page.button.clicks, 0);
  page.advanceTo(new Date(2030, 0, 2, 19, 59, 59, 950).getTime());
  assert.equal(page.button.clicks, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(page.calls)), [{
    prodId: '214071', prodTypeCode: 'PT0001', pocCode: 'SC0002',
    btnType: 'B', autheTypeCode: '', authYn: null, processType: 'D'
  }]);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 1, 0).getTime());
  assert.equal(page.button.clicks, 1);
});

test('opening a performance page after today’s target time does not click immediately', () => {
  const start = new Date(2030, 0, 2, 20, 0, 1, 0).getTime();
  const page = harness(start);
  page.advanceTo(start + 1000);
  assert.equal(page.button.clicks, 0);
  assert.equal(page.calls.length, 0);
});

test('waits for the booking button if it appears shortly after the target time', () => {
  const start = new Date(2030, 0, 2, 19, 59, 59, 900).getTime();
  const page = harness(start, false);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 0, 0).getTime());
  assert.equal(page.button.clicks, 0);
  page.document.button = page.button;
  assert.equal(page.button.clicks, 1);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 0, 100).getTime());
  assert.equal(page.button.clicks, 1);
});

test('a disabled button wakes on enable with no periodic queries or duplicate clicks', () => {
  const start = new Date(2030, 0, 2, 19, 59, 59, 900).getTime();
  const page = harness(start);
  page.button.disabled = true;
  page.advanceTo(start + 800);
  assert.equal(page.document.buttonReads, 1);
  page.button.disabled = false;
  page.notify();
  page.notify();
  assert.equal(page.button.clicks, 1);
  assert.equal(page.observers.size, 0);
  assert.equal(page.timers.size, 0);
});

for (const mode of ['cancel', 'expire']) {
  test(mode + ' releases the late button listener and prevents clicks', () => {
    const start = new Date(2030, 0, 2, 19, 59, 59, 900).getTime();
    const page = harness(start, false);
    page.advanceTo(start + 60);
    assert.equal(page.observers.size, 1);
    if (mode === 'cancel') page.configure(null);
    else page.advanceTo(start + 1051);
    assert.equal(page.observers.size, 0);
    assert.equal(page.timers.size, 0);
    page.document.button = page.button;
    assert.equal(page.button.clicks, 0);
  });
}

test('does not click if the button appears long after the configured time', () => {
  const start = new Date(2030, 0, 2, 19, 59, 59, 900).getTime();
  const page = harness(start, false);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 1, 100).getTime());
  page.document.button = page.button;
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 1, 200).getTime());
  assert.equal(page.button.clicks, 0);
});

test('uses the four values delivered by the extension instead of a hardcoded time', () => {
  const start = new Date(2030, 0, 2, 21, 12, 34, 300).getTime();
  const page = harness(start, true, {h: 21, m: 12, s: 34, ms: 567});
  page.advanceTo(new Date(2030, 0, 2, 21, 12, 34, 566).getTime());
  assert.equal(page.button.clicks, 0);
  page.advanceTo(new Date(2030, 0, 2, 21, 12, 34, 600).getTime());
  assert.equal(page.button.clicks, 1);
});

test('does not schedule a click until the extension supplies a time', () => {
  const start = new Date(2030, 0, 2, 19, 59, 59, 500).getTime();
  const page = harness(start, true, null);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 0, 0).getTime());
  assert.equal(page.button.clicks, 0);
});

test('cancelling the time setting stops the pending click', () => {
  const start = new Date(2030, 0, 2, 19, 59, 59, 500).getTime();
  const page = harness(start);
  page.configure(null);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 0, 0).getTime());
  assert.equal(page.button.clicks, 0);
});

test('receiving the same saved time again still clicks only once', () => {
  const start = new Date(2030, 0, 2, 19, 59, 59, 500).getTime();
  const config = {h: 19, m: 59, s: 59, ms: 950};
  const page = harness(start, true, config);
  page.configure(config);
  page.advanceTo(new Date(2030, 0, 2, 20, 0, 1, 0).getTime());
  assert.equal(page.button.clicks, 1);
  assert.equal(page.calls.length, 1);
});
