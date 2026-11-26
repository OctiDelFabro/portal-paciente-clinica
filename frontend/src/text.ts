/** Lowercases and strips accents, so "Julián" and "julian" compare equal. */
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
