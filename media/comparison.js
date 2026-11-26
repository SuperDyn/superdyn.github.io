(() => {
  const element = id => document.getElementById(id);
  const stage = element('comparison-stage');
  const host = element('comparison-canvas');
  const status = element('comparison-status');
  const split = element('comparison-split');
  const handle = element('comparison-handle');
  const frame = element('comparison-frame');
  const frameLabel = element('comparison-frame-label');
  const play = element('comparison-play');
  const reset = element('comparison-reset');
  const previews = [...document.querySelectorAll('[data-example]')];
  const exampleName = element('example-name');
  const metrics = element('comparison-metrics');

  const { loadAsset, decodeExample, geometry, makeSqParts, setSqPose, addLighting,
    showClipMetrics, bindPlayback } = window.supplementaryViewer;

  function start() {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor('#e9eef7');
    renderer.autoClear = false;
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D comparison');
    host.append(renderer.domElement);

    const decomposition = new THREE.Scene();
    const groundTruth = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 100);
    const orbit = new THREE.OrbitControls(camera, renderer.domElement);
    orbit.enablePan = false;
    orbit.minZoom = .65;
    orbit.maxZoom = 4;

    addLighting(decomposition);
    addLighting(groundTruth);

    let active;
    let selection = 0;
    let width = 1;
    let height = 1;
    let drawRequest = 0;
    let currentFrame = 0;
    let dividerPointer = null;
    const matrix = new THREE.Matrix4();
    const nextTarget = new THREE.Vector3();

    function draw() {
      drawRequest = 0;
      renderer.setScissorTest(false);
      renderer.clear();
      const divider = Math.round(width * Number(split.value) / 100);
      renderer.setScissorTest(true);
      // Clip each scene to its side while keeping the same camera projection.
      if (divider > 0) {
        renderer.setScissor(0, 0, divider, height);
        renderer.render(decomposition, camera);
      }
      if (divider < width) {
        renderer.setScissor(divider, 0, width - divider, height);
        renderer.render(groundTruth, camera);
      }
      renderer.setScissorTest(false);
    }

    function requestDraw() {
      if (!drawRequest) drawRequest = requestAnimationFrame(draw);
    }

    function resize() {
      width = Math.max(1, host.clientWidth);
      height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height);
      const aspect = width / height;
      const halfHeight = (active ? active.data.radius : 1) * 1.03 / Math.min(aspect, 1);
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.left = -halfHeight * aspect;
      camera.right = halfHeight * aspect;
      camera.updateProjectionMatrix();
      requestDraw();
    }

    function resetCamera() {
      const { targets, radius } = active.data;
      orbit.target.fromArray(targets[currentFrame]);
      camera.position.copy(orbit.target).add(new THREE.Vector3(1.8, .7, 3).multiplyScalar(radius));
      camera.zoom = 1;
      orbit.update();
      resize();
    }

    function makeMeshes(data) {
      const parts = makeSqParts(data);
      const gtGeometry = geometry(data.gt.slice(0, data.vertexCount * 3), data.gtFaces);
      gtGeometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
      const gt = new THREE.Mesh(gtGeometry, new THREE.MeshStandardMaterial({
        color: 0x7285a1, side: THREE.DoubleSide, roughness: .78
      }));
      gt.frustumCulled = false;
      return { data, parts, gt };
    }

    function releaseMeshes() {
      if (!active) return;
      decomposition.remove(active.parts);
      groundTruth.remove(active.gt);
      for (const part of active.parts.children) {
        part.geometry.dispose();
        part.material.dispose();
      }
      active.gt.geometry.dispose();
      active.gt.material.dispose();
    }

    function showFrame(index) {
      const { data, parts, gt } = active;
      currentFrame = index;
      frame.value = index + 1;
      frameLabel.textContent = `${index + 1} / ${data.frames.length}`;
      frame.setAttribute('aria-valuetext', `Frame ${index + 1} of ${data.frames.length}`);
      nextTarget.fromArray(data.targets[index]);
      camera.position.sub(orbit.target).add(nextTarget);
      orbit.target.copy(nextTarget);
      orbit.update();
      const stride = data.vertexCount * 3;
      const positions = gt.geometry.attributes.position;
      positions.array.set(data.gt.subarray(index * stride, (index + 1) * stride));
      positions.needsUpdate = true;
      gt.geometry.computeVertexNormals();

      setSqPose(parts, data, index, matrix);
      requestDraw();
    }

    const stop = bindPlayback(play, () => showFrame((currentFrame + 1) % active.data.frames.length));

    async function selectExample(button) {
      const token = ++selection;
      stop();
      status.hidden = false;
      status.textContent = 'Loading 3D example...';
      for (const control of [play, frame, split, reset]) control.disabled = true;
      try {
        const data = await loadAsset(button.dataset.example, decodeExample);
        if (token !== selection) return;
        const next = makeMeshes(data);
        releaseMeshes();
        active = next;
        decomposition.add(active.parts);
        groundTruth.add(active.gt);
        frame.max = data.frames.length;
        showFrame(0);
        resetCamera();
        exampleName.textContent = button.textContent.trim();
        showClipMetrics(metrics, window.supplementaryMetrics.gallery[button.dataset.example]);
        for (const preview of previews) preview.setAttribute('aria-pressed', preview === button);
        status.hidden = true;
        for (const control of [play, frame, split, reset]) control.disabled = false;
      } catch (error) {
        if (token !== selection) return;
        status.textContent = 'The example could not be loaded. Select a preview to try again.';
        console.error(error);
      }
    }

    orbit.addEventListener('change', requestDraw);
    new ResizeObserver(resize).observe(host);
    function updateSplit() {
      stage.style.setProperty('--split', `${split.value}%`);
      stage.classList.toggle('ground-truth-only', split.value === '0');
      requestDraw();
    }

    function moveDivider(event) {
      const box = stage.getBoundingClientRect();
      split.value = Math.round((event.clientX - box.left) / box.width * 100);
      updateSplit();
    }

    split.addEventListener('input', updateSplit);
    handle.addEventListener('pointerdown', event => {
      if (split.disabled || event.button !== 0) return;
      event.preventDefault();
      split.focus({ preventScroll: true });
      dividerPointer = event.pointerId;
      handle.setPointerCapture(event.pointerId);
    });
    window.addEventListener('pointermove', event => {
      if (event.pointerId === dividerPointer) moveDivider(event);
    });
    window.addEventListener('pointerup', event => {
      if (event.pointerId !== dividerPointer) return;
      moveDivider(event);
      dividerPointer = null;
    });
    window.addEventListener('pointercancel', event => {
      if (event.pointerId === dividerPointer) dividerPointer = null;
    });
    frame.addEventListener('input', () => {
      stop();
      showFrame(Number(frame.value) - 1);
    });
    reset.addEventListener('click', resetCamera);
    for (const preview of previews) preview.addEventListener('click', () => selectExample(preview));
    selectExample(previews.find(preview => preview.getAttribute('aria-pressed') === 'true'));
  }

  try {
    start();
  } catch (error) {
    status.textContent = 'The interactive comparison requires a browser with WebGL enabled.';
    console.error(error);
  }
})();
