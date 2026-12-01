# Test Sample — Hostel Room B-314 (`b314_clean_points_leveled.ply`)

## Source
- **File:** `test/b314_clean_points_leveled.ply` (`2,093,475` bytes / `2.00 MB`)
- **Origin:** Genuine team-captured output from the verified Hostel Room B-314 reconstruction (`WhatsApp Video 2026-11-01 at 19.10.43.mp4`, `149.02 s`, `SHA-256 = de9ae93a43cb15eaa62339d159d920592439d827a587851c1ed45b5d42052454`), produced after OpenCV frame selection (`88` frames), VGGT-Ω (`29` windows), Umeyama Sim(3) + accepted bundle adjustment (`1.074 px` median reprojection), and floor-leveling rotation.

## What This Sample Demonstrates
This sample demonstrates **3D viewer inspection** (not full GPU video-to-3D reconstruction, which requires the local CUDA workstation pipeline under `reconstruction/`).

## How to Try It
1. **Launch the `round_2` F.O.R.G.E. Explorer viewer (loads the full textured B-314 GLB):**
   ```bash
   npm ci
   npm run build
   npm run preview -- --port 8000
   ```
   Open `http://localhost:8000/?scene=b314_verified_attempt02` in Chrome or Edge.
2. **Open `test/b314_clean_points_leveled.ply` directly:**
   - On the hosted `Room Atlas` app (`https://forge-indoor-pvoe.vercel.app/`), click **Upload a model** and select `test/b314_clean_points_leveled.ply`, **or**
   - Open `test/b314_clean_points_leveled.ply` in Open3D / MeshLab / Blender.

## What the Judge Should See
- A leveled, single-room indoor point cloud / digital twin of **Hostel Room B-314** showing the two beds, study desk and chair, wardrobe, curtained window wall, and floor plane aligned in one consistent coordinate frame without doubled walls.
