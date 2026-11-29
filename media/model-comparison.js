(() => {
  const stage = document.getElementById('models-stage');
  const status = document.getElementById('models-status');
  const frame = document.getElementById('models-frame');
  const frameLabel = document.getElementById('models-frame-label');
  const play = document.getElementById('models-play');
  const reset = document.getElementById('models-reset');
  const opacity = document.getElementById('models-gt-opacity');
  const opacityLabel = document.getElementById('models-gt-value');
  const views = [...stage.querySelectorAll('[data-model]')];
  const metrics = views.map(view => view.querySelector('.clip-metrics'));
  const previews = [...document.querySelectorAll('[data-model-example]')];
  const exampleName = document.getElementById('models-example-name');
  const {
    loadAsset, unpack, makeReader, readSq, decodeExample, geometry, partColor,
    makeSqParts, setSqPose, addLighting, showClipMetrics, bindPlayback
  } = window.supplementaryViewer;

  async function decodeModels({ packed, frames, targets, radius, models, gtAsset }) {
    const reader = makeReader(await unpack(packed, true));
    const decoded = models.map(model => {
      if (model.kind === 'sq') return readSq(model, frames.length, reader);
      return {
        ...model,
        meshes: model.sizes.map(([vertices, faces]) => ({
          vertices: reader.read(Float32Array, vertices * 3),
          faces: reader.read(Uint32Array, faces * 3),
          slots: reader.read(Uint32Array, vertices)
        }))
      };
    });
    reader.finish();
    return { frames, targets, radius, models: decoded, gtAsset };
  }

  // Optional GT-only asset: gzipped little-endian frame-major positions, then triangle indices.
  async function decodeGroundTruth({ frames, vertexCount, faceCount, packed, packedTailAsset }) {
    if (!Array.isArray(frames) || !frames.length ||
        !Number.isSafeInteger(vertexCount) || vertexCount <= 0 ||
        !Number.isSafeInteger(faceCount) || faceCount <= 0) throw new Error('Invalid GT dimensions');
    const tail = packedTailAsset ? await loadAsset(packedTailAsset, value => value) : '';
    const reader = makeReader(await unpack(packed + tail, false));
    const gt = reader.read(Float32Array, frames.length * vertexCount * 3);
    const gtFaces = reader.read(Uint32Array, faceCount * 3);
    reader.finish();
    if (gtFaces.some(v => v >= vertexCount) || !gt.every(Number.isFinite)) throw new Error('Invalid GT mesh');
    return { frames, vertexCount, gt, gtFaces };
  }

  function initialize() {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.autoClear = false;
    renderer.domElement.setAttribute('aria-label', 'Five synchronized interactive model views');
    stage.append(renderer.domElement);

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 100);
    const orbit = new THREE.OrbitControls(camera, renderer.domElement);
    orbit.enablePan = false;
    orbit.minZoom = .65;
    orbit.maxZoom = 4;
    const matrix = new THREE.Matrix4();
    const nextTarget = new THREE.Vector3();
    const palette = Array.from({ length: 32 }, (_, slot) => partColor(slot));
    function makeModelViews(models) {
      return models.map(data => {
        const scene = new THREE.Scene();
        addLighting(scene);
        if (data.kind === 'sq') {
          const parts = makeSqParts(data);
          scene.add(parts);
          return { scene, data, parts };
        }
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
          vertexColors: true, flatShading: true, roughness: .8, side: THREE.DoubleSide
        }));
        scene.add(mesh);
        return { scene, data, mesh };
      });
    }

    function releaseModelViews() {
      if (!active) return;
      for (const { parts, mesh } of active.modelViews) {
        for (const entry of parts ? parts.children : [mesh]) {
          entry.geometry.dispose();
          entry.material.dispose();
        }
      }
    }

    let active;
    let selection = 0;
    let drawRequest = 0;
    let currentFrame = 0;
    let viewports = [];

    function attachGroundTruth(data) {
      if (data.frames.length !== active.frames.length ||
          data.frames.some((id, i) => id !== active.frames[i])) throw new Error('GT frames do not match');
      const stride = data.vertexCount * 3;
      const shape = new THREE.BufferGeometry();
      shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(stride), 3).setUsage(THREE.DynamicDrawUsage));
      shape.setIndex(new THREE.BufferAttribute(data.gtFaces, 1));
      const material = new THREE.MeshBasicMaterial({
        color: 0x479db8, transparent: true, opacity: Number(opacity.value) / 100,
        depthWrite: false, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
      });
      for (const { scene } of active.modelViews) {
        const ghost = new THREE.Mesh(shape, material);
        ghost.frustumCulled = false;
        ghost.renderOrder = 1;
        scene.add(ghost);
      }
      active.overlay = { data, stride, shape, material };
      opacity.disabled = false;
      updateOpacity();
      updateGroundTruth(currentFrame);
    }

    function updateGroundTruth(index) {
      if (!active.overlay) return;
      const { data, stride, shape } = active.overlay;
      const position = shape.attributes.position;
      position.array.set(data.gt.subarray(index * stride, (index + 1) * stride));
      position.needsUpdate = true;
    }

    function updateOpacity() {
      const amount = Number(opacity.value);
      active.overlay.material.opacity = amount / 100;
      active.overlay.material.visible = amount > 0;
      opacityLabel.textContent = amount + '%';
      requestDraw();
    }
    opacity.addEventListener('input', updateOpacity);

    function draw() {
      drawRequest = 0;
      if (!active) return;
      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.setClearColor(0xe9eef7, 1);
      renderer.setScissorTest(true);
      viewports.forEach(([x, y, width, height], i) => {
        if (width <= 0 || height <= 0) return;
        const aspect = width / height;
        const halfHeight = active.radius * 1.04 / Math.min(aspect, 1);
        camera.left = -halfHeight * aspect;
        camera.right = halfHeight * aspect;
        camera.top = halfHeight;
        camera.bottom = -halfHeight;
        camera.updateProjectionMatrix();
        renderer.setViewport(x, y, width, height);
        renderer.setScissor(x, y, width, height);
        renderer.clear();
        renderer.render(active.modelViews[i].scene, camera);
      });
      renderer.setScissorTest(false);
    }

    function requestDraw() {
      if (!drawRequest) drawRequest = requestAnimationFrame(draw);
    }

    function resize() {
      const host = stage.getBoundingClientRect();
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      renderer.setSize(Math.max(1, width), Math.max(1, height));
      viewports = views.map(view => {
        const rect = view.getBoundingClientRect();
        const left = Math.round(rect.left - host.left);
        const top = Math.round(rect.top - host.top);
        const right = Math.round(rect.right - host.left);
        const bottom = Math.round(rect.bottom - host.top);
        return [left, height - bottom, right - left, bottom - top];
      });
      orbit.rotateSpeed = height / Math.max(1, viewports[0][3]);
      requestDraw();
    }

    function resetView() {
      const { targets, radius } = active;
      orbit.target.fromArray(targets[currentFrame]);
      camera.position.copy(orbit.target).add(new THREE.Vector3(1.8, .7, 3).multiplyScalar(radius));
      camera.zoom = active.zoom;
      orbit.update();
      requestDraw();
    }

    function showFrame(index) {
      const { frames, targets, modelViews } = active;
      currentFrame = index;
      updateGroundTruth(index);
      frame.value = index + 1;
      frameLabel.textContent = `${index + 1} / ${frames.length}`;
      frame.setAttribute('aria-valuetext', `Frame ${index + 1} of ${frames.length}`);
      nextTarget.fromArray(targets[index]);
      camera.position.sub(orbit.target).add(nextTarget);
      orbit.target.copy(nextTarget);
      orbit.update();

      for (const { data, parts, mesh } of modelViews) {
        if (parts) {
          setSqPose(parts, data, index, matrix);
        } else {
          const { vertices, faces, slots } = data.meshes[index];
          const shape = geometry(vertices, faces);
          const colors = new Float32Array(vertices.length);
          slots.forEach((slot, i) => palette[slot].toArray(colors, 3 * i));
          shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          mesh.geometry.dispose();
          mesh.geometry = shape;
        }
      }
      requestDraw();
    }

    const stop = bindPlayback(play, () => showFrame((currentFrame + 1) % active.frames.length));
    frame.addEventListener('input', () => {
      stop();
      showFrame(Number(frame.value) - 1);
    });
    reset.addEventListener('click', resetView);
    orbit.addEventListener('change', requestDraw);
    new ResizeObserver(resize).observe(stage);
    return async function selectExample(button) {
      const token = ++selection;
      stop();
      status.hidden = false;
      status.textContent = 'Loading models...';
      opacity.disabled = true;
      opacityLabel.textContent = 'Loading…';
      for (const control of [play, frame, reset]) control.disabled = true;
      try {
        const ttoId = button.dataset.ttoExample;
        const [batch, tto] = await Promise.all([
          loadAsset(button.dataset.modelExample, decodeModels),
          ttoId ? loadAsset(ttoId, decodeExample) : null
        ]);
        if (token !== selection) return;
        if (tto && (tto.frames.length !== batch.frames.length ||
                    tto.frames.some((id, i) => id !== batch.frames[i]))) {
          throw new Error('Model comparison frames do not match');
        }
        const models = tto ? [{ ...tto, kind: 'sq' }, ...batch.models] : batch.models;
        if (models.length !== views.length) throw new Error('Missing model geometry');
        if (active?.overlay) {
          active.overlay.shape.dispose();
          active.overlay.material.dispose();
        }
        releaseModelViews();
        active = { ...batch, modelViews: makeModelViews(models), zoom: ttoId === 'elephant' ? 1.35 : 1 };
        frame.max = active.frames.length;
        showFrame(0);
        resetView();
        resize();
        exampleName.textContent = button.textContent.trim();
        const scores = window.supplementaryMetrics.models[button.dataset.modelExample];
        metrics.forEach((overlay, i) => showClipMetrics(overlay, scores?.[i]));
        previews.forEach(preview => preview.setAttribute('aria-pressed', preview === button));
        status.hidden = true;
        for (const control of [play, frame, reset]) control.disabled = false;
        opacityLabel.textContent = 'GT unavailable';
        const gtAsset = button.dataset.gtExample || batch.gtAsset;
        if (tto || gtAsset) {
          try {
            opacityLabel.textContent = 'Loading…';
            const truth = tto || await loadAsset(gtAsset, decodeGroundTruth);
            if (token !== selection) return;
            attachGroundTruth(truth);
          } catch (error) {
            if (token !== selection) return;
            opacityLabel.textContent = 'GT unavailable';
            console.warn('Could not load the ground-truth overlay', error);
          }
        }
      } catch (error) {
        if (token !== selection) return;
        status.textContent = 'The models could not be loaded. Select a preview to try again.';
        opacityLabel.textContent = 'GT unavailable';
        console.error(error);
      }
    };
  }

  let selectExample;
  function choose(button) {
    observer.disconnect();
    try {
      selectExample ??= initialize();
      selectExample(button);
    } catch (error) {
      status.textContent = 'Unable to start the 3D model comparison. Check that WebGL is enabled.';
      console.error(error);
    }
  }

  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      choose(previews.find(preview => preview.getAttribute('aria-pressed') === 'true'));
    }
  }, { rootMargin: '320px' });
  previews.forEach(preview => preview.addEventListener('click', () => {
    choose(preview);
    stage.scrollIntoView({ block: 'nearest' });
  }));
  observer.observe(stage);
})();
