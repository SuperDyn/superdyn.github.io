(() => {
  const assets = window.comparisonAssets = {};
  const pending = new Map();

  function loadAsset(id, decode) {
    if (!pending.has(id)) {
      const download = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `media/${id}.js`;
        script.onload = () => {
          const asset = assets[id];
          delete assets[id];
          script.remove();
          if (asset) resolve(asset);
          else reject(new Error('Missing example data'));
        };
        script.onerror = () => {
          script.remove();
          reject(new Error('Example file could not be opened'));
        };
        document.head.append(script);
      }).then(decode).finally(() => pending.delete(id));
      pending.set(id, download);
    }
    return pending.get(id);
  }

  async function unpack(packed, shuffledWords) {
    const encoded = atob(packed);
    const compressed = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) compressed[i] = encoded.charCodeAt(i);
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const bytes = await new Response(stream).arrayBuffer();
    if (!shuffledWords) return bytes;
    const shuffled = new Uint8Array(bytes);
    const restored = new Uint8Array(shuffled.length);
    const words = shuffled.length / 4;
    for (let i = 0; i < words; i++) {
      restored[4 * i] = shuffled[i];
      restored[4 * i + 1] = shuffled[words + i];
      restored[4 * i + 2] = shuffled[2 * words + i];
      restored[4 * i + 3] = shuffled[3 * words + i];
    }
    return restored.buffer;
  }

  function makeReader(bytes) {
    let offset = 0;
    return {
      read(Type, count) {
        const values = new Type(bytes, offset, count);
        offset += values.byteLength;
        return values;
      },
      finish() {
        if (offset !== bytes.byteLength) throw new Error('Unexpected example data length');
      }
    };
  }

  function readSq(data, length, reader) {
    const poses = length * data.slots.length;
    return {
      ...data,
      partVertices: reader.read(Float32Array, data.slots.length * data.partVertexCount * 3),
      partFaces: reader.read(Uint32Array, data.partFaceCount * 3),
      rotations: reader.read(Float32Array, poses * 9),
      translations: reader.read(Float32Array, poses * 3)
    };
  }

  async function decodeExample({ packed, ...data }) {
    const shuffled = data.encoding === 'shuffled-gt-xor';
    const bytes = await unpack(packed, shuffled);
    const reader = makeReader(bytes);
    const stride = data.vertexCount * 3;
    const gt = reader.read(Float32Array, data.frames.length * stride);
    if (shuffled) {
      const words = new Uint32Array(bytes, 0, gt.length);
      for (let i = stride; i < words.length; i++) words[i] ^= words[i - stride];
    }
    const gtFaces = reader.read(Uint32Array, data.faceCount * 3);
    const example = readSq({ ...data, gt, gtFaces }, data.frames.length, reader);
    reader.finish();
    return example;
  }

  function geometry(vertices, faces) {
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    mesh.setIndex(new THREE.BufferAttribute(faces, 1));
    mesh.computeVertexNormals();
    return mesh;
  }

  function partColor(slot) {
    return new THREE.Color().setHSL((slot * .61803398875) % 1, .65, .54).convertSRGBToLinear();
  }

  function makeSqParts(data) {
    const parts = new THREE.Group();
    const stride = data.partVertexCount * 3;
    data.slots.forEach((slot, i) => {
      const mesh = geometry(data.partVertices.subarray(i * stride, (i + 1) * stride), data.partFaces);
      const color = partColor(slot);
      parts.add(new THREE.Mesh(mesh, new THREE.MeshStandardMaterial({ color, roughness: .71, side: THREE.DoubleSide })));
    });
    return parts;
  }

  function setSqPose(parts, data, index, matrix) {
    parts.children.forEach((part, i) => {
      const pose = index * data.slots.length + i;
      const r = data.rotations.subarray(pose * 9, pose * 9 + 9);
      matrix.set(
        r[0], r[1], r[2], 0,
        r[3], r[4], r[5], 0,
        r[6], r[7], r[8], 0,
        0, 0, 0, 1
      );
      part.quaternion.setFromRotationMatrix(matrix);
      part.position.fromArray(data.translations, pose * 3);
    });
  }

  function addLighting(scene) {
    scene.add(new THREE.HemisphereLight(0xf4f7ff, 0x566581, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, .85);
    key.position.set(3, 5, 4);
    scene.add(key);
  }

  function showClipMetrics(overlay, metrics) {
    overlay.hidden = !metrics;
    if (!metrics) return;
    const entries = ['Avg. TSR', 'Excess Volume / GT'].flatMap((label, i) => {
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      term.textContent = label;
      value.textContent = i === 0 ? metrics[i].toFixed(3) : `${(metrics[i] * 100).toFixed(1)}%`;
      return [term, value];
    });
    overlay.replaceChildren(...entries);
  }

  function bindPlayback(play, advanceFrame) {
    let playRequest = 0;
    function stop() {
      cancelAnimationFrame(playRequest);
      playRequest = 0;
      play.textContent = 'Play';
    }
    play.addEventListener('click', () => {
      if (playRequest) {
        stop();
        return;
      }
      const frameInterval = 1000 / 12;
      let nextFrameTime;
      function advance(now) {
        nextFrameTime ??= now + frameInterval;
        if (now >= nextFrameTime) {
          advanceFrame();
          nextFrameTime = Math.max(now, nextFrameTime + frameInterval);
        }
        playRequest = requestAnimationFrame(advance);
      }
      play.textContent = 'Pause';
      playRequest = requestAnimationFrame(advance);
    });
    return stop;
  }

  window.supplementaryViewer = {
    loadAsset, unpack, makeReader, readSq, decodeExample, geometry, partColor,
    makeSqParts, setSqPose, addLighting, showClipMetrics, bindPlayback
  };
})();
