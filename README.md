# Santa Run

A lightweight, offline-friendly Christmas endless runner built with vanilla HTML, CSS, JavaScript, and Canvas. It runs as a regular browser page and as a Chrome Manifest V3 popup.

## Play locally

Open `popup.html` in Chrome or another modern browser. For a local web-server run, open a terminal in this folder and start:

```text
python -m http.server 8000
```

Then visit `http://localhost:8000/popup.html`.

## Load as an unpacked Chrome extension

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode**.
3. Select **Load unpacked** and choose this project folder.
4. Open the Santa Run extension from the toolbar.

No permissions, network access, external assets, or build step are needed.

## Controls

- **Space**, **Arrow Up**, or click/tap the game to start or jump.
- Hold **Arrow Down** to duck; release it to stand up.
- After a collision, press **Space**, **Arrow Up**, or click/tap to start a new run.

Scores and the best score are shown above the game. The best score is stored in this browser's `localStorage`.

## Project files

- `manifest.json` — minimal Manifest V3 extension definition.
- `popup.html` / `popup.css` — compact popup and page layout.
- `game.js` — Canvas rendering, fixed-step simulation, input, scenery, obstacles, and score persistence.
