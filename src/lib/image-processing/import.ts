import { extractMhtml, imageReference } from "./mhtml";
export async function importImage(file: File): Promise<HTMLImageElement> {
  if (file.size > 120 * 1024 * 1024)
    throw new Error("ფაილი აღემატება 120 მბ-ს.");
  let blob: Blob = file;
  if (/\.(mhtml|mht)$/i.test(file.name)) blob = extractMhtml(await file.text());
  else if (/\.html?$/i.test(file.name)) {
    const ref = imageReference(await file.text());
    if (!ref || !/^data:image\/(png|jpeg|webp);base64,/i.test(ref))
      throw new Error(
        "HTML-ისთვის გამოიყენეთ ჩაშენებული ფოტო ან MHTML არქივი. გარე ბმულები არ იტვირთება.",
      );
    const [head, data] = ref.split(",");
    blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
      type: head.slice(5, head.indexOf(";")),
    });
  } else if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) &&
    !/\.(jpe?g|png|webp)$/i.test(file.name)
  )
    throw new Error("აირჩიეთ JPG, PNG, WEBP ან MHTML ფაილი.");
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
