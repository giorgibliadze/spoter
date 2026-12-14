import catalog from "./originals.json";
import { hashBlob } from "./storage";
/** Only exact supplied public asset paths have local, hash-verified cached originals. */
export async function bundledOriginal(source: string): Promise<Blob | null> {
  let url: URL;
  try {
    url = new URL(source, "https://spoter.ge/");
  } catch {
    return null;
  }
  if (url.hostname !== "spoter.ge" || url.search || url.hash) return null;
  const name = url.pathname.split("/").pop()!;
  if (url.pathname !== `/assets/${name}`) return null;
  const entry = (catalog as Record<string, { path: string; sha256: string }>)[
    name
  ];
  if (!entry) return null;
  try {
    const response = await fetch(entry.path, { credentials: "omit" });
    if (!response.ok) return null;
    const blob = await response.blob();
    if ((await hashBlob(blob)) !== entry.sha256) return null;
    return blob;
  } catch {
    return null;
  }
}
