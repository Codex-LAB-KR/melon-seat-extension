const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'booking-config.js'), 'utf8');

test('relays the saved PC time only to its performance and cancels on removal', async () => {
  const pageUrl = 'https://ticket.melon.com/performance/index.htm?prodId=214071';
  const listeners = new Map();
  const received = [];
  let onStorageChange;
  let preset = {pageUrl, h: 6, m: 3, s: 36, ms: 990};
  const window = {
    addEventListener(type, handler) {
      const handlers = listeners.get(type) || [];
      handlers.push(handler);
      listeners.set(type, handlers);
    },
    dispatchEvent(event) {
      for (const handler of listeners.get(event.type) || []) handler(event);
    }
  };
  window.addEventListener('melon-booking-time-config', event => received.push(event.detail));
  const context = {
    window,
    location: {href: pageUrl + '&from=search'},
    URL,
    CustomEvent: class CustomEvent {
      constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
    },
    chrome: {
      storage: {
        local: {get: async () => ({bookingTimePreset: preset})},
        onChanged: {addListener: listener => { onStorageChange = listener; }}
      }
    }
  };
  vm.runInNewContext(source, context);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(received)), [{h: 6, m: 3, s: 36, ms: 990}]);

  // An older read must not restore a click after a storage change cancels it.
  window.dispatchEvent(new context.CustomEvent('melon-booking-config-request'));
  preset = {pageUrl: pageUrl.replace('214071', '999999'), h: 7, m: 0, s: 0, ms: 0};
  onStorageChange({bookingTimePreset: {newValue: preset}}, 'local');
  assert.equal(received.at(-1), null);
  await flush();
  assert.equal(received.at(-1), null);

  preset = undefined;
  onStorageChange({bookingTimePreset: {newValue: undefined}}, 'local');
  await flush();
  window.dispatchEvent(new context.CustomEvent('melon-booking-config-request'));
  await flush();
  assert.equal(received.at(-1), null);
});
