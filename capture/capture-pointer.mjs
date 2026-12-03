export async function installCapturePointer(page) {
  await page.evaluate(() => {
    const pointer = document.createElement('div');
    pointer.setAttribute('aria-hidden', 'true');
    Object.assign(pointer.style, {
      position: 'fixed', inset: '0 auto auto 0', display: 'none',
      pointerEvents: 'none', zIndex: '2147483647',
    });
    const arrow = document.createElement('div');
    Object.assign(arrow.style, {
      width: '16px', height: '22px', transform: 'translate(-2px, -2px)',
      filter: 'drop-shadow(0 1px 2px #000)',
    });
    const arrowShape = document.createElement('div');
    Object.assign(arrowShape.style, {
      width: '100%', height: '100%', background: '#f6f8fb',
      clipPath: 'polygon(0 0, 0 90%, 29% 66%, 50% 100%, 67% 90%, 46% 58%, 100% 58%)',
    });
    const pulse = document.createElement('div');
    Object.assign(pulse.style, {
      position: 'absolute', left: '-12px', top: '-12px', width: '24px', height: '24px',
      border: '2px solid #81c4ff', borderRadius: '50%', opacity: '0',
    });
    arrow.append(arrowShape);
    pointer.append(pulse, arrow);
    document.body.append(pointer);

    let timeout;
    function updatePosition(event) {
      pointer.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
      pointer.style.display = 'block';
      clearTimeout(timeout);
      timeout = setTimeout(() => { pointer.style.display = 'none'; }, 1550);
    }
    document.addEventListener('mousemove', updatePosition, true);
    document.addEventListener('mousedown', (event) => {
      updatePosition(event);
      pulse.animate([
        { transform: 'scale(0.45)', opacity: 0.9 },
        { transform: 'scale(1.3)', opacity: 0 },
      ], { duration: 320, easing: 'ease-out' });
    }, true);
  });
}
