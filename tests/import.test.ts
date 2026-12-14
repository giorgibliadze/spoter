import { describe, it, expect } from "vitest";
import {
  decodePart,
  extractMhtml,
  imageReference,
  parseMime,
} from "@/lib/image-processing/mhtml";
import { validateHistory } from "@/lib/storage";
describe("inert archive import", () => {
  it("selects game-image-plane rather than unrelated images", () => {
    expect(
      imageReference(
        '<script>throw 1</script><img src="ad.png"><div class="game-image-plane"><img src="photo.jpg"></div>',
      ),
    ).toBe("photo.jpg");
  });
  it("supports plane background images and HTML entities", () => {
    expect(
      imageReference(
        '<div id="game-image-plane" style="background-image:url(&quot;https://test/photo.jpg?a=1&amp;b=2&quot;)"></div>',
      ),
    ).toBe("https://test/photo.jpg?a=1&b=2");
  });
  it("unfolds MIME headers and decodes quoted-printable", () => {
    const parts = parseMime(
      'Content-Type: multipart/related;\r\n boundary="abc"\r\n\r\n--abc\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n=3Cdiv=3E\r\n--abc--',
    );
    expect(parts).toHaveLength(1);
    expect(new TextDecoder().decode(decodePart(parts[0]))).toBe("<div>");
  });
  it("extracts only the matched image resource", async () => {
    const raw =
      'Content-Type: multipart/related; boundary="X"\r\n\r\n--X\r\nContent-Type: text/html\r\nContent-Location: https://test/practice/\r\n\r\n<div class="game-image-plane"><img src="photo.png"></div>\r\n--X\r\nContent-Type: image/png\r\nContent-Location: https://test/practice/photo.png\r\nContent-Transfer-Encoding: base64\r\n\r\naGVsbG8=\r\n--X--';
    const blob = extractMhtml(raw);
    expect(blob.type).toBe("image/png");
    expect(await blob.text()).toBe("hello");
  });
  it("does not fetch unmatched external resources", () => {
    expect(() =>
      extractMhtml(
        'Content-Type: text/html\n\n<div class="game-image-plane"><img src="https://private.invalid/a.png"></div>',
      ),
    ).toThrow();
  });
  it("rejects malformed history", () => {
    expect(() => validateHistory([{ id: "fake" }])).toThrow();
    expect(() => validateHistory({})).toThrow();
  });
});
