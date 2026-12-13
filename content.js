// Isolated world: fetches and parses the subtitle track, pauses the <video> at each
// new line, speaks it with speechSynthesis, then resumes playback.
(() => {
  const TAG = "__cr_tts_list";
  const log = (...a) => console.log("[CR-TTS]", ...a);

  let settings = { enabled: true, rate: 1, lang: "", subLang: "en-US" };
  chrome.storage.sync.get(settings, (s) => (settings = { ...settings, ...s }));
  chrome.storage.onChanged.addListener((changes) => {
    for (const k in changes) settings[k] = changes[k].newValue;
    if (!settings.enabled) cancelSpeech();
    if ("subLang" in changes && urls) want(pickDefault());
  });

  let cues = []; // merged, sorted: {start, end, text}
  let lastIdx = -1;

  // ---------- parsing ----------
  const ts = (s) => s.trim().replace(",", ".").split(":").map(Number).reduce((a, v) => a * 60 + v, 0);
  const clean = (t) =>
    t.replace(/\{[^}]*\}/g, "").replace(/<[^>]+>/g, "").replace(/\\[Nn]/g, " ").replace(/\\h/g, " ")
      .replace(/\s+/g, " ").trim();

  function parseASS(text) {
    // Column positions come from the [Events] "Format:" line; fall back to the v4+ layout.
    let cols = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
    const out = [];
    let inEvents = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^\[.*\]/.test(line)) inEvents = /^\[events\]/i.test(line);
      if (!inEvents) continue;
      if (line.startsWith("Format:")) cols = line.slice(7).split(",").map((c) => c.trim().toLowerCase());
      if (!line.startsWith("Dialogue:")) continue;
      const iStart = cols.indexOf("start"), iEnd = cols.indexOf("end"), iText = cols.indexOf("text");
      if (iStart < 0 || iEnd < 0 || iText < 0) continue;
      const f = line.slice(9).split(",");
      if (f.length <= iText) continue;
      const raw = f.slice(iText).join(",");
      if (/\\p[1-9]/.test(raw)) continue; // vector drawings
      if (/\\(pos|move)\(/.test(raw)) continue; // positioned signs / typesetting
      const t = clean(raw);
      if (t) out.push({ start: ts(f[iStart]), end: ts(f[iEnd]), text: t });
    }
    return out;
  }

  function build(raw) {
    raw.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const c of raw) {
      const prev = merged[merged.length - 1];
      if (prev && Math.abs(prev.start - c.start) < 0.05) {
        prev.text += " " + c.text;
        prev.end = Math.max(prev.end, c.end);
      } else merged.push({ ...c });
    }
    return merged;
  }

  // ---------- subtitle loading ----------
  let urls = null; // locale -> url, from the latest /play response
  let current = "";
  let reqId = 0;

  const pickDefault = () => {
    const l = Object.keys(urls);
    return l.includes(settings.subLang) ? settings.subLang
      : l.includes("en-US") ? "en-US"
      : l.find((x) => x.startsWith("en")) || l[0];
  };

  async function want(locale) {
    const url = urls && Object.hasOwn(urls, locale) ? urls[locale] : null;
    if (!url) return;
    // Only ever fetch https URLs on Crunchyroll's CDN, whatever the page tells us.
    let u;
    try { u = new URL(url); } catch { return; }
    if (u.protocol !== "https:" || !/(^|\.)crunchyrollcdn\.com$/.test(u.hostname)) return log("refusing subtitle host", u.hostname);
    current = locale;
    const id = ++reqId;
    log("requesting subtitles:", locale);
    try {
      const text = await (await fetch(url)).text();
      if (id !== reqId) return; // superseded by a newer request or episode
      cues = build(parseASS(text));
      lastIdx = -1;
      log(`loaded ${cues.length} cues for ${locale}`);
      toast(`Subtitles: ${locale} (${cues.length} lines)`);
    } catch (err) {
      log("subtitle fetch failed", err);
    }
  }

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== window || !d || !d[TAG] || !d.urls || typeof d.urls !== "object") return;
    resetCues(); // new episode: drop the previous episode's lines immediately
    urls = d.urls;
    log("locales:", Object.keys(urls).join(","));
    want(pickDefault());
  });

  // "]" cycles through subtitle locales.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "]" || !urls || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    const l = Object.keys(urls);
    want(l[(l.indexOf(current) + 1) % l.length]);
  });

  function resetCues() {
    reqId++;
    cues = [];
    lastIdx = -1;
    cancelSpeech();
  }

  function toast(msg) {
    const host = document.fullscreenElement;
    const parent = host && host.tagName !== "VIDEO" ? host : document.body;
    if (!parent) return;
    const d = document.createElement("div");
    d.textContent = "[CR-TTS] " + msg;
    d.style.cssText = "position:fixed;top:12px;left:12px;z-index:2147483647;background:#000c;color:#fff;font:13px system-ui;padding:6px 10px;border-radius:6px;max-width:60vw";
    parent.appendChild(d);
    setTimeout(() => d.remove(), 4000);
  }

  // ---------- speech + playback control ----------
  let video = null;
  let detach = null;
  let speaking = false;
  let expectPause = false;
  let utter = null; // keep a reference: Chrome can GC an utterance mid-speech and never fire onend
  let watchdog = 0;

  function cancelSpeech() {
    speaking = false;
    clearTimeout(watchdog);
    utter = null;
    speechSynthesis.cancel();
  }

  const indexAt = (t) => {
    let lo = 0, hi = cues.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  };

  // Prefer an on-device voice so subtitle text stays local.
  function pickVoice(lang) {
    const voices = speechSynthesis.getVoices();
    const base = lang.split("-")[0].toLowerCase();
    return voices.find((v) => v.localService && v.lang.toLowerCase() === lang.toLowerCase())
      || voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(base));
  }

  function speak(text) {
    speaking = true;
    expectPause = true;
    video.pause();
    speechSynthesis.cancel();
    const u = (utter = new SpeechSynthesisUtterance(text));
    const lang = settings.lang || current || "en-US";
    u.lang = lang;
    u.rate = settings.rate;
    const voice = pickVoice(lang);
    if (voice) u.voice = voice;
    const done = () => {
      if (!speaking || utter !== u) return;
      cancelSpeech();
      video.play().catch((e) => log("resume failed", e));
    };
    u.onend = done;
    u.onerror = done;
    // Chrome sometimes never fires onend/onerror; don't leave the video paused forever.
    watchdog = setTimeout(done, 3000 + (text.length * 120) / Math.max(settings.rate, 0.1));
    speechSynthesis.speak(u);
  }

  function tick() {
    requestAnimationFrame(tick);
    if (!video || !cues.length || !settings.enabled) return;
    const t = video.currentTime;
    const idx = indexAt(t);
    if (idx === lastIdx) return;
    const isNew = idx > lastIdx && t - cues[idx].start < 1 && !video.paused && !speaking;
    lastIdx = idx;
    if (isNew) { log(`@${t.toFixed(1)}s cue ${idx}:`, cues[idx].text); speak(cues[idx].text); }
  }

  function attach(v) {
    if (detach) detach();
    video = v;
    log("video attached");
    const ac = new AbortController();
    const on = (ev, fn) => v.addEventListener(ev, fn, { signal: ac.signal });
    // Playing or pausing by hand during speech stops the speech and hands control back.
    on("play", () => { if (speaking) cancelSpeech(); });
    on("pause", () => {
      if (expectPause) { expectPause = false; return; }
      if (speaking) cancelSpeech(); // user paused: don't auto-resume
    });
    on("seeking", () => { lastIdx = indexAt(v.currentTime); });
    on("emptied", () => resetCues()); // player reused for another episode
    detach = () => ac.abort();
  }

  log("content script running");
  let started = false;
  setInterval(() => {
    const v = document.querySelector("video");
    if (v && v !== video) attach(v);
    if (v && !started) { started = true; requestAnimationFrame(tick); }
  }, 500);
})();
