import { extractArchive } from "./mhtml";
import { inspectReference, type ReferenceSnapshot } from "./reference";
const isMarkup = (file: File) =>
  /\.(html?|txt)$/i.test(file.name) || file.type === "text/html";
function companionName(src: string) {
  try {
    return decodeURIComponent(
      new URL(src, "https://local.invalid/").pathname.split("/").pop()!,
    );
  } catch {
    return null;
  }
}
export async function resolveSource(
  file: File,
  companions: File[] = [],
): Promise<{ blob: Blob; reference: ReferenceSnapshot | null }> {
  if (file.size > 120 * 1024 * 1024)
    throw new Error("ფაილი აღემატება 120 მბ-ს.");
  if (/\.(mhtml|mht)$/i.test(file.name))
    return extractArchive(await file.text());
  if (isMarkup(file)) {
    const reference = inspectReference(await file.text());
    const ref = reference?.imageSource;
    if (!ref) throw new Error("HTML-ში ფოტოს სიბრტყე ვერ მოიძებნა.");
    if (/^data:image\/(png|jpeg|webp);base64,/i.test(ref)) {
      const [head, data] = ref.split(",");
      return {
        blob: new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
          type: head.slice(5, head.indexOf(";")),
        }),
        reference,
      };
    }
    const name = companionName(ref);
    const candidates = companions.filter((f) => f !== file && f.name === name);
    if (candidates.length !== 1)
      throw new Error(
        `HTML მხოლოდ ფოტოს ბმულს შეიცავს. ერთად აირჩიეთ HTML და შესაბამისი ფოტო${name ? `: ${name}` : ""}. ან გამოიყენეთ MHTML არქივი. გარე ბმული არ იტვირთება.`,
      );
    if (candidates[0].size > 120 * 1024 * 1024)
      throw new Error("ფოტო აღემატება 120 მბ-ს.");
    return { blob: candidates[0], reference };
  }
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) &&
    !/\.(jpe?g|png|webp)$/i.test(file.name)
  )
    throw new Error("აირჩიეთ JPG, PNG, WEBP, HTML ან MHTML ფაილი.");
  return { blob: file, reference: null };
}
export function sourceFile(files: File[]): File {
  const documents = files.filter(
    (f) => isMarkup(f) || /\.(mhtml|mht)$/i.test(f.name),
  );
  if (documents.length > 1)
    throw new Error(
      "ერთდროულად აირჩიეთ მხოლოდ ერთი HTML ან MHTML და მისი ფოტო.",
    );
  if (!documents.length && files.length !== 1)
    throw new Error("ანალიზისთვის აირჩიეთ ერთი ფოტო.");
  const file = documents[0] ?? files[0];
  if (!file) throw new Error("აირჩიეთ ფაილი.");
  return file;
}
export async function decodeImage(blob: Blob): Promise<HTMLImageElement> {
  const magic = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => magic[i] === n);
  const jpeg = magic[0] === 255 && magic[1] === 216 && magic[2] === 255;
  const webp =
    new TextDecoder().decode(magic.slice(0, 4)) === "RIFF" &&
    new TextDecoder().decode(magic.slice(8, 12)) === "WEBP";
  if (!png && !jpeg && !webp)
    throw new Error("ფაილი არ შეიცავს მხარდაჭერილ რასტრულ ფოტოს.");
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        if (
          !image.naturalWidth ||
          image.naturalWidth * image.naturalHeight > 100_000_000
        )
          reject(new Error("გამოსახულება მეტისმეტად დიდია (100 მეგაპიქსელი)."));
        else resolve(image);
      };
      image.onerror = () =>
        reject(new Error("გამოსახულების წაკითხვა ვერ მოხერხდა."));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function importSource(files: File[]) {
  const file = sourceFile(files);
  const { blob, reference } = await resolveSource(file, files);
  const image = await decodeImage(blob);
  if (
    reference?.declaredSize &&
    Math.abs(
      reference.declaredSize.width / reference.declaredSize.height -
        image.naturalWidth / image.naturalHeight,
    ) > 1e-6
  )
    throw new Error("არჩეული ფოტოს პროპორციები HTML-ის სიბრტყეს არ ემთხვევა.");
  return { image, reference, name: file.name, blob };
}
export async function importImage(file: File): Promise<HTMLImageElement> {
  return (await importSource([file])).image;
}
