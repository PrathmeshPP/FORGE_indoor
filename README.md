# F.O.R.G.E. — Fast, Optimised Reconstruction for Geometric Environments (Techfest IIT Bombay, Namma Space Round 2)

**Team:** Team I.R.I.S. (`TM-4B4D718C127`) — Rashtriya Raksha University  
F.O.R.G.E. turns a single handheld smartphone video of an indoor room into an interactive, photographically textured 3D digital twin in the browser (OpenCV frame selection → VGGT-Ω depth & poses → Umeyama Sim(3) + validated BA → global Open3D `ScalableTSDFVolume` → gated local PointTriNet patches → 8K atlas GLB → React/Three.js).

> **Judge Quick Links**
> - **Open the live hosted app:** https://forge-indoor-pvoe.vercel.app/ *(deployed from `main`, currently opens **`Room Atlas`** with `Upload a model` and `Room 04`; the **`F.O.R.G.E Explorer`** build with **`HOSTEL ROOM B-314 — VERIFIED ROUND 2 SUBMISSION`** as default is on [`round_2`](https://github.com/PrathmeshPP/FORGE_indoor/tree/round_2))*
> - **Read the abstract and SOP:** [Abstract_TM-4B4D718C127.pdf](Abstract_TM-4B4D718C127.pdf)
> - **Try the test sample:** [test/README.md](test/README.md) & [test/b314_clean_points_leveled.ply](test/b314_clean_points_leveled.ply)
> - **Watch the demo:** [video/README.txt](video/README.txt)
> - **View raw captures:** [raw_capture/capture_log.csv](raw_capture/capture_log.csv) & [raw_capture/README.txt](raw_capture/README.txt)

---

## 1. Tested Local Launch & Controls

### Exact Judge Launch Commands (`round_2` Viewer)
```bash
npm ci
npm run build
npm run preview -- --port 8000
```
Then open **`http://localhost:8000/?scene=b314_verified_attempt02`** in Chrome or Edge (or run `bash web_app/run.sh` after `npm run build`).  
Use the **Scene Library** sidebar (or `?scene=<id>`) to switch between `HOSTEL ROOM B-314 — VERIFIED ROUND 2 SUBMISSION` (`b314_verified_attempt02`, default), `ELECTRONICS / COMPUTER LAB — DENSE COLMAP + VGGT TSDF` (`lab_verified_attempt05`), `ROOM 316 — SEPARATE RUN (DOCUMENTED ALIGNMENT DRIFT)` (`room316_drift_comparison`), `indoor_room_digital_twin_nov1`, and `indoor_stage2_corridor`.

### Controls Observed in This Build
- **Orbit Mode:** Left-click drag (rotate), Right-click drag (pan), Scroll wheel (zoom)
- **First-Person Walkthrough:** Click **`ENTER SPACE (WALKTHROUGH)`**, then:
  - `W / A / S / D` (or Arrow keys): Move / Strafe
  - `Space` / `C`: Ascend / Descend
  - `Shift`: Sprint (`2x` speed)
  - `O`: Toggle **Walk / Fly** mode
  - `Mouse`: Look around (Pointer Lock)
  - `G` or `Esc`: Exit walkthrough
- **Inspection & Minimap:** `M` (toggle minimap), `Top / Front / Side / Iso` presets, Clay / Neutral / Wireframe modes

---

## 2. Verified B-314 Pipeline (Default Scene)

**Pipeline:**
`OpenCV frame selection → VGGT-Ω depth and camera estimation → Umeyama Sim(3) alignment → validated bundle adjustment → one global Open3D TSDF → supported local PointTriNet patches → photographic texturing → GLB → Three.js`

