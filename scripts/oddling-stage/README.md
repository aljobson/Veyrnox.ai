# Oddling preview layers

The live figure in the character builder (website and phone) is a stack of pictures cut from the option tiles in
`public/oddlings/`. These scripts make that stack:

- `public/oddlings/stage/v1/**.webp`: the layers
- `app/veyrnox/_lib/oddlingStageLayers.js`: where each layer sits (generated, do not edit)

Run them only when a tile picture changes. They need macOS with Xcode's command line tools, and use no network.

1. Make a work folder with an `in` folder. Save each tile there as a 256 x 256 PNG, named after its path under
   `public/oddlings/` with `_` for `/` (`face/brows/bushy.webp` becomes `face_brows_bushy.png`).
2. Enlarge, cut out and measure the tiles:

   ```bash
   swiftc -O scripts/oddling-stage/enlarge.swift -o "$WORK/enlarge" && "$WORK/enlarge" "$WORK/in" "$WORK/sr"
   swiftc -O scripts/oddling-stage/lift.swift -o "$WORK/lifter" && "$WORK/lifter" "$WORK/sr" "$WORK/lift"
   swiftc -O scripts/oddling-stage/marks.swift -o "$WORK/marker" && "$WORK/marker" "$WORK/sr" "$WORK/marks.json"
   ```

   The face detector can miss a face it found before. Keep the previous `marks.json` and copy any missing entry across.

3. `node scripts/oddling-stage/build.mjs "$WORK"` cuts every layer. Add a group name (`patches`, `wear`, `hair0` ...) to cut
   only that group.
4. `node --test tests/oddlingStage.test.mjs` checks that every option still shows on the figure.

Phone apps already in the stores keep the positions they were built with. When a picture changes after a release, write the
new set to `v2` (`OUT_DIR` in `build.mjs`) and leave `v1` where it is.
