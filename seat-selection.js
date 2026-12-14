(() => {
  if (globalThis.melonSeatSelection) return;
  const emptyArea = Symbol("empty area");
  const selectionFinished = Symbol("selection finished");
  const completedKey = "melonSeatExtension.completed.v1";
  function completedHere() {
    return sessionStorage.getItem(completedKey) === "1";
  }
  function laterStepVisible() {
    return elements("a#nextPayment").length > 0;
  }
  const selectedSeat = '[aria-selected="true"], [aria-pressed="true"], [data-selected="true"], .selected, .seat_selected';
  const selectedSelector = selectedSeat.split(", ").map(selector => "#ez_canvas rect" + selector).join(", ");
  function selectedSeatCount() {
    return elements(selectedSelector).length;
  }
  function seatOutline(rect) {
    const style = rect.ownerDocument.defaultView.getComputedStyle(rect);
    return [rect.getAttribute("stroke"), rect.getAttribute("stroke-width"),
      style.stroke, style.strokeWidth].join("|");
  }
  function explicitlySoldOut(link) {
    if (!link) return false;
    const text = [link.textContent, link.title, link.getAttribute("aria-label")].filter(Boolean).join(" ");
    return /(?:^|[\s(·])매진(?!\s*임박)(?:$|[\s)·])|잔여\s*(?:좌석|석)?\s*[:：]?\s*0\s*(?:석|석이|매)|(?:^|[\s(])0\s*석(?:$|[\s)])/u.test(text);
  }
  let busy = false;
  let stopped = false;
  function stop() {
    stopped = true;
    document.dispatchEvent(new Event("melon-seat-check"));
  }
  function checkRunning() {
    if (stopped) throw new Error("좌석 대기를 중지했습니다.");
  }

  function visible(element) {
    return element.getClientRects().length > 0 &&
      element.ownerDocument.defaultView.getComputedStyle(element).visibility !== "hidden";
  }

  // Re-read the frame tree at each step because opening an area can replace it.
  function elements(selector, doc = document) {
    const found = [...doc.querySelectorAll(selector)].filter(visible);
    for (const frame of doc.querySelectorAll("iframe, frame")) {
      if (!visible(frame)) continue;
      const child = frame.contentDocument;
      if (child) found.push(...elements(selector, child));
    }
    return found;
  }

  function areaLink(name, labels = elements(".area_tit")) {
    const exact = labels.filter(label => label.textContent.trim() === name);
    const areaCode = text => text.trim().replace(/\s*구역$/u, "").trimEnd().toUpperCase();
    const code = areaCode(name);
    let matches = exact;
    if (!matches.length && code) {
      const named = labels.map(label => ({label, code: areaCode(label.textContent)}));
      matches = named.filter(area => area.code === code).map(area => area.label);
      if (!matches.length) {
        matches = named.filter(area => {
          if (!area.code.endsWith(code)) return false;
          const prefix = area.code.slice(0, -code.length);
          return !(/[A-Z0-9]$/.test(prefix) && /^[A-Z0-9]/.test(code));
        }).map(area => area.label);
      }
    }
    if (matches.length > 1) throw new Error("같은 이름의 구역이 여러 개입니다. 구역 이름을 더 자세히 입력하세요.");
    return matches[0]?.parentElement;
  }

  // Button state may change inside a newly navigated seat or price iframe.
  function waitForButton(read, timeout) {
    checkRunning();
    const immediate = read();
    if (immediate) return Promise.resolve(immediate);
    return new Promise((resolve, reject) => {
      const observed = new WeakSet();
      const listeners = new AbortController();
      const observer = new MutationObserver(onChange);
      const deadline = timeout == null ? null : setTimeout(() => {
        if (queued != null) check();
        if (!done) finish();
      }, timeout);
      // Hit testing can also change with layout alone, without a DOM mutation.
      const layoutCheck = setInterval(onChange, 250);
      let done = false;
      let queued;
      let nextCheck = -Infinity;

      document.addEventListener("melon-seat-check", check, {signal: listeners.signal});

      function watch(doc) {
        if (!observed.has(doc)) {
          observed.add(doc);
          observer.observe(doc, {subtree: true, attributes: true, childList: true});
          for (const type of ["load", "transitionend", "animationend"]) {
            doc.addEventListener(type, onChange, {capture: true, signal: listeners.signal});
          }
        }
        for (const frame of doc.querySelectorAll("iframe, frame")) {
          if (frame.contentDocument) watch(frame.contentDocument);
        }
      }

      function finish(button, error) {
        done = true;
        observer.disconnect();
        listeners.abort();
        clearInterval(layoutCheck);
        clearTimeout(queued);
        clearTimeout(deadline);
        if (error) reject(error);
        else resolve(button);
      }

      // React immediately after idle, then combine bursts into one scan per frame.
      function onChange() {
        if (done || queued != null) return;
        const delay = nextCheck - performance.now();
        if (delay <= 0) check();
        else queued = setTimeout(check, delay);
      }

      function check() {
        if (done) return;
        clearTimeout(queued);
        queued = undefined;
        const started = performance.now();
        try {
          checkRunning();
          watch(document);
          const button = read();
          if (button) finish(button);
          else {
            const ended = performance.now();
            // On large maps leave the page time to paint between costly scans.
            nextCheck = Math.max(started + 16, ended + Math.min(ended - started, 80));
          }
        } catch (error) {
          finish(undefined, error);
        }
      }
      watch(document);
    });
  }

  function seatMap() {
    const maps = elements("#ez_canvas");
    if (maps.length > 1) throw new Error("좌석 지도가 여러 개 열려 있습니다.");
    return maps[0];
  }

  const disabledButton = '[disabled], [aria-disabled="true"], [inert], .disabled, .btn_disabled';

  function completionState() {
    const links = elements("a#nextTicketSelection");
    if (links.length !== 1) return null;
    const link = links[0];
    const view = link.ownerDocument.defaultView;
    const style = view.getComputedStyle(link);
    // The ticket UI can paint its state on either the anchor or its button wrapper.
    const backgrounds = [style.backgroundColor];
    const wrapper = link.closest(".button");
    if (wrapper) backgrounds.push(view.getComputedStyle(wrapper).backgroundColor);
    const green = backgrounds.some(color => ["rgb(65, 210, 107)", "rgb(124, 206, 119)"].includes(color));
    const grey = backgrounds.includes("rgb(136, 136, 136)") && !green;
    return {link, disabled: grey || !!link.closest(disabledButton) || style.pointerEvents === "none", green};
  }

  function unobstructed(element) {
    const rect = element.getBoundingClientRect();
    let doc = element.ownerDocument;
    let target = element;
    let x = (Math.max(0, rect.left) + Math.min(doc.documentElement.clientWidth, rect.right)) / 2;
    let y = (Math.max(0, rect.top) + Math.min(doc.documentElement.clientHeight, rect.bottom)) / 2;
    while (target.contains(doc.elementFromPoint(x, y))) {
      const frame = doc.defaultView.frameElement;
      if (!frame) return true;
      const bounds = frame.getBoundingClientRect();
      x = bounds.left + (frame.clientLeft + x) * bounds.width / frame.offsetWidth;
      y = bounds.top + (frame.clientTop + y) * bounds.height / frame.offsetHeight;
      doc = frame.ownerDocument;
      target = frame;
    }
    return false;
  }
  function rowNumber(rect) {
    const group = rect.closest("[data-row], [data-seat-row]");
    const row = group?.getAttribute("data-row") || group?.getAttribute("data-seat-row");
    if (row && /^\s*\d+\s*(?:열)?\s*$/.test(row)) return parseInt(row, 10);
    const label = [rect.getAttribute("aria-label"), rect.getAttribute("title"),
      rect.querySelector("title")?.textContent, row].filter(Boolean).join(" ");
    const match = label.match(/(\d+)\s*열|\brow\s*(\d+)\b/i);
    return match ? Number(match[1] || match[2]) : null;
  }

  function findStage(map) {
    const labels = [...map.querySelectorAll("text, image, img, [aria-label]")].filter(node => {
      const label = node.getAttribute("aria-label") || node.getAttribute("alt") ||
        node.getAttribute("title") || node.textContent;
      return /^(?:stage|무대)$/i.test(label.trim()) && visible(node);
    });
    if (labels.length !== 1) return null;
    const box = labels[0].getBoundingClientRect();
    return {x: box.left + box.width / 2, y: box.top + box.height / 2};
  }

  function frontSeat(rects, direction) {
    if (!rects.length) return;
    const stage = findStage(rects[0].closest("#ez_canvas"));
    const candidates = [];
    for (const rect of rects) {
      const box = rect.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) continue;
      if (stage && box.left <= stage.x && stage.x <= box.right &&
          box.top <= stage.y && stage.y <= box.bottom) continue;
      const row = direction === "auto" ? rowNumber(rect) : null;
      candidates.push({rect, row, x: box.left + box.width / 2, y: box.top + box.height / 2});
    }
    if (!candidates.length) return;
    const numbered = direction === "auto" && candidates.every(seat => seat.row !== null);
    if (direction === "auto" && !numbered && !stage) return;
    const frontRow = numbered ? candidates.reduce((min, seat) => Math.min(min, seat.row), Infinity) : null;
    // When the stage faces one side of the block, prioritize that row before
    // lateral distance. A centered seat behind it must not outrank a front seat.
    let facing = direction;
    if (stage && !numbered && direction === "auto") {
      const bounds = candidates.reduce((b, s) => ({
        left: Math.min(b.left, s.x), right: Math.max(b.right, s.x),
        top: Math.min(b.top, s.y), bottom: Math.max(b.bottom, s.y)
      }), {left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity});
      if (stage.x >= bounds.left && stage.x <= bounds.right) {
        if (stage.y < bounds.top) facing = "top";
        if (stage.y > bounds.bottom) facing = "bottom";
      } else if (stage.y >= bounds.top && stage.y <= bounds.bottom) {
        facing = stage.x < bounds.left ? "left" : "right";
      }
    }
    let nearest;
    let bestStageDistance = Infinity;
    let bestDistance = Infinity;
    for (const seat of candidates) {
      if (numbered && seat.row !== frontRow) continue;
      const stageDistance = stage ? (seat.x - stage.x) ** 2 + (seat.y - stage.y) ** 2 : 0;
      let distance;
      switch (facing) {
        case "top": distance = seat.y; break;
        case "bottom": distance = -seat.y; break;
        case "left": distance = seat.x; break;
        case "right": distance = -seat.x; break;
        default: distance = stageDistance;
      }
      if (distance < bestDistance || (distance === bestDistance && stageDistance < bestStageDistance)) {
        bestStageDistance = stageDistance;
        nearest = seat.rect;
        bestDistance = distance;
      }
    }
    return nearest;
  }


  function seatKey(rect) {
    const id = rect.getAttribute("data-seat-id");
    if (id) return "seat:" + id;
    // Map coordinates survive DOM replacement and window scrolling.
    const svg = rect.ownerSVGElement;
    const bounds = rect.getBBox();
    const point = new DOMPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    const mapPoint = point.matrixTransform(rect.getScreenCTM()).matrixTransform(svg.getScreenCTM().inverse());
    return "xy:" + mapPoint.x.toFixed(2) + "," + mapPoint.y.toFixed(2);
  }

  function duplicateDialogButton() {
    for (const dialog of elements('[role="alertdialog"], [role="dialog"], dialog[open], .layerPop')) {
      const buttons = [...dialog.querySelectorAll('button, a, input[type="button"], [role="button"]')]
        .filter(button => visible(button) && (button.textContent || button.value || "").trim() === "확인");
      if (buttons.length !== 1 || !unobstructed(buttons[0])) continue;
      const message = dialog.innerText.replace(/\s+/g, "").replace(/^(알림|안내)/, "").replace(/확인$/, "");
      if (/^이미선택된좌석입니다[.!。]*$/.test(message)) return buttons[0];
    }
  }

  async function selectSeat(seat, progress, checkConflict) {
    const before = completionState();
    const alreadySelected = seat.matches(selectedSeat);
    const selectedBefore = selectedSeatCount();
    const fillBefore = seat.getAttribute("fill")?.trim().toLowerCase();
    const outlineBefore = seatOutline(seat);
    seat.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}));
    progress("좌석 선택 결과를 확인하는 중…");
    const complete = await waitForButton(() => {
      checkConflict();
      const state = completionState();
      if (!state || state.disabled) return;
      const newlyEnabled = before?.disabled || (!before?.green && state.green);
      const newlySelected = seat.isConnected && !alreadySelected && seat.matches(selectedSeat);
      if (newlyEnabled || newlySelected) return state.link;
      const fillAfter = seat.getAttribute("fill")?.trim().toLowerCase();
      const noLongerAvailable = !seat.isConnected ||
        (fillAfter !== fillBefore && ["#dddddd", "none"].includes(fillAfter));
      if (noLongerAvailable || seatOutline(seat) !== outlineBefore ||
          selectedSeatCount() > selectedBefore) return state.link;
    }, 5000);
    return complete;
  }

  async function finishSelection(progress, checkConflict) {
    const ready = await waitForButton(() => {
      checkConflict();
      const state = completionState();
      if (!state || state.disabled) return;
      state.link.scrollIntoView({block: "nearest", inline: "nearest"});
      if (unobstructed(state.link)) return state.link;
    }, 5000);
    if (!ready) return "좌석 선택 완료 버튼을 누를 수 없습니다. 예매창을 확인하세요.";
    const nextSelector = ".wrap_ticket_info .btn_onestop .button.btNext.on > a#nextPayment";
    const alreadyVisible = new Set(elements(nextSelector));
    // Write before the click: it can synchronously navigate or reload the popup.
    sessionStorage.setItem(completedKey, "1");
    ready.click();
    progress("가격 선택 화면의 다음 버튼을 기다리는 중…");
    const next = await waitForButton(() => {
      checkConflict();
      const links = elements(nextSelector);
      if (links.length !== 1) return;
      const link = links[0];
      if (alreadyVisible.has(link) || link.closest(disabledButton)) return;
      if (link.ownerDocument.defaultView.getComputedStyle(link).pointerEvents === "none") return;
      link.scrollIntoView({block: "nearest", inline: "nearest"});
      if (unobstructed(link)) return link;
    }, 10000);
    if (!next) return "좌석 선택 완료를 눌렀습니다. 가격 선택 화면에서 다음 버튼을 확인하세요.";
    next.click();
    // Keep the attempt active while the price screen handles the request.
    await waitForButton(() => {
      checkConflict();
      return !next.isConnected || !visible(next);
    }, 3000);
    checkConflict();
    return "가격 선택 화면의 다음 버튼을 눌렀습니다.";
  }

  function seatRefreshButton() {
    const controls = elements('a, button, input[type="button"], [role="button"]').filter(control => {
      if (control.closest(disabledButton)) return false;
      const text = [control.textContent, control.title, control.getAttribute("aria-label"),
        control.value, control.querySelector("img")?.alt];
      return text.some(value => /^(?:(?:잔여석|좌석(?:등급)?(?:\/잔여석)?)\s*)?새로\s*고침$/.test(value?.trim() || ""));
    });
    return controls.length === 1 && unobstructed(controls[0]) ? controls[0] : null;
  }

  async function run(area, progress = () => {}, direction = "auto", waitForMap = false, seatCount = 1) {
    if (!Number.isInteger(seatCount) || seatCount < 1 || seatCount > 4) {
      return "좌석 수는 1~4개 중에서 선택하세요.";
    }
    const areas = melonAreaList(area);
    const ranked = areas.length > 1;
    let rank = 0;
    if (busy) return "좌석 선택이 진행 중입니다.";
    if (waitForMap && completedHere()) return "이미 좌석 선택을 완료한 팝업입니다.";
    busy = true;
    stopped = false;
    document.dispatchEvent(new Event("melon-seat-running"));
    try {
      if (waitForMap) {
        progress(areas.join(" → ") + " · 좌석 지도 대기 중");
        await waitForButton(() => {
          if (elements("#certification, #captchaImg").length) return false;
          return elements("#ez_canvas, .area_tit, .seat_name").some(unobstructed);
        }, null);
        checkRunning();
      }
      const labels = elements(".area_tit");
      const currentArea = labels.filter(label =>
        label.closest('[aria-current="true"], [aria-selected="true"], li.on, a.on'));
      let targetArea = areas[0] || (currentArea.length === 1 ? currentArea[0].textContent.trim() : "");
      let previous;
      const activeLink = areas.length && areaLink(targetArea, labels);
      const alreadyOpen = activeLink && currentArea.some(label => activeLink.contains(label)) && elements("#ez_canvas").length;
      let mustOpen = areas.length > 0 && !alreadyOpen;
      let returnedToList = false;
      let pendingMap;
      let refreshCount = 0;
      let passStarted = performance.now();
      let refreshedMap;
      let expanded = new WeakSet();
      const rejected = new Set();
      const chosen = new Set();
      let picked = 0;
      const interrupted = () => laterStepVisible() || (!picked && selectedSeatCount() > 0);
      const partial = message => picked ? `${picked}/${seatCount}개 선택 · ${message}` : message;
      const conflict = new Error("이미 선택된 좌석입니다.");
      let lastDialog = null;
      let duplicate = false;
      const onAlert = event => {
        event.preventDefault();
        duplicate = true;
        queueMicrotask(() => document.dispatchEvent(new Event("melon-seat-check")));
      };
      function checkConflict() {
        if (duplicate) throw conflict;
        const ok = duplicateDialogButton();
        if (ok) {
          lastDialog = ok;
          ok.click();
          throw conflict;
        }
      }

      while (true) {
        checkRunning();
        const seekingMore = picked > 0 && picked < seatCount;
        if (ranked) {
          const state = pendingMap ? "지도 갱신 대기 중" : "확인 중";
          const prefix = seekingMore ? `${picked}/${seatCount}석 선택 · ` : (refreshCount + 1) + "회차 · ";
          progress(prefix + (rank + 1) + "순위 " + targetArea + " " + state);
        }
        else if (!refreshCount) progress(partial(rejected.size ? "다음 앞줄 좌석을 찾는 중…" : "좌석을 찾는 중…"));

        let needsDirection = false;
        const rejectionKey = rect => JSON.stringify([targetArea, seatKey(rect)]);
        const result = await waitForButton(() => {
          if (interrupted()) return selectionFinished;
          if (refreshedMap && elements("#ez_canvas")[0] !== refreshedMap) {
            if (!targetArea) throw new Error("갱신 후 구역이 바뀌었습니다. 대기할 구역 이름을 입력해 주세요.");
            const active = areaLink(targetArea)?.closest('[aria-selected="true"], [aria-current="true"], a.on, li.on');
            mustOpen = !active || !elements("#ez_canvas").length;
            refreshedMap = undefined;
          }
          if (mustOpen) {
            let link = areaLink(targetArea);
            if (!link) {
              for (const grade of elements(".seat_name")) {
                if (expanded.has(grade)) continue;
                expanded.add(grade);
                grade.parentElement.click();
                link = areaLink(targetArea);
                if (link) break;
              }
            }
            if (!link && ranked && !returnedToList) {
              const overview = elements("a, button, [role=button]").find(control =>
                /^(좌석도전체보기|전체좌석도보기)$/.test(control.textContent.replace(/\s+/g, "")) &&
                !control.closest(disabledButton) && unobstructed(control));
              if (overview) {
                returnedToList = true;
                overview.click();
                link = areaLink(targetArea);
              }
            }
            if ((ranked || seekingMore) && explicitlySoldOut(link)) return emptyArea;
            if (!link || link.closest(disabledButton)) return;
            const original = seatMap();
            previous = new Map();
            for (const rect of original?.querySelectorAll("rect") ?? []) {
              if (visible(rect)) previous.set(rect, rect.getAttribute("fill"));
            }
            if (ranked) pendingMap = {started: performance.now()};
            mustOpen = false;
            link.click();
          }
          if ((ranked || seekingMore) && targetArea && explicitlySoldOut(areaLink(targetArea))) return emptyArea;
          const currentMap = seatMap();
          if (!currentMap || currentMap.closest('[aria-busy="true"]')) return;
          const available = [];
          let knownSeat = false;
          let newGrey = false;
          let onlyGrey = true;
          let changed = false;
          for (const rect of currentMap.querySelectorAll("rect")) {
            const rawFill = rect.getAttribute("fill");
            const fill = rawFill?.trim().toLowerCase();
            if (fill === "none") continue;
            // One visible, newly drawn grey seat is enough evidence for an empty
            // area. Don't force style and layout reads for every sold-out seat.
            if (fill === "#dddddd" && (newGrey || !(ranked || seekingMore))) continue;
            const unchanged = previous?.has(rect) && previous.get(rect) === rawFill;
            if (fill === "#dddddd") {
              if (!unchanged && visible(rect)) newGrey = true;
              continue;
            }
            if (!visible(rect)) continue;
            onlyGrey = false;
            // A partially redrawn map can still contain seats from the previous area.
            if (unchanged) continue;
            changed = true;
            if (!fill) continue;
            if (chosen.size || rejected.size) {
              const key = rejectionKey(rect);
              if (chosen.has(key) || rejected.has(key)) {
                knownSeat = true;
                continue;
              }
            }
            if (!rect.matches(selectedSeat)) available.push(rect);
          }
          if (pendingMap) {
            if (!changed && !newGrey) return;
            pendingMap = undefined;
          }
          // A selected seat can keep its original fill. It is not a new candidate.
          if (seekingMore && !available.length && knownSeat) return emptyArea;
          // An empty SVG can still be loading. Grey seat shapes on the new map
          // are positive evidence; unmodified seats from the old map are not.
          if (newGrey && onlyGrey) return emptyArea;
          const front = frontSeat(available, direction);
          needsDirection = available.length > 0 && !front;
          return front;
        }, 3000);
        if (result === selectionFinished || interrupted()) {
          sessionStorage.setItem(completedKey, "1");
          return "좌석이 이미 선택되어 구역 탐색을 종료했습니다.";
        }
        const seat = result === emptyArea ? null : result;
        if (!seat && needsDirection) return partial("열 번호나 무대 위치를 확인할 수 없습니다. 무대 방향을 지정한 뒤, 열린 구역에서는 구역 이름을 비우고 눌러 주세요.");
        if (!seat) {
          checkRunning();
          if (seekingMore && rank + 1 >= areas.length) {
            if (result !== emptyArea) {
              if (pendingMap && performance.now() - pendingMap.started < 10000) continue;
              return partial("마지막 구역의 잔여석을 확인하지 못했습니다. 예매창을 확인하세요.");
            }
            progress(`추가 좌석이 없어 선택한 ${picked}석으로 진행합니다.`);
            duplicate = false;
            document.addEventListener("melon-seat-duplicate-alert", onAlert);
            try {
              const withCount = message => `${picked}석 선택 · ${message}`;
              return withCount(await finishSelection(message => progress(withCount(message)), checkConflict));
            } catch (error) {
              if (error !== conflict) throw error;
              sessionStorage.removeItem(completedKey);
              return "선택한 좌석 중 중복이 있습니다. 예매창을 확인하세요.";
            } finally {
              document.removeEventListener("melon-seat-duplicate-alert", onAlert);
            }
          }
          if (ranked) {
            if (pendingMap && result !== emptyArea) {
              if (performance.now() - pendingMap.started < 10000) continue;
              return partial(targetArea + " 지도 갱신을 확인하지 못했습니다. 구역 화면을 확인하세요.");
            }
            if (!elements("#ez_canvas, .seat_name, .area_tit").length) {
              return partial("좌석 화면을 찾지 못해 대기를 종료했습니다.");
            }
            pendingMap = undefined;
            rank = (rank + 1) % areas.length;
            targetArea = areas[rank];
            previous = undefined;
            refreshedMap = undefined;
            mustOpen = true;
            returnedToList = false;
            expanded = new WeakSet();
            if (rank === 0) {
              progress((refreshCount + 1) + "회차 종료 · 다음 1순위 " + targetArea + " 대기 중");
              // Keep refreshes spaced only between full passes, never between ranks.
              const remaining = 3000 - (performance.now() - passStarted);
              const finished = remaining > 0 && await waitForButton(interrupted, remaining);
              checkRunning();
              if (finished || interrupted()) {
                sessionStorage.setItem(completedKey, "1");
                return "좌석이 이미 선택되어 구역 탐색을 종료했습니다.";
              }
              passStarted = performance.now();
              refreshCount++;
              seatRefreshButton()?.click();
            }
            continue;
          }
          const link = targetArea && areaLink(targetArea);
          const refresh = seatRefreshButton();
          if (refresh) {
            refreshedMap = elements("#ez_canvas")[0];
            if (!refreshedMap && !targetArea) return picked ?
              partial("추가 좌석을 찾지 못했습니다. 구역 이름을 입력해 주세요.") :
              "자동 대기할 구역 이름을 입력해 주세요.";
            if (!refreshedMap) mustOpen = true;
            expanded = new WeakSet();
            refresh.click();
          } else if (link && !link.closest(disabledButton) && !mustOpen) {
            // Some maps expose only the area link to reload its seats.
            mustOpen = true;
          } else if (!targetArea) {
            return picked ? partial("추가 좌석을 찾지 못했습니다. 구역 이름을 입력한 뒤 좌석 선택을 눌러 주세요.") :
              "자동 대기할 구역 이름을 입력한 뒤 좌석 선택을 눌러 주세요.";
          } else if (!elements("#ez_canvas, .seat_name, .area_tit").length) {
            return partial("좌석 화면을 찾지 못해 대기를 종료했습니다.");
          } else if (mustOpen && !link) {
            return partial("구역과 좌석 새로고침 버튼을 찾지 못했습니다. 구역 이름을 확인하세요.");
          } else {
            // A visible map can receive updates even without a refresh control.
            progress("좌석 표시가 바뀌기를 기다리는 중…");
            continue;
          }
          refreshCount++;
          progress((targetArea || "현재 구역") + " 잔여석 대기 · " + refreshCount + "회 갱신");
          continue;
        }
        const key = rejectionKey(seat);
        duplicate = false;
        document.addEventListener("melon-seat-duplicate-alert", onAlert);
        try {
          const complete = await selectSeat(seat, progress, checkConflict);
          if (!complete) return partial("좌석을 클릭했지만 선택 상태를 확인하지 못했습니다. 예매창을 확인하세요.");
          chosen.add(key);
          picked++;
          previous = undefined;
          if (picked < seatCount) {
            progress(`${picked}/${seatCount}개 선택 · 다음 좌석을 찾는 중…`);
            continue;
          }
          return await finishSelection(progress, checkConflict);
        } catch (error) {
          if (error !== conflict) throw error;
          if (laterStepVisible()) return "가격 선택 화면으로 이동해 구역 탐색을 종료했습니다.";
          sessionStorage.removeItem(completedKey);
          if (chosen.delete(key)) picked--;
          rejected.add(key);
        } finally {
          document.removeEventListener("melon-seat-duplicate-alert", onAlert);
        }
        if (lastDialog && !await waitForButton(() => !lastDialog.isConnected || !visible(lastDialog), 2000)) {
          return "좌석 중복 안내가 아직 열려 있습니다. 예매창을 확인하세요.";
        }
        lastDialog = null;
      }
    } catch (error) {
      return error.message || "좌석 선택 중 오류가 발생했습니다.";
    } finally {
      busy = false;
      document.dispatchEvent(new Event("melon-seat-running"));
    }
  }
  globalThis.melonSeatSelection = {run, stop, get running() { return busy; }};
})();




