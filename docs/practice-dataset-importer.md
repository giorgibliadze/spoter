# Practice Dataset Importer

Open `/dataset` (**სასწავლო მონაცემები**) to import HTML, TXT containing HTML, MHTML/MHT, or ZIP archives. Multiple documents and original JPG/PNG/WEBP files can be selected or dropped together. Everything is processed locally. The existing editor, practice page and history remain available.

## Originals, parsing and regression

The three additional uploads were inspected as data, not executed. Two are completed sessions, for two distinct photographs; the middle file is an unfinished panned view of the second photograph. The incomplete session is reported per file, while valid batch members continue importing.

The importer parses inert `parse5` trees. It reads the original `game-image-plane` raster reference separately from answer extraction. Pins are taken from `game-pin-plane`, supporting locked and active draft-pin IDs. Identical representations of a pin are deduplicated; contradictory positions for one ID are rejected. Marker percentage positions remain in original-image coordinates regardless of CSS zoom, pan or display width.

The original pixel dimensions come from decoding the original raster. `aspect-ratio` is only a hint; a 1000 × 666.25 display box is never stored as the original size. Missing originals produce pending sessions with normalized answer/pin metadata and **no invented pixel dimensions**. Originals can be matched to saved images by SHA-256 or an unambiguous asset filename. Matching multiple different hashes to one filename requires a self-contained MHTML instead of silently choosing an image.

The two exact public originals referenced by the supplied snapshots are also cached under `public/practice-originals`, with paths and expected SHA-256 hashes in `src/lib/dataset/originals.json`. This lets the supplied HTML files work on their own. The cache accepts only those exact `spoter.ge/assets/...` paths and fetches only the same-origin local copy; it never follows arbitrary uploaded URLs. Hash verification occurs before using a cached original. These are actual referenced photographs, not substituted sample images or generated content. Other photographs must be supplied locally or in an MHTML archive.

ZIPs are expanded in memory with supported-entry filtering, traversal rejection, a 120 MB input/expanded batch limit and a 250-file limit. Scripts and extensions in ZIPs are not executed. When a batch includes documents, decorative reveal images and unrelated rasters are not submitted for AI analysis. MHTML extracts the main image-plane MIME resource, not a lens copy, connector, revealed ball decoration or screenshot of the completed page.

Regression results from the **entire first additional upload**, also retained as an account-free structural excerpt:

| Field                    | Derived value                   |
| ------------------------ | ------------------------------- |
| Decoded original         | 1600 × 1066                     |
| Revealed X               | 850.4                           |
| Revealed Y               | 619.346                         |
| Distinct selected pins   | 5                               |
| Nearest selected pin     | draft-pin-4                     |
| Nearest pin position     | 984.4032, 616.623436            |
| Nearest pin error        | approximately 134.030855 pixels |
| Reveal overlay container | 114.4 × 114.4 original pixels   |

The last measurement describes the page's `aspect-square` overlay, not a guaranteed physical ball diameter. The decoration's native attributes (84 × 98) and offsets are separate metadata and do not move the ground-truth center. The center is derived from the container's `left` and `top` percentages, never from connector endpoints, pin positions or decorative image offsets. Page percentages may be rounded.

Sanitized excerpts and SHA-256 provenance for all three original uploads are in `tests/fixtures/spoter`. Full account markup, scripts and private page content are not retained in the dataset.

## Blind inference boundary

```mermaid
flowchart LR
  H[Uploaded document] --> L[Original-image locator only]
  L --> I[Original raster resource]
  I --> D[Decode and hash]
  D --> W[Image-only inference worker]
  W --> F[Persist immutable blind run]
  F --> Q[Enable answer extraction]
  H --> Q
  Q --> G[Ground truth and user selections]
  F --> E[Evaluation]
  G --> E
```

The prediction worker accepts **only `{ bitmap }`**. No HTML, marker, connector, ground-truth object, saved aim or revealed location is passed to it. Its dependency tree contains the MediaPipe analyzer and prediction mathematics, not the answer extractor. The importer prepares originals and persists the image-only results for the batch before parsing answers. Browser tests intercept worker payloads and assert this contract using real models and real photographs.

Originals uploaded through the editor are now registered in the local dataset image store. Clean originals start a background image-only analysis. Uploading an already revealed HTML through the editor marks the asset as exposed instead of pretending a later analysis was made before the answer.

Blind runs are keyed by image hash and inserted once; reimports and manual edits cannot overwrite them. Start/completion timestamps, model version, detected landmarks, individual module results, original combined center and ranked candidate order are preserved. Unavailable models or insufficient evidence produce an explicit unavailable result, never a random or hardcoded point. For these sports photographs, reliable two-player gaze may be unavailable even when two bodies are detected.

If a ground-truth document was stored before its original image arrived, later image attachment is resolved without retroactively creating a pre-answer run. Exposure dates and evaluation eligibility are retained. Duplicate files do not add independent examples. Contradictory labels on the same image are flagged and excluded from evaluation/calibration. Later contradictions suspend calibration versions that used that image. Document import alone does not train the vision models.

