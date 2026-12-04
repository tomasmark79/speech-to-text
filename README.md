# Speech to Text

Live local captions for GNOME Shell with selectable speech-to-text models,
per-application PipeWire audio capture, floating desktop subtitles and optional
live translation backed by [Translation API](https://github.com/tomasmark79/translation-api).

## Features

- **Panel indicator & background mode:** Opens the transcription window from the
  GNOME top bar. When transcription is active, the panel icon is highlighted
  with a green indicator and you can close the window while transcription,
  translation and desktop subtitles continue running in the background.
- **Flexible audio input:** Transcribe from a microphone (`default` or any
  PulseAudio / PipeWire Pulse source), a local audio file or a specific
  application's playback stream via PipeWire (`pw-dump` / `pw-record`) without
  changing your default audio output.
- **Selectable ASR models:** Loads available models and language profiles from
  your local transcription server (`GET /models`, WebSocket `/asr`).
- **Live translation via Translation API:** Optional live translation powered by
  the shared [Translation API](https://github.com/tomasmark79/translation-api)
  backend (`http://127.0.0.1:5001` by default, configurable in the window),
  using the server's configured model (for example `translategemma:4b` via
  Ollama) with asynchronous job polling and automatic cancellation on reset.
- **Customizable floating desktop subtitles:** Renders up to two centered lines
  directly in GNOME Shell above windows and fullscreen video, hides on the lock
  screen, and lets you drag subtitles freely across multiple monitors (including
  mixed fractional-scaling setups).
- **Persistent appearance settings:** Saves subtitle position, max width
  (`300–1800 px`), font size (`16–64 px`), reading speed (`0.5×–2.0×`),
  background opacity (`0–100 %`), background color, text color, frame padding
  (`4–40 px`) and corner radius (`0–32 px`) in GSettings.

## Requirements

Declared GNOME Shell versions: **45, 46, 47, 48, 49, 50, 51** (see `metadata.json`).
Each declared version needs runtime verification before release.

Build tools: Bash, `glib-compile-schemas` and `gnome-extensions`.

Runtime dependencies:
- GJS, GTK 4 and libsoup 3
- FFmpeg with PulseAudio input support
- PipeWire tools (`pw-dump` and `pw-record`) for per-application audio capture
- A local transcription WebSocket server exposing `GET /models` and `ws://<host>:<port>/asr`
  (default: `ws://127.0.0.1:8123/asr`)
- Optional: [Translation API](https://github.com/tomasmark79/translation-api)
  running locally or on your network (default: `http://127.0.0.1:5001`) for live
  translation

## Installation

From the project directory, build and install the current sources:

```bash
./build.sh -ri
```

This updates the user installation without enabling the extension or logging you
out. On Wayland, log out and back in when needed to load new or changed Shell
JavaScript or GSettings schemas. Then enable the extension:

```bash
gnome-extensions enable speech-to-text@digitalspace.name
```

To build a ZIP package without installing it:

```bash
./build.sh -r
```

The archive is created at `dist/speech-to-text@digitalspace.name.shell-extension.zip`.

## Usage

1. Click the subtitles icon in the GNOME top bar and choose **Otevřít přepis audia**.
2. Verify the transcription server URL (default `ws://127.0.0.1:8123/asr`) and
   select a model from the **Model** dropdown.
3. Choose an audio source: **Mikrofon**, **Audio soubor** or **Zvuk aplikace**,
   then click **Spustit**.
4. To enable live translation, keep **Překládat do češtiny** checked and point
   **Translation API** to your [Translation API](https://github.com/tomasmark79/translation-api)
   base URL (default `http://127.0.0.1:5001`).
5. Enable **Plovoucí titulky na ploše** to show live subtitles on your desktop,
   drag them to any monitor edge, and adjust width, font size, speed, background
   opacity, colors, frame padding and corner radius in real time.
6. While transcription is running, you can close the window — it continues in the
   background and can be reopened or stopped from the top bar menu.

## Development

Run the GJS unit tests:

```bash
gjs -m tests/subtitles.js
gjs -m tests/translation.js
gjs -m tests/models.js
gjs -m tests/client.js
gjs -m tests/pipewire.js
gjs -m tests/transcript.js
gjs -m tests/visible-transcript.js
```

Run the GTK companion window directly during development (compile schemas first
with `glib-compile-schemas --strict schemas`):

```bash
gjs -m app/main.js
```

Build the extension ZIP:

```bash
./build.sh -r
```

The build packages root-level JavaScript modules (`extension.js`, `subtitles.js`),
`app/`, `metadata.json`, `LICENSE` and compiled GSettings schemas.

Verify the panel menu, active indicator, background close/reopen flow, desktop
subtitle dragging across monitors, immediate appearance changes, live
translation via Translation API and repeated disable/enable in GNOME. Disabling
must remove owned actors, D-Bus subscriptions, watchers, timers and background
processes.

## Troubleshooting

- **Missing build or runtime tools:** Install the packages listed in **Requirements**.
- **Shell changes do not appear:** Log out and log back in on Wayland so GNOME
  Shell reloads `extension.js`, `subtitles.js` and compiled GSettings schemas.
- **Translation unavailable:** Verify your [Translation API](https://github.com/tomasmark79/translation-api)
  server is running (`curl http://127.0.0.1:5001/health`) and that the base URL
  matches the **Translation API** field in the window.
- **Transcription server unreachable:** Verify your local ASR server responds on
  the configured WebSocket host and port (`curl http://127.0.0.1:8123/health`).

Report issues with your GNOME Shell version, reproduction steps and relevant logs
in the project's [issue tracker](https://github.com/tomasmark79/speech-to-text/issues).
Remove private data from logs before sharing them.

## License

Copyright © 2026 Tomáš Mark.
Licensed under **GPL-3.0-or-later**. See [LICENSE](LICENSE).

Project: [Speech to Text](https://github.com/tomasmark79/speech-to-text).
