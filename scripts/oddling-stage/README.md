# Oddling preview layers

The live figure in the character builder (website and phone) is a stack of pictures cut from the option tiles in
`public/oddlings/`. These scripts make that stack:

- `public/oddlings/stage/v1/**.webp`, `v2/**.webp` and so on: the layers
- `app/veyrnox/_lib/oddlingStageLayers.js`: where each layer sits, and which folder it is in (generated, do not edit)

What goes round the figure is two pictures. `hat-back`, `hair-back` and `neck-back` are painted behind the head, and `hat`,
`hair` and `neck` in front of it; a flat collar (the ruff, the feather halo) is wholly behind the face. `hair-hang` is plaits,
and the lengths of a mullet, that come from behind the head and lie over the clothes. `hair-back` of a spiked style is its
lower spikes, each with the root that the head hides in the tile. Stubble (`hair/buzz-cut`) is painted on the head itself, and
the undercut and the anvil cut are worn over it. An outfit is `cloth` and, where skin shows, `bare`. `limb` is a built arm or
leg: a leg comes out of the trousers, and an arm hangs in front of the clothes from the edge of its sleeve.

Each hairstyle also says how wide it is at a row of heights (`sides`). `app/veyrnox/_lib/oddlingStageHats.js` uses that to let
hair swell out from under a hat to its own width without a corner, and holds the ears that go behind a brim.

`shapes.mjs` holds the outlines that were traced by hand: hats, hair that its colour does not find, beards, horns, collars,
glasses, piercings, the neckline of each outfit, the chin of each creature, and the places where the wall of a tile shows
between an arm and the clothes (`WALL_GAPS`). Change a number there when a cut edge looks rough, then cut that group again.
After a new cut of an outfit, look at it with small and with big hands too, and with built arms and legs: the line between each
hand and the clothes is in `app/veyrnox/_lib/oddlingStageBody.js`, and where each sleeve and trouser leg ends is in `PLACES` in
`app/veyrnox/_lib/oddlingStageLimbs.js`. Both are measured by hand.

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

3. `node scripts/oddling-stage/build.mjs "$WORK"` cuts every layer. Add group names to cut only those, such as
   `hats,necks` or `hair0,hair1` (`GROUPS` in `build.mjs` lists them). Run one build at a time: each one writes the layer file. Only a
   run of the whole set drops a layer that is no longer made, so finish with one, and delete the picture of such a layer.
4. `node --test tests/oddlingStage.test.mjs tests/oddlingStageJoins.test.mjs` checks that every option still shows on the
   figure and that the pictures still meet. Then look at some random characters: a test does not see a rough edge.

Phone apps already in the stores keep the pictures and positions they were built with. So a build never changes a picture that
is on `main`: it writes a changed one to a new folder, after the last one on `main`, and leaves the old one where it is. Run
`git fetch origin main` first, so that it knows which folders are there.