- **Source Video:** `WhatsApp Video 2026-11-01 at 19.10.43.mp4` (`480×854`, `29.929 fps`, `4,460` frames, **capture duration: `149.02 s`**, `SHA-256 = de9ae93a43cb15eaa62339d159d920592439d827a587851c1ed45b5d42052454`)
- **Frame Selection & Windows:** `88` selected frames across `29` overlapping `6`-frame windows (`overlap=3`)
- **Alignment QA:** Held-out validated bundle adjustment (`ba_decision = ACCEPTED`, `1.074 px` median reprojection error, `0.0051` model-unit cross-view scatter, `0.003` model-unit outward-vs-return floor diff)
- **Global TSDF & PointTriNet:** One global Open3D `ScalableTSDFVolume` (`266,387` base triangles; **no Poisson meshing**) + `PointTriNet` added `4,121` triangles across `6` local gaps = **`270,508` final triangles** (`144,912` vertices)
- **Final GLB:** `public/models/b314_verified_attempt02/room_photographic_model.glb` (`49.14 MB` / `51,526,276` bytes, `SHA-256 = a57278a96e395cdfb646fdc32559f0895c362caa26e454dee9637149d5ec8f77`)
- **Drive vs GitHub Provenance Note (B-314 & Room 316):**
  - **B-314:** The GitHub `round_2` manifests (`reconstruction/manifests/b314_*.json`), GLB (`49.14 MB`, `a57278a9...`), and `Abstract_TM-4B4D718C127.pdf` (`270,508` triangles) all describe the `149.02 s` (`4,460`-frame) clip `WhatsApp Video 2026-11-01 at 19.10.43.mp4` (`de9ae93a...`). The Team Drive folder holds a longer `~11:54` (`2.33 GB`) `Room_314.mp4` clip and an `81.8 MB` `Room_314.glb`; whether the `149.02 s` clip was derived from a longer recording or captured separately is not verifiable from the branch manifests.
  - **Room 316:** GitHub `round_2` packages `public/models/room316_drift_comparison/room_photographic_model.glb` (`87.33 MB` / `91,573,468` bytes, `SHA-256 = 0e5fb624165fc9f8efd6642c66eb010e6d4a1b5c80637e82533606d6252c0b26`) from `room_316._1mp4.mp4` (`e6d554fb...`), a separate `111`-window run with **documented ~25° alignment drift** (distinct from Drive's `61.1 MB` `Room_316.glb`).
- **Processing Time (RTX 2070 SUPER, 8 GB VRAM):** Attempt 1 (`145.04 s`), Attempt 2 (`261.64 s`) — distinct from the `149.02 s` video capture duration
- **Units:** Coordinates and distances are in **model-relative VGGT-Ω Sim(3) units** (not physical tape-measured meters)

---

## 3. Curated Indoor Scenes (Separate Scenes)

| Scene ID | Status | Description & Provenance |
| :--- | :--- | :--- |
| `b314_verified_attempt02` | **Default (`PASS`)** | Hostel Room B-314 (`a57278a9...`, `49.14 MB`) |
| `lab_verified_attempt05` | `PASS` (Separate) | Electronics/Computer Lab from `lab.mp4` (`fe469eb9...`), `pycolmap` sequential SfM (`115/382` frames, `0.6355 px`) + VGGT-Ω depth + TSDF (`8501e7b0...`, `82.40 MB`) |
| `room316_drift_comparison` | `PARTIAL` (Drift) | Room 316 from `room_316._1mp4.mp4` (`e6d554fb...`), separate `111`-window run with **documented ~25° alignment drift** (`0e5fb624...`, `87.33 MB`) |
| `indoor_room_digital_twin_nov1` | `PASS` (Separate) | Walkable B-314 baseline with `indoor_walkthrough_metadata.json` collision boxes (`23.20 MB`) |
| `indoor_stage2_corridor` | `PARTIAL` (Separate) | Separate corridor reconstruction (`31.35 MB`) |

---

## 4. Round 2 Feature Audit

| Feature | Status | Scene & Test Performed |
| :--- | :--- | :--- |
| Scene loading | **working** | Loaded `?scene=b314_verified_attempt02` on built `dist/`; GLB returned HTTP `200` (`51,525,096` bytes) |
| Walk / Fly controls | **working** | `ENTER SPACE (WALKTHROUGH)` + `WASD`, `Space`/`C`, `Shift`, `O` (Walk/Fly), Mouse Look, `G`/`Esc` |
| Live minimap position | **working** | `MiniMapOverlay` canvas rendered (`M` toggles) and tracks player position/heading |
| Obstacle avoidance | **partial** | Player collision sliding works on `indoor_room_digital_twin_nov1` (`architectural_regions`); B-314 uses bounding-box containment without per-furniture colliders |
| Clickable room names | **missing** | Remaining product work (not implemented in UI) |
| POI selection | **missing** | Remaining product work (not implemented in UI) |
| Search | **missing** | Remaining product work (no search bar in `SceneLibrary` or viewport) |
| Route generation | **missing** | Remaining product work (no A* / pathfinding UI) |

---

## 5. Reproducing the Reconstruction (Workstation Only)

Reconstruction runs locally on a CUDA workstation (not in the browser/Vercel):
1. Install Python dependencies from `reconstruction/requirements.txt` and obtain third-party weights per [reconstruction/WEIGHTS_AND_LICENSES.md](reconstruction/WEIGHTS_AND_LICENSES.md).
2. Run the indoor reconstruction entry point:
   ```bash
   python reconstruction/scripts/run_generalized_indoor_reconstruction.py --help
   ```
3. See [reconstruction/manifests/](reconstruction/manifests/) and [reconstruction/qa/](reconstruction/qa/) for the verified B-314 and Lab manifests and pre-TSDF QA overlays.
