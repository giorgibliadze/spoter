export const searchProviders = [
  {
    id: "google",
    name: "Google Lens",
    url: "https://lens.google.com/",
    mode: "manual",
  },
  {
    id: "yandex",
    name: "Yandex Images",
    url: "https://yandex.com/images/",
    mode: "manual",
  },
  { id: "tineye", name: "TinEye", url: "https://tineye.com/", mode: "manual" },
  {
    id: "bing",
    name: "Bing Visual Search",
    url: "https://www.bing.com/visualsearch",
    mode: "manual",
  },
] as const;
export function publicImageUrl(value: string) {
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    const privateHost =
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host) ||
      host === "[::1]";
    return u.protocol === "https:" && !privateHost && !u.username && !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
