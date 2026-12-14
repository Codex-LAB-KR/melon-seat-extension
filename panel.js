(() => {
  if (document.getElementById("melon-seat-extension-panel")) return;
  const host = document.createElement("div");
  host.id = "melon-seat-extension-panel";
  host.style.cssText = "all:initial;position:fixed;left:12px;bottom:12px;z-index:2147483647";
  const shadow = host.attachShadow({mode: "closed"});
  shadow.innerHTML = `<style>
    * { box-sizing: border-box }
    [hidden], output:empty { display:none }
    section {
      width: min(232px, 100vw - 24px); max-height: calc(100vh - 24px); overflow:auto;
      background: #fafaf7; border-radius: 14px; box-shadow: 0 6px 26px #112f2b33, 0 0 0 1px #123b331a;
      font: 13px/1.45 "Segoe UI", "Malgun Gothic", sans-serif; letter-spacing: -.3px; color: #163a32;
    }
    section.folded { width: max-content; border-radius: 12px }
    header, button, summary, .options, .rank { display:flex; align-items:center }
    header { position:sticky; top:0; background:linear-gradient(112deg,#0b302e,#115448);
      color:white; gap:6px; padding:7px 9px 7px 11px; font-weight:700 }
    .ticket { width:23px; height:23px }
    button, select, summary { cursor:pointer }
    button, input, select { font:inherit; letter-spacing:inherit; min-width:0; color:inherit; border-radius: 7px }
    button { justify-content:center; border:0; background:#115646; font-weight:700; color:white; padding:0 }
    button:hover { background:#0b4035 }
    button:disabled { opacity:.62; cursor:default }
    #fold { width:26px; height:26px; background:transparent; margin-left:3px }
    #fold:hover { background:#ffffff24 }
    #fold[aria-expanded="false"] svg { transform:rotate(180deg) }
    #stop { font-size:11px; line-height:24px; padding:0 8px; background:#f2d399; color:#133932 }
    header span { flex:1; white-space:nowrap }
    form { padding:11px }
    .first { display:grid; grid-template-columns:minmax(0,1fr) 75px; gap:6px }
    input, select { border:1px solid #cedbd5; background:white; padding:0 6px; width:100%; height:32px }
    input:focus, select:focus, button:focus-visible, summary:focus-visible { outline:2px solid #d4a457; outline-offset:1px }
    .rank { border:1px solid #cedbd5; border-radius:7px; background:white; padding-left:8px;
      color:#256252; font-size:11px; font-weight:700; white-space:nowrap; gap:3px }
    .rank input { border:none; height:30px; font-size:13px; font-weight:400; color:#163a32 }
    .rank:focus-within { border-color:#24715f; box-shadow:0 0 0 2px #19625116 }
    .rank input:focus { outline:none }
    summary { list-style:none; gap:5px; font-size:12px; color:#44685e; padding:7px 0 }
    summary::before { content:""; width:5px; height:5px; border:solid currentColor; border-width:0 1.5px 1.5px 0;
      transform:rotate(-45deg); margin:0 4px 0 2px }
    details[open] summary::before { transform:rotate(45deg) }
    details .rank { margin-bottom:6px }
    .options { gap:7px }
    .options label { flex:1; min-width:0; font-weight:600; font-size:11px; color:#4d665e }
    .options label:first-child { flex:1.85 }
    select { display:block; margin-top:3px; height:30px; font-size:12px; color:#173d34; font-weight:400 }
    output { display:block; font-size:12px; color:#325b50; border-top:1px solid #dae5de;
      margin-top:9px; padding-top:8px; overflow-wrap:anywhere; word-break:keep-all }
  </style>
  <section>
    <header>
      <svg class="ticket" aria-hidden="true" viewBox="0 0 36 36" fill="none">
      <g transform="rotate(-16 18 18)">
        <path d="M5 7.5h26a2 2 0 0 1 2 2V15a3 3 0 0 0 0 6v5.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V21a3 3 0 0 0 0-6V9.5a2 2 0 0 1 2-2Z" fill="#f1cf8e"/>
        <path d="m14 11 1.9 5 5.1 2-5.1 1.9L14 25l-2-5.1L7 18l5-2Z" fill="#113e37"/>
        <path d="M24 8v20" stroke="#113e37" stroke-width="1.6" stroke-dasharray="3 2"/>
      </g></svg>
      <span>좌석 선택</span>
      <button type="button" id="stop" hidden>대기 중지</button>
      <button type="button" id="fold" aria-controls="controls" aria-expanded="true" aria-label="패널 접기" title="패널 접기">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.6"/></svg>
      </button>
    </header>
    <form id="controls">
      <div class="first">
        <label class="rank">1순위<input class="rank-area" aria-label="1순위 구역" placeholder="구역 이름" title="이미 열린 구역은 비워 두세요."></label>
        <button type="submit">좌석 선택</button>
      </div>
      <details>
        <summary>2~4순위 구역</summary>
        <label class="rank">2순위<input class="rank-area" aria-label="2순위 구역" placeholder="구역 이름"></label>
        <label class="rank">3순위<input class="rank-area" aria-label="3순위 구역" placeholder="구역 이름"></label>
        <label class="rank">4순위<input class="rank-area" aria-label="4순위 구역" placeholder="구역 이름"></label>
      </details>
      <div class="options">
        <label>무대 방향<select class="stage-direction">
          <option value="auto">자동 감지</option><option value="top">무대가 위쪽</option>
          <option value="bottom">무대가 아래쪽</option><option value="left">무대가 왼쪽</option>
          <option value="right">무대가 오른쪽</option>
        </select></label>
        <label>좌석 수<select class="seat-count">
          <option value="1">1개</option><option value="2">2개</option>
          <option value="3">3개</option><option value="4">4개</option>
        </select></label>
      </div>
      <output role="status"></output>
    </form>
  </section>`;
  const form = shadow.querySelector("form");
  const inputs = [...shadow.querySelectorAll(".rank-area")];
  const button = form.querySelector("button[type=submit]");
  const fold = shadow.querySelector("#fold");
  fold.addEventListener("click", () => {
    form.hidden = !form.hidden;
    shadow.querySelector("section").classList.toggle("folded", form.hidden);
    fold.setAttribute("aria-expanded", String(!form.hidden));
    fold.title = form.hidden ? "패널 펼치기" : "패널 접기";
    fold.setAttribute("aria-label", fold.title);
  });
  const output = shadow.querySelector("output");
  const stopButton = shadow.querySelector("#stop");
  function updateState() {
    stopButton.hidden = !melonSeatSelection.running;
    button.disabled = melonSeatSelection.running;
  }
  stopButton.addEventListener("click", () => melonSeatSelection.stop());
  document.addEventListener("melon-seat-running", updateState);
  updateState();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    try {
      output.textContent = await melonSeatSelection.run(inputs.map(input => input.value), msg => { output.textContent = msg; },
        shadow.querySelector(".stage-direction").value, false, Number(shadow.querySelector(".seat-count").value));
    } finally {
      button.disabled = false;
    }
  });
  document.body.append(host);

  let used = melonSeatSelection.running;
  let autoRun = false;
  document.addEventListener("melon-seat-running", () => {
    if (melonSeatSelection.running) used = true;
  });
  chrome.storage.onChanged.addListener((changes, store) => {
    if (store === "local" && changes.autoSeatPreset) {
      // Settings saved in an open popup apply to the next booking window.
      used = true;
      if (autoRun && !changes.autoSeatPreset.newValue) melonSeatSelection.stop();
    }
  });
  async function startSavedArea() {
    try {
      const {autoSeatPreset} = await chrome.storage.local.get("autoSeatPreset");
      const areas = melonAreaList(autoSeatPreset?.areas ?? autoSeatPreset?.area);
      if (!areas.length || used || melonSeatSelection.running) return;
      used = true;
      autoRun = true;
      inputs.forEach((input, i) => { input.value = areas[i] || ""; });
      const direction = shadow.querySelector(".stage-direction");
      direction.value = autoSeatPreset.direction || "auto";
      const seatCount = Number(autoSeatPreset.seatCount) || 1;
      shadow.querySelector(".seat-count").value = String(seatCount);
      output.textContent = await melonSeatSelection.run(areas, msg => { output.textContent = msg; },
        direction.value || "auto", true, seatCount);
    } catch {
      output.textContent = "자동 시작 설정을 읽지 못했습니다. 좌석 선택 버튼을 이용하세요.";
    } finally {
      autoRun = false;
    }
  }
  startSavedArea();
})();

