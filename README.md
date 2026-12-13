# Crunchyroll Subtitle Reader

A Chrome extension that pauses a Crunchyroll episode at each subtitle line, reads the line aloud with the browser's built-in text-to-speech, then resumes playback.

Handy for language learning, shadowing, or watching without reading the screen.

## Install (unpacked)

1. Clone or download this repo.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select this folder.
4. Open an episode on crunchyroll.com and press play.

## Usage

- Toolbar popup: on/off, speech speed, subtitle language (default `en-US`), optional voice language.
- Press `]` during playback to cycle through the available subtitle languages. A toast shows which one is active.
- Pressing play while a line is being spoken cancels the speech and resumes.
- Open DevTools and filter the console for `[CR-TTS]` for debug output.

## How it works

Crunchyroll renders subtitles from a Worker, so they can't be read from the page or intercepted on the network. Instead:

1. `inject.js` (page context) watches the playback API (`/play`) response, which lists a signed subtitle URL for every language.
2. When asked, it fetches the chosen language's `.ass` file.
3. `content.js` parses it into timed cues, follows the `<video>` clock, and pauses and speaks at each new cue.

Everything runs in your browser. The extension only contacts Crunchyroll's own subtitle CDN. It prefers an on-device voice for speech; if your system has none for the language, Chrome may fall back to a network voice (e.g. "Google ..."), which sends the subtitle text to that voice provider.

## Limitations

- The subtitle language comes from the popup setting, not Crunchyroll's own subtitle menu.
- Signs and typesetting are skipped when drawn as vector graphics or positioned with `\pos`/`\move`; other on-screen text may still be read.
- Depends on Crunchyroll's undocumented API shape, which may change.
- Tested on Chrome only.

## Disclaimer

Unofficial; not affiliated with or endorsed by Crunchyroll. Use only with your own account and in line with Crunchyroll's terms of service.

## License

MIT
