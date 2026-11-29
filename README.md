# Poonam & Rishi — 3D wedding venue layout

An interactive 3D model of the outdoor wedding venue (140 × 200 ft), fitted to the hand-drawn site plan:

- **Varmala stage** (24 × 16 ft, 4 ft high) on the left with a bridal runway into the guests
- **100 ceremony chairs** + standing area for ~100 guests
- **Buffet U-shape** on the right — catering · buffet · catering, with a waiter lane behind
- **Food area** 100 × 70 ft in 3 sections of square 4-seat tables
- **DJ & dance floor** 20 × 20 ft, entrance gate, photo booth, kitchen tent

## Using it

- **🎪 Pandal** on/off — red-and-gold pandal theme: red swag ceilings with strings of lights and chandeliers over dining, a fairy-light canopy with lanterns over the ceremony chairs, a radial red tent over the standing area, a red entrance tunnel of lights, and a royal red-curtain stage backdrop with jali arches and white sofas.
- **👥 People** on/off, day/night lighting, four dance-floor styles.
- **Map-style navigation** — drag to move across the site, pinch or scroll to zoom, two fingers (or right-drag / Shift+drag) to rotate and tilt.
- **🚶 Stand here** — tap any spot (or double-tap the map) to see the venue from eye level there; drag to look around, tap to walk, pinch or scroll to zoom.
- **🎬 Play film** — an 85-second cinematic tour of every zone (aerials, a walk through the entrance tunnel, the runway and stage with petal shower and cold-pyro fountains, DJ floor, buffet, dining pandal, fireworks finale). **Save as video** renders it frame by frame to a 1080p H.264 MP4 in the browser (Chrome, Edge or a recent Safari).
- Six preset views (aerial, stage, dining, DJ, buffet, night aerial), day/night lighting, PNG export.
- **✏️ Edit layout** — tap/click an item to select it, drag to move, change size / rows / names in the panel, add new items (tables, counters, tents, urns, trees, lamps, zones, labels…), duplicate, delete, undo.
- Edits are saved in your browser. **Share link** copies a URL that contains your layout, so others see exactly your version. **Export / Import** save it as a `.json` file.
- **Reset** goes back to the original sketch layout.

Works on phones (bottom-sheet editor, touch drag, pinch zoom) and desktops (keys: R rotate, Delete, Ctrl/⌘+D duplicate, Ctrl/⌘+Z undo, arrows nudge).

## The film

`film.html` plays a pre-rendered copy of the tour (`poonam-rishi-wedding-film.mp4`, 720p, 85 s, no sound). To refresh it after changing the layout, use **Play film → Save as video** on the site and replace the file.

## Files

| File | What it is |
|---|---|
| `index.html` | Page and controls |
| `style.css` | Layout, including the phone layout |
| `app.js` | Three.js scene, item types, editor |

No build step. three.js loads from the jsDelivr CDN.

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deploy on GitHub Pages

Repository **Settings → Pages → Deploy from a branch → `main` / root**. The site is served at `https://<user>.github.io/<repo>/`.
