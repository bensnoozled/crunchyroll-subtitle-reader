const ids = ["enabled", "rate", "lang", "subLang"];
chrome.storage.sync.get({ enabled: true, rate: 1, lang: "", subLang: "en-US" }, (s) => {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el.type === "checkbox") el.checked = s[id]; else el.value = s[id];
    el.addEventListener("input", () =>
      chrome.storage.sync.set({ [id]: el.type === "checkbox" ? el.checked : el.type === "range" ? +el.value : el.value }));
  }
});
