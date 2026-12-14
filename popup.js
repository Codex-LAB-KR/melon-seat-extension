async function findBookingTab() {
  const [active] = await chrome.tabs.query({active: true, currentWindow: true});
  const current = active?.url ? new URL(active.url) : null;
  if (!current || current.origin !== "https://ticket.melon.com" ||
      current.pathname === "/reservation/popup/onestop.htm") {
    return {tab: active};
  }

  const windows = await chrome.tabs.query({
    url: "https://ticket.melon.com/reservation/popup/onestop.htm*"
  });
  const popups = windows.filter(tab =>
    new URL(tab.url).pathname === "/reservation/popup/onestop.htm");
  const related = popups.filter(tab => tab.openerTabId === active.id);
  const candidates = related.length ? related : popups.filter(tab => tab.openerTabId == null);
  if (candidates.length === 1) return {tab: candidates[0]};
  if (candidates.length > 1) return {message: "예매 팝업이 여러 개입니다. 사용할 팝업 하나만 열어 주세요."};
  return {message: "이 페이지에서 연 좌석 선택 팝업을 찾지 못했습니다."};
}

document.querySelector("form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = document.querySelector("#seat-select");
  if (button.disabled) return;
  const status = document.querySelector("#status");
  const areas = readAreas();
  const seatCount = readSeatCount(status);
  if (!seatCount) return;
  button.disabled = true;
  try {
    status.textContent = "좌석을 찾는 중…";
    const {tab, message} = await findBookingTab();
    if (!tab) {
      status.textContent = message || "대상 탭을 찾지 못했습니다.";
      return;
    }
    const target = {tabId: tab.id};
    const runSelection = () => chrome.scripting.executeScript({
      target, func: (area, direction, count) => globalThis.melonSeatSelection
        ? globalThis.melonSeatSelection.run(area, undefined, direction, false, count)
        : {missingScript: true},
      args: [areas, directionField.value, seatCount]
    });
    let [outcome] = await runSelection();
    // Windows opened before installation may lack the manifest content scripts.
    if (outcome?.result?.missingScript) {
      await chrome.scripting.executeScript({target, files: ["area-priorities.js", "seat-selection.js"]});
      [outcome] = await runSelection();
    }
    status.textContent = outcome?.result || "예매창 상태를 확인하세요.";
  } catch {
    status.textContent = "예매창에 접근할 수 없습니다. 팝업을 다시 확인하세요.";
  } finally {
    button.disabled = false;
  }
});


// These settings belong to the extension and can be edited before a booking window exists.
const areaFields = [...document.querySelectorAll(".rank-area")];
const readAreas = () => melonAreaList(areaFields.map(field => field.value));
const directionField = document.querySelector("#stage-direction");
const seatCountField = document.querySelector("#seat-count");
const timeFields = [
  document.querySelector("#click-hour"),
  document.querySelector("#click-minute"),
  document.querySelector("#click-second"),
  document.querySelector("#click-millisecond")
];
const save = document.querySelector("#save-settings");
const clear = document.querySelector("#clear-settings");
const saved = document.querySelector("#saved");
const settingsStatus = document.querySelector("#settings-status");
let edited = false;
for (const field of [...areaFields, directionField, seatCountField, ...timeFields]) {
  field.addEventListener("input", () => { edited = true; settingsStatus.textContent = ""; });
}

const timeHint = document.querySelector("#time-hint");
const clock = document.querySelector("#pc-clock");
const shortcuts = document.querySelector("#time-shortcuts");
const widths = [2, 2, 2, 3];
const limits = [23, 59, 59, 999];
const pad = (n, width = 2) => String(n).padStart(width, "0");
const formatTime = ({h,m,s,ms}) => [pad(h), pad(m), pad(s)].join(":") + "." + pad(ms, 3);

function showSettings(areaPreset, timePreset) {
  const areas = melonAreaList(areaPreset?.areas ?? areaPreset?.area);
  clear.hidden = !areaPreset && !timePreset;
  if (clear.hidden) {
    saved.textContent = "";
    return;
  }
  saved.textContent = [
    timePreset ? formatTime(timePreset) : "자동 클릭 꺼짐",
    areas.length ? areas.join(" → ") : "구역 미지정",
    (areaPreset?.seatCount || 1) + "석"
  ].join("  ·  ");
}

