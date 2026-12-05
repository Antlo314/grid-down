// On a phone, pull a panel down by its top edge to close it: the same as tapping its X.
// Only panels that have an X can be pulled (the ones that need an answer stay put), and only
// from the top strip, so scrolling a long panel is never mistaken for closing it.

const GRIP = 64; // px from the panel's top edge that count as the handle

export function sheetDrag() {
  let d = null;
  const reset = (sheet, bg) => {
    sheet.style.transition = 'transform .2s cubic-bezier(.2, .9, .3, 1)';
    sheet.style.transform = '';
    if (bg) { bg.style.transition = 'opacity .2s'; bg.style.opacity = ''; }
    setTimeout(() => { sheet.style.transition = ''; sheet.classList.remove('dragging'); if (bg) bg.style.transition = ''; }, 220);
  };

  document.addEventListener('touchstart', (e) => {
    d = null;
    if (e.touches.length !== 1 || window.innerWidth >= 640) return;
    const t = e.target;
    const sheet = t && t.closest ? t.closest('.sheet') : null;
    if (!sheet || !sheet.querySelector(':scope > .sheet-x') || sheet.scrollTop > 0) return;
    if (t.closest('button, a, input, select, textarea, label, [data-act]')) return;
    const p = e.touches[0];
    if (p.clientY - sheet.getBoundingClientRect().top > GRIP) return;
    const bg = sheet.previousElementSibling && sheet.previousElementSibling.classList.contains('sheet-bg') ? sheet.previousElementSibling : null;
    d = { sheet, bg, x0: p.clientX, y0: p.clientY, y: p.clientY, t: e.timeStamp, v: 0, on: false };
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!d) return;
    const p = e.touches[0];
    const dy = p.clientY - d.y0;
    const dx = p.clientX - d.x0;
    if (!d.on) {
      if (dy > 8 && dy > Math.abs(dx) * 1.2) {
        d.on = true;
        d.sheet.style.animation = 'none';
        d.sheet.style.transition = 'none';
        d.sheet.classList.add('dragging');
      } else if (Math.abs(dx) > 14 || dy < -10) { d = null; return; } else return;
    }
    if (e.cancelable) e.preventDefault();
    const dt = Math.max(1, e.timeStamp - d.t);
    d.v = (p.clientY - d.y) / dt; // px per ms
    d.y = p.clientY;
    d.t = e.timeStamp;
    const y = Math.max(0, dy);
    d.sheet.style.transform = `translateY(${Math.round(y)}px)`;
    if (d.bg) d.bg.style.opacity = String(Math.max(0.2, 1 - y / 420));
  }, { passive: false });

  const end = () => {
    const g = d;
    d = null;
    if (!g || !g.on) return;
    const { sheet, bg } = g;
    const pulled = g.y - g.y0;
    if (pulled > 120 || (pulled > 36 && g.v > 0.55)) {
      sheet.style.transition = 'transform .17s ease-in';
      sheet.style.transform = 'translateY(105%)';
      if (bg) { bg.style.transition = 'opacity .17s'; bg.style.opacity = '0'; }
      setTimeout(() => {
        const x = sheet.isConnected ? sheet.querySelector(':scope > .sheet-x') : null;
        if (x) x.click();
        // if the game kept the panel open after all, put it back where it was
        setTimeout(() => { if (sheet.isConnected) reset(sheet, bg); }, 60);
      }, 170);
    } else reset(sheet, bg);
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });
}
