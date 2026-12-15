/** Pages behind the current one fan out a little; the ones in front are already turned away. */
export function stackStyle(index, page, live = true) {
  const behind = Math.max(0, index - page);
  const turned = Math.max(0, page - index);
  return {
    pointerEvents: live && index === page ? 'auto' : 'none',   // only the page in view takes clicks (and only once the letter is out), never one stacked behind it or the one over the seal
    translate: index < page ? `${-turned * 2}px ${turned * 2}px` : `${behind * 7}px ${behind * 6}px`,
  };
}
