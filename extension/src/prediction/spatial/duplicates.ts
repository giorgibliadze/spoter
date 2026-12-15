/** Conservative near-duplicate grouping; not a claim of scene/subject independence. */
export function similarFingerprint(
  a: string | undefined,
  b: string | undefined,
): boolean {
  if (!a || !b || !/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b))
    return false;
  let bits = 0;
  for (let i = 0; i < 16; i++) {
    let n = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (n) {
      bits++;
      n &= n - 1;
    }
  }
  return bits <= 4;
}
