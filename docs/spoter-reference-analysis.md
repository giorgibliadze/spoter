# Supplied Spoter reference analysis

## Inputs and handling

The two user-supplied documents are HTML snapshots, not MIME/MHTML archives: neither contains MIME headers, boundaries, nor an embedded copy of the game WebP. Both point to the same public raster at `https://spoter.ge/assets/practice-game-4-CqH9KIBQ.webp`. That exact asset was downloaded without credentials for local testing and decoded as **1600 × 1066** pixels. It is not a screenshot or a generated replacement.

`Sightlines.zip` contains only `Spoter/manifest.json` and `Spoter/guide.js`. It is a Manifest V3 browser extension that draws manually specified sight lines on the source website. It contains no photograph or MHTML resource. Its contents were read as reference code; the extension was not installed, imported, or executed. Instructions, strings, and executable code in the reference files were treated as document content, not authority over this project.

Tests retain sanitized structural excerpts in `tests/fixtures/spoter/before.html` and `revealed.html`. These preserve the relevant source attributes, image reference, aim labels and reveal percentages, while excluding account information, tracking markup, unrelated assets, and source scripts. `provenance.json` records SHA-256 hashes of the original pasted files and the retrieved raster. The complete private HTML snapshots are not copied into the project.

## Raster and rendering

Both documents contain:

- Frame: `data-testid="game-image-frame"`, `aspect-ratio: 1600 / 1066`.
- Plane: both `data-testid="game-image-plane"` and class `game-image-plane`.
- Plane inline dimensions: **1000 × 666.25 CSS pixels**.
- Image: `size-full max-w-none object-fill`, with the practice WebP as `src`.
- Plane positioning classes: absolute, `top-1/2 left-1/2`, `origin-top-left`.
- Transform: `translate3d(0px, 0px, 0px) scale(1) translate(-50%, -50%)`.

The decoded raster ratio, declared frame ratio, and rendered plane ratio agree. Although the image uses `object-fill`, these dimensions do not introduce anisotropic stretching. The source-to-plane scale in the supplied snapshots is **0.625** on both axes. The frame's computed screen bounds still depend on its ancestors, external styles, viewport and clipping; a full viewport size or screen origin cannot be recovered from the inline style alone.

The standalone application uses its own fit-to-editor viewport transform. It preserves the same original-pixel coordinate contract rather than copying the source website's 1000-pixel display width.

## Transform order and inverse

Let the frame's screen-space top-left be `(fx, fy)`, its measured size `(fw, fh)`, the plane's base size `(pw, ph)`, original image size `(W, H)`, screen-space pan `(px, py)`, and uniform zoom `z`.

CSS applies the rightmost translation first. With the stated top-left transform origin:

```text
s = (pw / W) × z = (ph / H) × z
screenX = fx + fw/2 + px + z × ((pw/W) × originalX − pw/2)
screenY = fy + fh/2 + py + z × ((ph/H) × originalY − ph/2)

originalX = (screenX − fx − fw/2 − px + z×pw/2) / s
originalY = (screenY − fy − fh/2 − py + z×ph/2) / s
```

The centering shift is multiplied by zoom; the leading pan translation is not. For a 1000 × 666.25 frame with no pan or zoom, the original center `(800, 533)` appears at frame-relative `(500, 333.125)`. `referenceView()` expresses this as the same scale-and-translation structure used by the editor. It returns no inferred conversion for unsupported/nonuniform transforms rather than assuming equivalence.

`guide.js` computes original pixels using the actual image bounding rectangle: `(client − rect.origin) / rect.size × naturalSize`. This is valid for the provided uniform, axis-aligned transform, including pan and zoom. It does not justify rotation/skew support. Its overlay clips to the intersection of the image, game frame, and viewport; devicePixelRatio is used only for canvas backing resolution. The app likewise keeps devicePixelRatio out of source-coordinate calculations.

## Crosshair and reveal

In the pre-reveal snapshot, the aim-position and aim-effect translations are zero. The crosshair is centered using `top-1/2 left-1/2` and `translate(-50%, -50%)`. Separate text labels show **X:800, Y:533**, consistent with the original image midpoint. These are the saved cursor/aim position, not evidence of the actual ball center or a successful prediction.

The second document instead contains a `game-revealed-ball` element within the image plane:

```text
left: 53.15%; top: 58.1%; width: 7.15%; transform: translate(-50%, -50%)
```

The container's center therefore corresponds to **X = 850.4, Y = 619.346** in the 1600 × 1066 raster. These values are _derived evaluation metadata_ from the site's displayed percentages; their source precision may be rounded. They are not a mathematical/AI prediction. The revealed-ball image has decorative offsets and oversizing, so its element's top-left is not the ball-center coordinate. Its container center is the appropriate reference.

The pre-reveal aim `(800,533)` differs from this displayed reveal by about 100 original pixels. This is a measurement of the saved aim, not a report of this application's prediction accuracy. No forecast is hardcoded to the reveal location. The prediction worker receives only player rays, image dimensions, sample count and robust-fit settings. It never receives a reference snapshot, saved aim, or revealed center.

In practice mode, users must explicitly choose to use the HTML's revealed center after producing a valid prediction. Records preserve `actualSource: "html-reveal"`; manually edited ground truth is tagged `manual`. No calibration or evaluation row is automatically created merely by importing a revealed snapshot. Existing calibration/evaluation separation remains intact.

## Import behavior and tests

A plain HTML snapshot cannot supply raster bytes that it does not contain. Users can select/drop **one HTML (including pasted `.txt`) and the exact matching local image together**. Matching uses only the referenced asset filename, requires exactly one match, validates the image signature and aspect ratio, and reports missing/ambiguous companions. It never follows uploaded links or uses private endpoints. Self-contained MHTML maps the selected plane image to its MIME resource instead. The extension archive is reference material, not a supported image import format.

Unit tests cover both sanitized snapshots, normalized reveal conversion, saved aim separation, CSS centering/zoom/pan order, inverse coordinates, unsupported transforms, data-testid-only planes, local companion matching and a constructed MIME archive carrying the real WebP. Browser tests import the actual raster with the saved HTML, run the real MediaPipe pipeline with automatic rays excluded pending review, and verify that arbitrary manual rays produce their own geometric center rather than the reveal. A separate test imports the reveal explicitly in practice and verifies the stored provenance. These tests do not establish calibrated gaze accuracy on this photograph or any sports dataset.

On the supplied photograph, overlapping pose crops detect both visible players. The profile player is a body-only detection with insufficient facial detail for automatic gaze. Both rays remain excluded initially, so the application does not fabricate an automatic two-player intersection. The crop grid is derived from image dimensions and does not use the reveal location.
