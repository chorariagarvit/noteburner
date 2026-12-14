// A downloaded attachment page is torn into strips that drop to the bottom of the envelope and lie there until the
// letter is burned (docs/ENVELOPE_DESIGN.md, "Download shredding"). Web Animations only: transform, opacity, filter.

const STRIPS = 10;

/** Cut `sheet` (the page's face) into strips inside `layer`. With reduced motion the strips simply appear in the heap. */
export function shredSheet(sheet, layer, reduce) {
  if (!sheet || !layer) return;
  const lr = layer.getBoundingClientRect();
  const sr = sheet.getBoundingClientRect();
  const W = sheet.offsetWidth;
  const H = sheet.offsetHeight;
  const w = W / STRIPS;
  const sx = sr.width / W || 1;
  const originX = sr.left - lr.left;
  const originY = sr.top - lr.top;
  const already = layer.children.length;

  for (let i = 0; i < STRIPS; i++) {
    const el = document.createElement('div');
    el.className = 'strip';
    el.style.cssText = `left:${originX + i * w * sx}px;top:${originY}px;width:${w * sx}px;height:${H * sx}px`;
    const copy = sheet.cloneNode(true);
    copy.style.cssText = `width:${W}px;height:${H}px;left:${-i * w}px;transform:scale(${sx});transform-origin:0 0;visibility:visible`;
    copy.querySelectorAll('button').forEach((b) => { b.tabIndex = -1; b.disabled = true; });
    el.appendChild(copy);
    layer.appendChild(el);

    // where it lands: lying nearly flat across the bottom, layered like a heap
    const lay = (already + i) % 5;
    const cx = lr.width / 2 + (((i * 37) % 30) - 15);
    const cy = lr.height + 6 - 12 - lay * 7;
    const startCx = originX + (i + 0.5) * w * sx;
    const startCy = originY + (H * sx) / 2;
    const dx = cx - startCx;
    const dy = cy - startCy;
    const rot = 90 + (((i * 29) % 26) - 13);
    const tear = 14 + ((i * 17) % 30);
    el.dataset.rest = `translate(${dx}px, ${dy}px) rotate(${rot}deg)`;
    el.style.transform = el.dataset.rest;
    if (!reduce) {
      el.animate([
        { transform: 'translate(0,0) rotate(0deg)', offset: 0 },
        { transform: `translate(${(i - 4.5) * 5}px, ${tear}px) rotate(${((i % 3) - 1) * 4}deg)`, offset: 0.22, easing: 'ease-out' },
        { transform: `translate(${dx * 0.45 + (i - 4.5) * 3}px, ${dy * 0.5}px) rotate(${rot * 0.5}deg)`, offset: 0.62, easing: 'cubic-bezier(.5,0,.9,.6)' },
        { transform: el.dataset.rest, offset: 1 },
      ], { duration: 1500 + i * 70, delay: i * 90, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' });
    }
  }
}

/** The strips catch fire with the letter. */
export function burnShreds(layer) {
  if (!layer) return;
  [...layer.children].forEach((el, i) => {
    el.animate([
      { filter: 'none', opacity: 1, transform: el.dataset.rest },
      { filter: 'brightness(.55) drop-shadow(0 0 6px #ff7a1a)', opacity: 1, transform: el.dataset.rest, offset: 0.35 },
      { filter: 'brightness(.12) drop-shadow(0 0 12px #ff5a00)', opacity: 0.9, transform: `${el.dataset.rest} scale(.96)`, offset: 0.75 },
      { filter: 'brightness(0)', opacity: 0, transform: `${el.dataset.rest} scale(.7)` },
    ], { duration: 2400, delay: 1300 + (i % 5) * 220 + (i % 2) * 120, easing: 'ease-in', fill: 'both' });
  });
}
