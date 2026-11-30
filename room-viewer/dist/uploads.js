'use strict';
  function getExt(filename) {
    const idx = filename.lastIndexOf('.');
    return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
  }

  function createLoadingManager(fileMap) {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(function (url) {
      if (url.startsWith('blob:') || url.startsWith('data:')) return url;
      const clean = decodeURIComponent(url.split('?')[0].split('#')[0]);
      const parts = clean.split(/[\\/]/);
      const basename = parts[parts.length - 1].toLowerCase();
      if (fileMap[basename]) {
        return fileMap[basename];
      }
      throw new Error('Include the companion file ' + basename + ' with your model.');
    });
    return manager;
  }

  function plyHasFaces(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer, 0, Math.min(arrayBuffer.byteLength, 4096));
    let header = '';
    for (let i = 0; i < bytes.length; i++) {
      header += String.fromCharCode(bytes[i]);
    }
    const endIdx = header.indexOf('end_header');
    const slice = endIdx >= 0 ? header.slice(0, endIdx) : header;
    const match = slice.match(/element\s+face\s+(\d+)/i);
    return match ? parseInt(match[1], 10) > 0 : false;
  }

  function parseFiles(fileList, mountModel, showStatus, activeBlobUrls) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const supportedExts = ['obj', 'ply', 'stl', 'glb', 'gltf', 'fbx'];
    const primaryFile = files.find(function (f) {
      return supportedExts.indexOf(getExt(f.name)) !== -1;
    });

    if (!primaryFile) {
      showStatus(
        'Unsupported file. Please upload a .obj, .ply, .stl, .glb, .gltf, or .fbx file.',
        true
      );
      return;
    }

    const ext = getExt(primaryFile.name);
    showStatus('Loading "' + primaryFile.name + '"...', false);


    const fileMap = Object.create(null);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const url = URL.createObjectURL(f);
      activeBlobUrls.push(url);
      fileMap[f.name.toLowerCase()] = url;
    }

    const manager = createLoadingManager(fileMap);
    const primaryUrl = fileMap[primaryFile.name.toLowerCase()];

    try {
      if (ext === 'obj') {
        const mtlFile = files.find(function (f) {
          return getExt(f.name) === 'mtl';
        });

        const loadObj = function (materials) {
          const objLoader = new THREE.OBJLoader(manager);
          if (materials) {
            objLoader.setMaterials(materials);
          }
          objLoader.load(
            primaryUrl,
            function (obj) {
              try {
                if (!mtlFile) {
                  const defaultMat = new THREE.MeshStandardMaterial({
                    color: 0xd8dee9,
                    roughness: 0.75,
                    metalness: 0.08,
                    side: THREE.DoubleSide
                  });
                  obj.traverse(function (child) {
                    if (child.isMesh) {
                      if (child.geometry && !child.geometry.attributes.normal) {
                        child.geometry.computeVertexNormals();
                      }
                      child.material = defaultMat.clone();
                    }
                  });
                }
                mountModel(obj, primaryFile.name);
              } catch (err) {
                showStatus(err.message || 'Failed to display OBJ model.', true);
              }
            },
            undefined,
            function () {
              showStatus('Could not parse "' + primaryFile.name + '".', true);
            }
          );
        };

        if (mtlFile) {
          const mtlLoader = new THREE.MTLLoader(manager);
          mtlLoader.load(
            fileMap[mtlFile.name.toLowerCase()],
            function (materials) {
              materials.preload();
              loadObj(materials);
            },
            undefined,
            function () {
              loadObj(null);
            }
          );
        } else {
          loadObj(null);
        }
      } else if (ext === 'ply') {
        const reader = new FileReader();
        reader.onload = function (ev) {
          try {
            const buffer = ev.target.result;
            const hasFaces = plyHasFaces(buffer);
            const plyLoader = new THREE.PLYLoader(manager);
            const geometry = plyLoader.parse(buffer);
            const hasColor = Boolean(geometry.attributes.color);

            let obj;
            if (hasFaces || geometry.index) {
              if (!geometry.attributes.normal) {
                geometry.computeVertexNormals();
              }
              const mat = new THREE.MeshStandardMaterial({
                color: hasColor ? 0xffffff : 0xd8dee9,
                vertexColors: hasColor,
                roughness: 0.75,
                metalness: 0.08,
                side: THREE.DoubleSide
              });
              obj = new THREE.Mesh(geometry, mat);
            } else {
              const pMat = new THREE.PointsMaterial({
                size: 0.08,
                sizeAttenuation: true,
                vertexColors: hasColor,
                color: hasColor ? 0xffffff : 0x93c5fd
              });
              obj = new THREE.Points(geometry, pMat);
            }

            mountModel(obj, primaryFile.name);
          } catch (err) {
            showStatus(err.message || 'Could not parse PLY file.', true);
          }
        };
        reader.onerror = function () {
          showStatus('Failed to read "' + primaryFile.name + '".', true);
        };
        reader.readAsArrayBuffer(primaryFile);
      } else if (ext === 'stl') {
        const reader = new FileReader();
        reader.onload = function (ev) {
          try {
            const stlLoader = new THREE.STLLoader(manager);
            const geometry = stlLoader.parse(ev.target.result);
            if (!geometry.attributes.normal) {
              geometry.computeVertexNormals();
            }
            const mat = new THREE.MeshStandardMaterial({
              color: geometry.hasColors ? 0xffffff : 0xd8dee9,
              vertexColors: Boolean(geometry.hasColors),
              roughness: 0.7,
              metalness: 0.1,
              side: THREE.DoubleSide
            });
            mountModel(new THREE.Mesh(geometry, mat), primaryFile.name);
          } catch (err) {
            showStatus(err.message || 'Could not parse STL file.', true);
          }
        };
        reader.onerror = function () {
          showStatus('Failed to read "' + primaryFile.name + '".', true);
        };
        reader.readAsArrayBuffer(primaryFile);
      } else if (ext === 'glb' || ext === 'gltf') {
        primaryFile.arrayBuffer().then(async buffer => {
          const asset = await parseGltf(buffer, manager);
          mountModel(asset.scene, primaryFile.name, buffer);
        }).catch(error => showStatus(error.message || 'Could not open glTF model.', true));
      } else if (ext === 'fbx') {
        const fbxLoader = new THREE.FBXLoader(manager);
        fbxLoader.load(
          primaryUrl,
          function (fbx) {
            try {
              mountModel(fbx, primaryFile.name);
            } catch (err) {
              showStatus(err.message || 'Failed to display FBX model.', true);
            }
          },
          undefined,
          function () {
            showStatus('Could not parse "' + primaryFile.name + '".', true);
          }
        );
      }
    } catch (err) {
      showStatus(err.message || 'Unexpected error loading model.', true);
    }
  }


function parseGltf(buffer, manager) {
  return new Promise((resolve, reject) => new THREE.GLTFLoader(manager).parse(buffer, '', resolve, reject));
}
