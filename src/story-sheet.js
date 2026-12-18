// The same text panel can rest over the map or take over the screen for reading.
export function createStorySheet(element, {
  onExpand, onCollapse, onDismiss, expandOnContentTap = false, building = false, label = (text) => text,
}) {
  const grip = element.querySelector('[data-sheet-grip]');
  const gripText = grip.querySelector('span');
  const title = element.querySelector('[data-sheet-title]');
  const content = element.querySelector('[data-sheet-content]');
  const closeButton = element.querySelector('[data-sheet-close]');
  const mapState = document.body.style;
  let drag = null;
  let suppressClickUntil = 0;
  let compactHeight = 0;
  let pull = null;
  let settling = null;

  const stage = () => element.dataset.stage;
  const inset = () => stage() === 'compact' ? element.offsetHeight : 0;
  const syncInset = () => mapState.setProperty(building ? '--building-inset' : '--story-inset', `${inset()}px`);

  function updateLabels() {
    const expanded = stage() === 'expanded';
    const subject = building ? '건물 안내' : '덕수궁 이야기';
    gripText.textContent = label('자세히 보기');
    grip.setAttribute('aria-expanded', String(expanded));
    if (expanded) grip.setAttribute('aria-label', label(`${subject} 줄이기`));
    else grip.removeAttribute('aria-label');
    closeButton.setAttribute('aria-label', label('닫고 지도 보기'));
  }

  function display(next, { hideGrip = false } = {}) {
    if (element.open && stage() === next) return;
    if (stage() === 'compact') compactHeight = element.offsetHeight;
    clearPull();
    if (element.open) element.close();
    element.dataset.stage = next;
    grip.hidden = hideGrip;
    updateLabels();
    if (next === 'expanded') element.showModal();
    else element.show();
    content.scrollTop = 0;
    title.focus({ preventScroll: true });
    syncInset();
  }

  function close({ animate = false } = {}) {
    if (!element.open || stage() === 'closing') return Promise.resolve();
    clearPull();
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      element.close();
      element.dataset.stage = 'closed';
      syncInset();
      return Promise.resolve();
    }
    const height = element.getBoundingClientRect().height;
    element.style.setProperty('--leaving-height', `${height}px`);
    element.dataset.stage = 'closing';
    syncInset();
    return element.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], {
      duration: 210, easing: 'ease-in', fill: 'forwards',
    }).finished.then((animation) => {
      if (stage() === 'closing') {
        element.close();
        element.dataset.stage = 'closed';
      }
      element.style.removeProperty('--leaving-height');
      animation.cancel();
    });
  }

  function resetDrag() {
    drag = null;
    delete element.dataset.dragging;
    element.style.removeProperty('--drag-height');
  }

  function clearPull() {
    pull = null;
    settling?.cancel();
    settling = null;
    element.style.removeProperty('transform');
  }

  function finishPull(commit) {
    if (!pull) return;
    const { offset } = pull;
    pull = null;
    if (!offset) { clearPull(); return; }
    const collapse = commit && offset >= 54;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      clearPull();
      if (collapse) onCollapse();
      return;
    }
    const distance = collapse ? Math.max(offset, element.offsetHeight - compactHeight) : 0;
    const transform = `translateY(${distance}px)`;
    const animation = element.animate([{ transform: element.style.transform }, { transform }], {
      duration: collapse ? 175 : 160, easing: 'cubic-bezier(.2,.75,.3,1)',
    });
    settling = animation;
    element.style.transform = transform;
    animation.finished.then(() => {
      if (settling !== animation) return;
      settling = null;
      if (collapse && stage() === 'expanded') onCollapse();
      else clearPull();
    }, () => {});
  }

  content.addEventListener('touchstart', (event) => {
    if (stage() !== 'expanded' || grip.hidden || settling || content.scrollTop > 1 || event.target.closest('a, button')) return;
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    pull = { x: touch.clientX, y: touch.clientY, offset: 0, max: element.offsetHeight - compactHeight };
  }, { passive: true });
  content.addEventListener('touchmove', (event) => {
    if (!pull) return;
    if (event.touches.length !== 1 || !event.cancelable) return finishPull(false);
    const touch = event.touches[0];
    const down = touch.clientY - pull.y;
    if (!pull.offset) {
      const across = Math.abs(touch.clientX - pull.x);
      if (Math.max(Math.abs(down), across) < 7) return;
      if (down <= across) { pull = null; return; }
    }
    event.preventDefault();
    pull.offset = Math.min(Math.max(0, down), pull.max);
    element.style.transform = `translateY(${pull.offset}px)`;
  }, { passive: false });
  content.addEventListener('touchend', () => finishPull(true));
  content.addEventListener('touchcancel', () => finishPull(false));

  for (const surface of [grip, content]) {
    surface.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || drag || (surface === content && stage() !== 'compact')) return;
      if (surface === content && event.target.closest('a, button')) return;
      suppressClickUntil = 0;
      const panel = element.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, height: panel.height, bottom: panel.bottom, moved: false };
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      const distance = drag.y - event.clientY;
      if (Math.max(Math.abs(distance), Math.abs(drag.x - event.clientX)) > 10) drag.moved = true;
      if (Math.abs(distance) < 4) return;
      if (stage() === 'compact' && distance < 0 && !element.hasAttribute('data-dragging')) return;
      element.dataset.dragging = '';
      const offset = stage() === 'compact' ? Math.max(0, distance) : distance;
      const height = Math.min(drag.bottom, drag.height + offset);
      element.style.setProperty('--drag-height', `${height}px`);
    });
    surface.addEventListener('pointerup', (event) => {
      if (drag?.id !== event.pointerId) return;
      const distance = drag.y - event.clientY;
      if (drag.moved || Math.abs(distance) > 10) suppressClickUntil = performance.now() + 250;
      resetDrag();
      if (distance > 32 && stage() === 'compact') onExpand();
      if (distance < -32 && stage() === 'expanded') onCollapse();
    });
    surface.addEventListener('pointercancel', resetDrag);
  }
  grip.addEventListener('click', () => {
    if (performance.now() < suppressClickUntil) return;
    if (stage() === 'compact') onExpand();
    else if (stage() === 'expanded') onCollapse();
  });
  if (expandOnContentTap) {
    content.addEventListener('click', (event) => {
      if (stage() !== 'compact' || performance.now() < suppressClickUntil || event.target.closest('a, button')) return;
      onExpand();
    });
  }
  element.addEventListener('wheel', (event) => {
    if (event.deltaY <= 0 || stage() !== 'compact') return;
    event.preventDefault();
    onExpand();
  }, { passive: false });
  closeButton.addEventListener('click', onDismiss);
  element.addEventListener('cancel', (event) => {
    event.preventDefault();
    onDismiss();
  });
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || stage() !== 'compact') return;
    event.preventDefault();
    onDismiss(event);
  });
  new ResizeObserver(syncInset).observe(element);

  return {
    compact: () => display('compact'),
    expand: (options) => display('expanded', options),
    close,
    stage,
    inset,
    updateLabels,
  };
}
