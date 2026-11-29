F.O.R.G.E Explorer — Offline / Local Submission Web App Package

Shortest tested local launch (from repository root):
    npm ci && npm run build && bash web_app/run.sh
Then open:
    http://localhost:8000/?scene=b314_verified_attempt02

Or in Vite dev/preview mode:
    npm run preview -- --port 8000

Browser: Chrome / Edge (desktop)
Controls:
  Orbit Mode: Left-click drag (rotate), Right-click drag (pan), Scroll (zoom)
  First-Person Walkthrough: Click "ENTER SPACE (WALKTHROUGH)", then W/A/S/D (move),
    Space/C (ascend/descend), Shift (sprint), O (Walk/Fly toggle), Mouse (look), G/Esc (exit)
  Other: M (minimap toggle), Top/Front/Side/Iso presets, Clay/Neutral mode, Reset view
Known limitations:
  - B-314 is a single-room reconstruction (clickable room names, POI selection, search,
    and A* route generation are not active on this scene).
  - Scale is model-relative VGGT-Omega Sim(3) without physical tape-measure calibration.
