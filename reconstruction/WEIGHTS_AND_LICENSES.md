# Third-Party Weights, Dependencies & Licenses

Gated/large pretrained weights are **not** committed to this repository. Obtain them from their official upstream sources according to their licences:

| Component | Version / Checkpoint | Purpose | Official Source & Licence |
| :--- | :--- | :--- | :--- |
| **VGGT-Omega** | `vggt_omega` | Feed-forward depth, confidence, intrinsics & camera poses | Official VGGT / VGGT-Omega upstream release (research licence) |
| **PointTriNet** | `learned-triangulation` | Local neural triangulation for supported gap repair | Official `learned-triangulation` / PointTriNet repo (MIT) |
| **Open3D** | `0.19.0` | `ScalableTSDFVolume` & mesh extraction | `pip install open3d==0.19.0` (MIT) |
| **OpenCV** | `5.0.0` | Frame selection & ORB/epipolar QA | Official OpenCV release (Apache-2.0) |
| **pycolmap** | `4.2.1` | SIFT + sequential SfM + global BA (Lab Attempt 5) | `pip install pycolmap==4.2.1` (BSD-3-Clause) |
| **Three.js / React / Vite** | `r186 / 19.3.1 / 8.3.4` | Interactive WebGL digital twin viewer | `npm ci` from `package-lock.json` (MIT) |