This guarantees software input separation and chronology where known. It cannot establish whether a person previously saw an answer outside the application or whether an arbitrary user-provided screenshot already has an overlay baked into its pixels; original raster resources must be used.

## Storage and comparison

A separate IndexedDB database, `ai-ball-dataset`, preserves the existing practice database unchanged:

- `assets`: original Blob, SHA-256, decoded dimensions, source identifiers/aliases, names, creation/exposure date, training/evaluation group.
- `runs`: immutable image-only model results, landmarks and module observations, original candidate list, timestamps, model version, optional previously accepted calibration version and its future-image corrected point.
- `sessions`: normalized and pixel ground truth, original imported label, overlay dimensions, user pins, per-pin distances, nearest pin, import date, conflict/exposure state, correction audit and stored error snapshots.
- `calibrations`: frozen training/evaluation membership, normalized bias, held-out before/after errors, acceptance decision, date and invalidation state.

The comparison canvas shows a red AI crosshair when a point exists, a green actual crosshair, the yellow AI error segment and blue user-selection markers. Manual prediction corrections use purple and remain separate from AI accuracy. There is no fabricated red AI marker when inference is unavailable.

Signed horizontal/vertical errors, Euclidean pixel error, diagonal-normalized error and module errors are computed from the frozen original result. Candidate ranking preserves the original candidate order: it reports the rank of the candidate closest to truth. Aggregate ranking evaluation requires at least two candidates. It does not reorder candidates using the answer and then claim the new ordering was predicted.

Search accepts image identifier, document name or hash. Batch reports distinguish imports, duplicates, pending originals and invalid sessions. Reload preserves stored photos and records. Manual corrections require a reason and retain from/to coordinates; AI output never changes. Labels and groups already used by calibration are protected. Removing a session does not delete its saved original or erase exposure history. Metadata JSON export includes provenance/results but intentionally excludes image bytes and is not a full photograph backup. Stored originals remain in IndexedDB; clearing site data removes them.

## Module limits and accuracy

The implemented gaze and head modules use actual MediaPipe landmarks and the existing robust geometric engine. Gaze requires sufficient iris/eye evidence; head orientation is a weak, explicitly labeled geometric cue, not measured eye gaze. Combined inference prefers a valid gaze result, otherwise a valid head-cue result. Both require usable intersecting rays and image-boundary/forward validation.

Body and hand modules retain real pose observations but do not fabricate a ball-location constraint. A validated forensic ball-location module is not implemented. Those modules have no invented coordinates, reliability percentages or accuracy. Tables report unavailable results rather than scoring missing predictions as successes or treating them as zero-error. Ball-center error also cannot establish true 3-D eye-gaze or head-angle accuracy without additional ground-truth measurements.

Descriptive accuracy tables use independent evaluation assets, with one photograph counted once. Exact-byte duplicate images are merged by hash; potentially re-encoded copies sharing source identifiers are conservatively excluded from independent calibration/evaluation counts. A configurable pixel tolerance reports observed counts, not model confidence. Pixel errors should be compared across like-sized images; normalized errors use the original diagonal.

## Adaptive calibration protocol

1. Keep original predictions frozen. Choose training/evaluation groups per image, not per imported session.
2. Require at least **20 independent training photos and 10 fresh evaluation photos**, each with a valid pre-answer combined prediction and a non-conflicting ground truth. These are conservative eligibility thresholds, not a statistical guarantee.
3. Fit normalized signed X/Y bias on training images only.
4. Evaluate that fixed correction once on previously unused evaluation photographs. Accept only a reduction in mean normalized error with all corrected centers inside image bounds.
5. Persist the candidate and all membership, including rejected candidates. A consumed evaluation image is never reused for another calibration change. This implementation also conservatively excludes previously used named training groups from subsequent versions.
6. Apply an accepted version only to future, previously unused images, before their labels are parsed. Store both raw and corrected results and the calibration version. Existing predictions are not retroactively rewritten.

The before/after holdout comparison is used for acceptance and is descriptive, not a final unbiased generalization guarantee. Subsequent unseen photographs are still needed to assess future performance. Existing manual practice-history bias controls remain separate; they are not fed into this blind dataset protocol or used to boost its reported accuracy. Two supplied photographs cannot enable adaptive calibration, so the application reports insufficient data rather than inventing a learned correction.

## Verification

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The full-upload regression is optional outside this workspace; sanitized equivalent fixtures run everywhere. To verify the exact uploaded file without copying private page content into the repository:

```sh
SPOTER_COMPLETED_FIXTURE_PATH='/absolute/path/to/completed-session.txt' npm test
```

For the optional public portrait integration test, also set `VISION_TEST_IMAGE_PATH`. Dataset browser tests always exercise the supplied real sports originals, ZIP/TXT/HTML/MHTML import, immutable image-only runs, missing-original handling, persistence, duplicate detection, manual correction and metadata export. Pure tests cover the exact revealed coordinates, five pins/nearest pin, CSS-size independence, overlay semantics, conflict handling, module error math and independent calibration gates.
