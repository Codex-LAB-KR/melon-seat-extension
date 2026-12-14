(() => {
  let owner;
  try {
    owner = window.top;
    if (owner.location.pathname !== "/reservation/popup/onestop.htm") return;
  } catch {
    return;
  }
  const originalAlert = window.alert;
  window.alert = function (message) {
    if (typeof message === "string" && /^이미선택된좌석입니다[.!。]*$/.test(message.replace(/\s+/g, ""))) {
      const notice = new Event("melon-seat-duplicate-alert", {cancelable: true});
      if (!owner.document.dispatchEvent(notice)) return;
    }
    return originalAlert.apply(this, arguments);
  };
})();
