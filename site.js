(() => {
  const names = {
    elephant: 'Elephant',
    sidestep: 'Sidestep',
    'husky-turn': 'Husky turn',
    'cattle-swim': 'Cattle swim',
    jump: 'Jump',
    dodge: 'Dodge',
    climb: 'Climb',
    moonwalk: 'Moonwalk',
    'deer-run': 'Deer run',
    'husky-rest': 'Husky rest',
    cetacean: 'Cetacean',
    hang: 'Hang',
    'chicken-motion-a': 'Chicken motion A',
    'deer-rest': 'Deer rest',
    'chicken-motion-b': 'Chicken motion B',
    'quick-dodge': 'Quick dodge',
    'staggered-walk': 'Staggered walk',
    'tumbling-fall': 'Tumbling fall',
    'deer-fall': 'Deer fall',
    'deer-trot': 'Deer trot',
    'crouch-turn': 'Crouch and turn',
    'cattle-run': 'Cattle run',
    'walk-a': 'Walk A',
    'walk-b': 'Walk B',
    dance: 'Dance',
    'walk-c': 'Walk C',
    'ladder-climb': 'Ladder climb',
  };

  const baselineExamples = [
    'elephant', 'jump', 'sidestep', 'quick-dodge', 'deer-run', 'dodge', 'staggered-walk',
    'tumbling-fall', 'deer-fall', 'deer-trot', 'crouch-turn', 'cattle-run', 'walk-a',
    'walk-b', 'dance', 'walk-c', 'moonwalk', 'cattle-swim', 'ladder-climb', 'husky-turn', 'climb',
  ];

  function addExamples(containerId, examples, attributesFor) {
    const container = document.getElementById(containerId);
    for (const id of examples) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'comparison-preview';
      button.setAttribute('aria-pressed', String(id === 'elephant'));
      Object.assign(button.dataset, attributesFor(id));

      const image = document.createElement('img');
      image.src = `media/${id}.webp`;
      image.alt = '';
      image.loading = 'lazy';

      const label = document.createElement('span');
      label.textContent = names[id];
      button.append(image, label);
      container.append(button);
    }
  }

  const viewerExamples = Object.keys(names).slice(0, 20);
  addExamples('viewer-examples', viewerExamples, id => ({ example: id }));

  const independentTto = new Set(['crouch-turn', 'cattle-run', 'walk-a', 'walk-b', 'dance', 'walk-c', 'ladder-climb']);
  addExamples('model-examples', baselineExamples, id => {
    const modelExample = id === 'elephant' ? 'models' : `models-${id}`;
    return independentTto.has(id)
      ? { modelExample, gtExample: `gt-${id}` }
      : { modelExample, ttoExample: id };
  });

  for (const gallery of document.querySelectorAll('[data-scenarios]')) {
    const video = gallery.querySelector('video');
    const caption = gallery.querySelector('[data-caption]');
    const options = [...gallery.querySelectorAll('[data-video]')];
    for (const option of options) {
      option.addEventListener('click', () => {
        if (option.getAttribute('aria-pressed') === 'true') return;
        video.pause();
        video.poster = `media/${option.dataset.video}.webp`;
        video.src = `media/${option.dataset.video}.mp4`;
        caption.textContent = option.textContent;
        for (const item of options) item.setAttribute('aria-pressed', String(item === option));
      });
    }
  }
})();
