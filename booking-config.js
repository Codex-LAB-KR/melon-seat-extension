(() => {
  const configEvent = 'melon-booking-time-config';
  const requestEvent = 'melon-booking-config-request';

  if (window.melonBookingConfigRelay) return;

  let revision = 0;
  let lastPublished;

  function matchesPage(preset) {
    if (!preset?.pageUrl) return false;
    try {
      const saved = new URL(preset.pageUrl);
      const current = new URL(location.href);
      if (saved.origin !== current.origin || saved.pathname !== current.pathname) return false;
      const prodId = saved.searchParams.get('prodId');
      return prodId ? prodId === current.searchParams.get('prodId') :
        saved.search === current.search;
    } catch {
      return false;
    }
  }

  function send(preset, force) {
    const detail = matchesPage(preset) ? {
      h: preset.h, m: preset.m, s: preset.s, ms: preset.ms
    } : null;
    const serialized = JSON.stringify(detail);
    if (!force && serialized === lastPublished) return;
    lastPublished = serialized;
    window.dispatchEvent(new CustomEvent(configEvent, {detail}));
  }

  async function publish(force = false) {
    const currentRevision = ++revision;
    try {
      const {bookingTimePreset} = await chrome.storage.local.get('bookingTimePreset');
      if (currentRevision === revision) send(bookingTimePreset, force);
    } catch {
      if (currentRevision === revision) send(null, true);
    }
  }

  window.melonBookingConfigRelay = {publish};
  window.addEventListener(requestEvent, () => publish(true));
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.bookingTimePreset) return;
    revision++;
    send(changes.bookingTimePreset.newValue);
  });
  publish();
})();
