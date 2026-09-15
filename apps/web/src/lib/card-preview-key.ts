/** A deterministic display cache key, not a security or persistence version. */
export function cardPreviewKey(card: unknown): string {
  const json = JSON.stringify(card);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < json.length; i += 1) {
    a = Math.imul(a ^ json.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ json.charCodeAt(i);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
