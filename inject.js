// Page (MAIN) world. Crunchyroll's player fetches subtitles from a Worker we can't
// hook, so we watch the /play API response, which lists every subtitle URL by
// locale, and hand that list to content.js.
(() => {
  const TAG = "__cr_tts_list";
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      if (/\/playback\/v\d+\/.+\/play\b/.test(res.url)) {
        res.clone().json().then((json) => {
          if (!json || typeof json.subtitles !== "object" || !json.subtitles) return;
          const urls = {};
          for (const [locale, v] of Object.entries(json.subtitles)) if (v && typeof v.url === "string") urls[locale] = v.url;
          window.postMessage({ [TAG]: true, urls }, "*");
        }).catch(() => {});
      }
    } catch {}
    return res;
  };
})();
