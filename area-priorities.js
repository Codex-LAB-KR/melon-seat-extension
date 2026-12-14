// Normalize both legacy single-area settings and ranked area lists.
globalThis.melonAreaList = function (value) {
  const fields = Array.isArray(value) ? value : [value];
  return [...new Set(fields.filter(area => typeof area === "string")
    .map(area => area.trim()).filter(Boolean))].slice(0, 4);
};