function writeTime(time) {
  const digits = time ? [time.h, time.m, time.s, time.ms] : [];
  timeFields.forEach((field, i) => { field.value = time ? pad(digits[i], widths[i]) : ""; });
  updateClock();
}

// An empty clock is an explicit opt-out. An incomplete or invalid one must block saving.
function readTime(report = false) {
  const digits = timeFields.map(field => field.value.trim());
  if (digits.every(text => !text)) return null;
  const invalid = digits.findIndex((text, i) =>
    !/^\d+$/.test(text) || text.length > widths[i] || Number(text) > limits[i]);
  if (invalid !== -1) {
    if (report) {
      settingsStatus.textContent = "시각을 모두 입력하거나 ‘시간 비우기’를 눌러 주세요.";
      timeFields[invalid].focus();
    }
    return undefined;
  }
  const [h, m, s, ms] = digits.map(Number);
  return {h, m, s, ms};
}

function updateClock() {
  const now = new Date();
  clock.textContent = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => pad(n)).join(":");
  const time = readTime();
  for (const btn of document.querySelectorAll("[data-offset]")) btn.disabled = !time;
  if (!time) {
    timeHint.textContent = time === null ? "시간을 비우고 저장하면 자동 클릭을 건너뜁니다." :
      "24시간제로 입력하세요. 시각 전체를 붙여넣어도 됩니다.";
    return;
  }
  const diff = new Date(now).setHours(time.h, time.m, time.s, time.ms) - now.getTime();
  if (diff <= 0) {
    timeHint.textContent = "오늘 이미 지난 시각입니다. 자동 클릭하지 않습니다.";
    return;
  }
  const secs = Math.ceil(diff / 1000);
  timeHint.textContent = "설정 시각까지 " + [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60]
    .map(n => pad(n)).join(":");
}

function editTime(time) {
  edited = true;
  settingsStatus.textContent = "";
  writeTime(time);
}

function shiftTime(delta) {
  const time = readTime();
  if (!time) return;
  const total = ((time.h * 60 + time.m) * 60 + time.s) * 1000 + time.ms + delta;
  if (total < 0 || total >= 86400000) {
    settingsStatus.textContent = "오늘 안에서만 시간을 조절할 수 있습니다.";
    return;
  }
  editTime({h: Math.floor(total / 3600000), m: Math.floor(total / 60000) % 60,
    s: Math.floor(total / 1000) % 60, ms: total % 1000});
}

document.querySelector("#clear-time").addEventListener("click", () => editTime(null));
shortcuts.addEventListener("click", event => {
  const {hour, offset} = event.target.dataset;
  if (hour != null) editTime({h: Number(hour), m: 0, s: 0, ms: 0});
  if (offset != null) shiftTime(Number(offset));
});
timeFields.forEach((field, i) => {
  field.addEventListener("focus", () => field.select());
  field.addEventListener("click", () => field.select());
  field.addEventListener("input", () => {
    field.value = field.value.replace(/\D/g, "");
    if (field.value.length === widths[i] && Number(field.value) <= limits[i]) timeFields[i + 1]?.focus();
    updateClock();
  });
  field.addEventListener("blur", () => {
    if (field.value) field.value = pad(field.value, widths[i]);
  });
  field.addEventListener("keydown", event => {
    if (event.key === "Backspace" && !field.value) timeFields[i - 1]?.focus();
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const step = event.key === "ArrowUp" ? 1 : -1;
    if (readTime()) shiftTime([3600000, 60000, 1000, 1][i] * step);
    else {
      const range = limits[i] + 1;
      field.value = pad((Number(field.value) + step + range) % range, widths[i]);
      edited = true;
      updateClock();
    }
    field.select();
  });
  field.addEventListener("paste", event => {
    const text = event.clipboardData.getData("text").trim();
    if (/^\d{1,3}$/.test(text) && text.length <= widths[i]) return;
    event.preventDefault();
    const parts = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/) ||
      text.match(/^(\d{2})(\d{2})(\d{2})(\d{3})?$/);
    if (!parts || +parts[1] > 23 || +parts[2] > 59 || +parts[3] > 59) {
      settingsStatus.textContent = "예시처럼 입력해 주세요. 19:59:59.950";
      return;
    }
    editTime({h: +parts[1], m: +parts[2], s: Number(parts[3] || 0),
      ms: Number((parts[4] || "").padEnd(3, "0"))});
  });
});
updateClock();
setInterval(updateClock, 1000);

