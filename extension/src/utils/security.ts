export function isSiteUrl(value: unknown) {
  try {
    const u = new URL(String(value));
    return (
      u.protocol === "https:" &&
      ["spoter.ge", "www.spoter.ge"].includes(u.hostname) &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}
export function rasterUrl(value: unknown): string | null {
  try {
    const u = new URL(String(value));
    return isSiteUrl(value) &&
      u.pathname.startsWith("/assets/") &&
      /\.(webp|png|jpe?g)$/i.test(u.pathname)
      ? u.href
      : null;
  } catch {
    return null;
  }
}
