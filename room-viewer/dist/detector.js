'use strict';
// Room sampling and grounded-column detector from techfest_website.
  function sampleWorldPoints(root) {
    const coords = [];
    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    let totalTris = 0;
    root.traverse(function (child) {
      if (child.isMesh && child.geometry && child.geometry.attributes.position) {
        const idx = child.geometry.index;
        const pos = child.geometry.attributes.position;
        totalTris += idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      }
    });

    const MAX_SAMPLE_TRIS = 75000;
    const triStep = totalTris > MAX_SAMPLE_TRIS ? Math.ceil(totalTris / MAX_SAMPLE_TRIS) : 1;
    const denseMesh = totalTris <= 25000;
    const cellTarget = 0.38;

    root.traverse(function (child) {
      if (!child.geometry || !child.geometry.attributes || !child.geometry.attributes.position) {
        return;
      }
      const pos = child.geometry.attributes.position;
      const mat = child.matrixWorld;

      if (child.isPoints) {
        const ptStep = Math.max(1, Math.floor(pos.count / 160000));
        for (let i = 0; i < pos.count; i += ptStep) {
          tmp.fromBufferAttribute(pos, i).applyMatrix4(mat);
          coords.push(tmp.x, tmp.y, tmp.z);
        }
        return;
      }

      if (!child.isMesh) return;

      const idx = child.geometry.index;
      const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

      for (let t = 0; t < triCount; t += triStep) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

        v0.fromBufferAttribute(pos, i0).applyMatrix4(mat);
        v1.fromBufferAttribute(pos, i1).applyMatrix4(mat);
        v2.fromBufferAttribute(pos, i2).applyMatrix4(mat);

        coords.push(v0.x, v0.y, v0.z);
        coords.push((v0.x + v1.x + v2.x) / 3, (v0.y + v1.y + v2.y) / 3, (v0.z + v1.z + v2.z) / 3);

        if (denseMesh) {
          const e01 = v0.distanceTo(v1);
          const e12 = v1.distanceTo(v2);
          const e20 = v2.distanceTo(v0);
          const maxE = Math.max(e01, e12, e20);
          if (maxE > cellTarget) {
            const sub = Math.min(8, Math.ceil(maxE / cellTarget));
            for (let a = 0; a <= sub; a++) {
              for (let b = 0; a + b <= sub; b++) {
                const u = a / sub;
                const v = b / sub;
                const w = 1 - u - v;
                coords.push(
                  v0.x * w + v1.x * u + v2.x * v,
                  v0.y * w + v1.y * u + v2.y * v,
                  v0.z * w + v1.z * u + v2.z * v
                );
              }
            }
          }
        }
      }
    });

    return new Float32Array(coords);
  }

  function classifyBigObject(w, h, d, roomH) {
    const hRatio = h / roomH;
    const area = w * d;
    if (hRatio >= 0.52) return 'Tall Object (Cupboard / Shelf)';
    if (area >= 12) return 'Large Object (Bed / Platform)';
    if (hRatio >= 0.25 && area >= 2.2) return 'Medium Object (Table / Desk)';
    return 'Object (Chair / Block)';
  }

  function detectBigObjectsAndBuildGrid(root, worldBox) {
    const pts = sampleWorldPoints(root);
    const nPts = Math.floor(pts.length / 3);
    if (nPts < 20) {
      return {
        objects: [],
        grid: null,
        spawn: new THREE.Vector3(0, 0, 0)
      };
    }

    const xmin = worldBox.min.x;
    const xmax = worldBox.max.x;
    const ymin = worldBox.min.y;
    const ymax = worldBox.max.y;
    const zmin = worldBox.min.z;
    const zmax = worldBox.max.z;

    const cx = (xmin + xmax) * 0.5;
    const cz = (zmin + zmax) * 0.5;
    const hx = (xmax - xmin) * 0.35;
    const hz = (zmax - zmin) * 0.35;

    // Estimate floorY and ceilY from inner region Y histogram
    const nBins = 60;
    const ySpan = Math.max(0.01, ymax - ymin);
    const innerHist = new Int32Array(nBins);
    const fullHist = new Int32Array(nBins);
    let innerCount = 0;

    for (let i = 0; i < nPts; i++) {
      const px = pts[i * 3];
      const py = pts[i * 3 + 1];
      const pz = pts[i * 3 + 2];
      const b = Math.min(nBins - 1, Math.max(0, Math.floor(((py - ymin) / ySpan) * nBins)));
      fullHist[b]++;
      if (Math.abs(px - cx) < hx && Math.abs(pz - cz) < hz) {
        innerHist[b]++;
        innerCount++;
      }
    }

    const hist = innerCount >= 400 ? innerHist : fullHist;
    const lowLim = Math.floor(nBins * 0.45);
    const highStart = Math.min(nBins - 4, Math.floor(nBins * 0.55));

    let floorBin = 0;
    let floorPeak = -1;
    for (let b = 0; b < lowLim; b++) {
      if (hist[b] > floorPeak) {
        floorPeak = hist[b];
        floorBin = b;
      }
    }

    let ceilBin = nBins - 1;
    let ceilPeak = -1;
    for (let b = highStart; b < nBins; b++) {
      if (hist[b] > ceilPeak) {
        ceilPeak = hist[b];
        ceilBin = b;
      }
    }

    const floorY = ymin + ((floorBin + 0.5) / nBins) * ySpan;
    const ceilY = ymin + ((ceilBin + 0.5) / nBins) * ySpan;
    const roomH = Math.max(2.0, ceilY - floorY);

    const cell = 0.5;
    const nx = Math.max(1, Math.ceil((xmax - xmin) / cell) + 1);
    const nz = Math.max(1, Math.ceil((zmax - zmin) / cell) + 1);

    const lowY = floorY + Math.max(1.0, roomH * 0.10);
    const highY = ceilY - Math.max(0.7, roomH * 0.08);
    const ny = Math.max(2, Math.ceil(Math.max(1.0, highY - lowY) / cell) + 1);

    // 1. Mark outer wall strip (for excluding walls from interior furniture clusters)
    //    AND compute watertight room enclosure (outside + outer wall) so player cannot exit the model.
    const allOcc = new Uint8Array(nz * nx);
    for (let i = 0; i < nPts; i++) {
      const ix = Math.min(nx - 1, Math.max(0, Math.floor((pts[i * 3] - xmin) / cell)));
      const iz = Math.min(nz - 1, Math.max(0, Math.floor((pts[i * 3 + 2] - zmin) / cell)));
      allOcc[iz * nx + ix] = 1;
    }

    const outer = new Uint8Array(nz * nx);
    const wallStrip = 3;
    for (let z = 0; z < nz; z++) {
      let first = -1;
      let last = -1;
      for (let x = 0; x < nx; x++) {
        if (allOcc[z * nx + x]) {
          if (first === -1) first = x;
          last = x;
        }
      }
      if (first !== -1) {
        for (let k = 0; k < wallStrip; k++) {
          if (first + k < nx) outer[z * nx + first + k] = 1;
          if (last - k >= 0) outer[z * nx + last - k] = 1;
        }
      }
    }
    for (let x = 0; x < nx; x++) {
      let first = -1;
      let last = -1;
      for (let z = 0; z < nz; z++) {
        if (allOcc[z * nx + x]) {
          if (first === -1) first = z;
          last = z;
        }
      }
      if (first !== -1) {
        for (let k = 0; k < wallStrip; k++) {
          if (first + k < nz) outer[(first + k) * nx + x] = 1;
          if (last - k >= 0) outer[(last - k) * nx + x] = 1;
        }
      }
    }

    // Close 1-cell wall gaps so flood-fill from outside cannot leak through thin wall holes
    const closedOcc = new Uint8Array(allOcc);
    for (let z = 1; z < nz - 1; z++) {
      for (let x = 1; x < nx - 1; x++) {
        const idx = z * nx + x;
        if (!allOcc[idx]) {
          if (
            (allOcc[(z - 1) * nx + x] && allOcc[(z + 1) * nx + x]) ||
            (allOcc[z * nx + (x - 1)] && allOcc[z * nx + (x + 1)])
          ) {
            closedOcc[idx] = 1;
          }
        }
      }
    }

    const outside = new Uint8Array(nz * nx);
    const floodZ = [];
    const floodX = [];
    for (let z = 0; z < nz; z++) {
      for (let edgeX = 0; edgeX < nx; edgeX += Math.max(1, nx - 1)) {
        const idx = z * nx + edgeX;
        if (!closedOcc[idx] && !outside[idx]) {
          outside[idx] = 1;
          floodZ.push(z);
          floodX.push(edgeX);
        }
      }
    }
    for (let x = 0; x < nx; x++) {
      for (let edgeZ = 0; edgeZ < nz; edgeZ += Math.max(1, nz - 1)) {
        const idx = edgeZ * nx + x;
        if (!closedOcc[idx] && !outside[idx]) {
          outside[idx] = 1;
          floodZ.push(edgeZ);
          floodX.push(x);
        }
      }
    }
    let fHead = 0;
    const fDirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
    ];
    while (fHead < floodZ.length) {
      const cz2 = floodZ[fHead];
      const cx2 = floodX[fHead];
      fHead++;
      for (let d = 0; d < 4; d++) {
        const nz2 = cz2 + fDirs[d][0];
        const nx2 = cx2 + fDirs[d][1];
        if (nz2 < 0 || nz2 >= nz || nx2 < 0 || nx2 >= nx) continue;
        const nIdx = nz2 * nx + nx2;
        if (!closedOcc[nIdx] && !outside[nIdx]) {
          outside[nIdx] = 1;
          floodZ.push(nz2);
          floodX.push(nx2);
        }
      }
    }

    const boundaryGrid = new Uint8Array(nz * nx);
    let insideCount = 0;
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const idx = z * nx + x;
        if (outside[idx]) {
          boundaryGrid[idx] = 1;
          continue;
        }
        if (z === 0 || z === nz - 1 || x === 0 || x === nx - 1) {
          boundaryGrid[idx] = 1;
          continue;
        }
        let touchesOutside = false;
        for (let dz = -1; dz <= 1 && !touchesOutside; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (outside[(z + dz) * nx + (x + dx)]) {
              touchesOutside = true;
              break;
            }
          }
        }
        if (touchesOutside) {
          boundaryGrid[idx] = 1;
        } else {
          insideCount++;
        }
      }
    }

    // 2. Build 3D voxel occupancy in interior band [lowY, highY)
    const voxCounts = new Uint16Array(ny * nz * nx);
    for (let i = 0; i < nPts; i++) {
      const py = pts[i * 3 + 1];
      if (py < lowY || py >= highY) continue;
      const ix = Math.min(nx - 1, Math.max(0, Math.floor((pts[i * 3] - xmin) / cell)));
      const iy = Math.min(ny - 1, Math.max(0, Math.floor((py - lowY) / cell)));
      const iz = Math.min(nz - 1, Math.max(0, Math.floor((pts[i * 3 + 2] - zmin) / cell)));
      const idx = (iy * nz + iz) * nx + ix;
      if (voxCounts[idx] < 65535) voxCounts[idx]++;
    }

    // 3. Per-column grounded height trace (ignores floating ceiling beams above air gaps)
    const minPtsPerVoxel = nPts > 80000 ? 2 : 1;
    const colTop = new Int16Array(nz * nx);
    colTop.fill(-1);

    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const cIdx = z * nx + x;
        if (outer[cIdx]) continue;

        let hasBase = false;
        const baseLimit = Math.min(ny, 5);
        for (let y = 0; y < baseLimit; y++) {
          if (voxCounts[(y * nz + z) * nx + x] >= minPtsPerVoxel) {
            hasBase = true;
            break;
          }
        }
        if (!hasBase) continue;

        let top = -1;
        let gap = 0;
        let started = false;
        for (let y = 0; y < ny; y++) {
          if (voxCounts[(y * nz + z) * nx + x] >= minPtsPerVoxel) {
            started = true;
            top = y;
            gap = 0;
          } else if (started) {
            gap++;
            if (gap >= 2) break;
          }
        }

        if (top >= 1) {
          colTop[cIdx] = top;
        }
      }
    }

    // 4. Cluster connected columns into Big Objects & build final per-cell collisionGrid
    const visited = new Uint8Array(nz * nx);
    const collisionGrid = new Float32Array(nz * nx);
    collisionGrid.fill(NaN);

    const objects = [];
    const queueZ = [];
    const queueX = [];
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
    ];

    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const startIdx = z * nx + x;
        if (colTop[startIdx] < 0 || visited[startIdx]) continue;

        visited[startIdx] = 1;
        queueZ.length = 0;
        queueX.length = 0;
        queueZ.push(z);
        queueX.push(x);

        const clusterCells = [];
        let head = 0;
        while (head < queueZ.length) {
          const cz2 = queueZ[head];
          const cx2 = queueX[head];
          head++;
          clusterCells.push(cz2, cx2);

          const hHere = colTop[cz2 * nx + cx2];
          for (let d = 0; d < 4; d++) {
            const nz2 = cz2 + dirs[d][0];
            const nx2 = cx2 + dirs[d][1];
            if (nz2 < 0 || nz2 >= nz || nx2 < 0 || nx2 >= nx) continue;
            const nIdx = nz2 * nx + nx2;
            if (colTop[nIdx] >= 0 && !visited[nIdx] && Math.abs(colTop[nIdx] - hHere) <= 3) {
              visited[nIdx] = 1;
              queueZ.push(nz2);
              queueX.push(nx2);
            }
          }
        }

        const cellCount = clusterCells.length / 2;
        if (cellCount >= 4) {
          let minCX = nx;
          let maxCX = 0;
          let minCZ = nz;
          let maxCZ = 0;
          let maxTopSlice = 0;

          for (let i = 0; i < clusterCells.length; i += 2) {
            const cz2 = clusterCells[i];
            const cx2 = clusterCells[i + 1];
            if (cx2 < minCX) minCX = cx2;
            if (cx2 > maxCX) maxCX = cx2;
            if (cz2 < minCZ) minCZ = cz2;
            if (cz2 > maxCZ) maxCZ = cz2;

            const tSlice = colTop[cz2 * nx + cx2];
            if (tSlice > maxTopSlice) maxTopSlice = tSlice;
            collisionGrid[cz2 * nx + cx2] = lowY + (tSlice + 1) * cell;
          }

          const ox0 = xmin + minCX * cell;
          const ox1 = xmin + (maxCX + 1) * cell;
          const oz0 = zmin + minCZ * cell;
          const oz1 = zmin + (maxCZ + 1) * cell;
          const oy0 = floorY;
          const oy1 = lowY + (maxTopSlice + 1) * cell;

          objects.push({
            minX: ox0,
            maxX: ox1,
            minY: oy0,
            maxY: oy1,
            minZ: oz0,
            maxZ: oz1,
            label: classifyBigObject(ox1 - ox0, oy1 - oy0, oz1 - oz0, roomH)
          });
        }
      }
    }

    // 5. Choose a clear inside spawn point near the room center at comfortable standing height
    const centerGX = Math.min(nx - 1, Math.max(0, Math.floor((0 - xmin) / cell)));
    const centerGZ = Math.min(nz - 1, Math.max(0, Math.floor((0 - zmin) / cell)));
    let bestSpawnX = 0;
    let bestSpawnZ = 0;
    let foundSpawn = false;
    const enclosedRoom = insideCount >= 16;

    const maxR = Math.max(nx, nz);
    for (let r = 0; r <= maxR && !foundSpawn; r++) {
      for (let dz = -r; dz <= r && !foundSpawn; dz++) {
        for (let dx = -r; dx <= r && !foundSpawn; dx++) {
          if (Math.abs(dz) !== r && Math.abs(dx) !== r) continue;
          const gx = centerGX + dx;
          const gz = centerGZ + dz;
          if (gx <= 1 || gx >= nx - 2 || gz <= 1 || gz >= nz - 2) continue;

          let clear = true;
          for (let oz = -1; oz <= 1 && clear; oz++) {
            for (let ox = -1; ox <= 1; ox++) {
              const cIdx = (gz + oz) * nx + (gx + ox);
              if (!isNaN(collisionGrid[cIdx]) || (enclosedRoom && boundaryGrid[cIdx])) {
                clear = false;
                break;
              }
            }
          }
          if (clear) {
            bestSpawnX = xmin + (gx + 0.5) * cell;
            bestSpawnZ = zmin + (gz + 0.5) * cell;
            foundSpawn = true;
          }
        }
      }
    }

    const minAllowedY = floorY + 0.35;
    const maxAllowedY = Math.max(minAllowedY + 1.0, ceilY - 0.35);
    const spawnY = Math.min(maxAllowedY - 0.3, Math.max(minAllowedY + 0.3, floorY + roomH * 0.28));

    return {
      objects: objects,
      grid: {
        xmin: xmin,
        xmax: xmax,
        zmin: zmin,
        zmax: zmax,
        cell: cell,
        nx: nx,
        nz: nz,
        floorY: floorY,
        ceilY: ceilY,
        minAllowedY: minAllowedY,
        maxAllowedY: maxAllowedY,
        enclosedRoom: enclosedRoom && foundSpawn,
        boundary: boundaryGrid,
        data: collisionGrid
      },
      spawn: new THREE.Vector3(bestSpawnX, spawnY, bestSpawnZ)
    };
  }