async function loadSettings() {
  save.disabled = true;
  try {
    const {autoSeatPreset, bookingTimePreset} =
      await chrome.storage.local.get(["autoSeatPreset", "bookingTimePreset"]);
    showSettings(autoSeatPreset, bookingTimePreset);
    if (!edited && autoSeatPreset) {
      const areas = melonAreaList(autoSeatPreset.areas ?? autoSeatPreset.area);
      areaFields.forEach((field, i) => { field.value = areas[i] || ""; });
      directionField.value = autoSeatPreset.direction || "auto";
      seatCountField.value = String(autoSeatPreset.seatCount || 1);
    }
    if (!edited) writeTime(bookingTimePreset);
  } catch {
    settingsStatus.textContent = "저장한 설정을 읽지 못했습니다.";
  } finally {
    save.disabled = false;
  }
}

function readSeatCount(status = settingsStatus) {
  const count = Number(seatCountField.value);
  if (!Number.isInteger(count) || count < 1 || count > 4) {
    status.textContent = "좌석 수는 1~4개 중에서 선택하세요.";
    seatCountField.focus();
    return null;
  }
  return count;
}

async function activePerformancePage() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id || !tab.url) return null;
  let page;
  try { page = new URL(tab.url); } catch { return null; }
  if (page.origin !== "https://ticket.melon.com" ||
      !page.pathname.startsWith("/performance/")) return null;
  page.hash = "";
  return {tab, pageUrl: page.href};
}

async function saveSettings() {
  const time = readTime(true);
  if (time === undefined) return;
  const seatCount = readSeatCount();
  if (!seatCount) return;
  save.disabled = clear.disabled = true;
  try {
    const autoSeatPreset = {areas: readAreas(), direction: directionField.value, seatCount};
    if (time === null) {
      await chrome.storage.local.set({autoSeatPreset, bookingTimePreset: null});
      showSettings(autoSeatPreset, null);
      settingsStatus.textContent = "좌석 설정을 저장했습니다. 예매하기는 직접 눌러 주세요.";
      return;
    }
    const page = await activePerformancePage();
    if (!page) {
      settingsStatus.textContent = "멜론티켓 공연 상세 페이지에서 저장하세요.";
      return;
    }
    const bookingTimePreset = {pageUrl: page.pageUrl, ...time};
    const target = new Date();
    target.setHours(time.h, time.m, time.s, time.ms);
    const targetPassed = Date.now() >= target.getTime();
    await chrome.storage.local.set({autoSeatPreset, bookingTimePreset});
    showSettings(autoSeatPreset, bookingTimePreset);
    try {
      const target = {tabId: page.tab.id};
      await chrome.scripting.executeScript({target, files: ["booking-page.js"], world: "MAIN"});
      await chrome.scripting.executeScript({target, files: ["booking-config.js"]});
      settingsStatus.textContent = targetPassed ?
        "설정은 저장했습니다. 오늘 클릭 시각은 이미 지났습니다." :
        "시간과 좌석 설정을 저장했습니다.";
    } catch {
      settingsStatus.textContent = "설정은 저장했습니다. 공연 페이지를 새로고침해 적용하세요.";
    }
  } catch {
    settingsStatus.textContent = "시간·구역·좌석 수를 저장하지 못했습니다.";
  } finally {
    save.disabled = clear.disabled = false;
  }
}

async function clearSettings() {
  save.disabled = clear.disabled = true;
  try {
    await chrome.storage.local.remove(["autoSeatPreset", "bookingTimePreset"]);
    areaFields.forEach(field => { field.value = ""; });
    writeTime(null);
    directionField.value = "auto";
    seatCountField.value = "1";
    showSettings(null, null);
    settingsStatus.textContent = "저장한 설정을 모두 해제했습니다.";
  } catch {
    settingsStatus.textContent = "저장 설정을 해제하지 못했습니다.";
  } finally {
    save.disabled = clear.disabled = false;
  }
}

save.addEventListener("click", saveSettings);
clear.addEventListener("click", clearSettings);
loadSettings();
