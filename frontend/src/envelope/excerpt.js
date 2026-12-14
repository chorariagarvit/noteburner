/** The first few words of the message, for the letter that unfolds (the whole text is shown below it). */
export function excerpt(text, max = 150) {
  const flat = String(text ?? '').replaceAll(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
}
