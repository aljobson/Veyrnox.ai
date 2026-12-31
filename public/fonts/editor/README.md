# Editor fonts

The text fonts the video Editor offers on the website and in the phone app. `app/veyrnox/_lib/editorFonts.mjs` lists them.

The phone app has the same files in `apps/mobile/modules/editor-media/ios/Fonts`. `tests/editorFonts.test.mjs` fails when the two folders differ.

Every file is the publisher's own, only renamed. Merriweather, PT Serif and Quicksand have a Reserved Font Name, so do not subset, convert or edit them.

| Font | Source | Licence |
| --- | --- | --- |
| Figtree, Montserrat, Nunito, Alan Sans, PT Serif, Bangers | `google/fonts` at `d50d12f162efc7bde4ce60f64b03949c56c9f317` | SIL Open Font License 1.1 |
| Merriweather | `google/fonts` at `e9263a54d43d89ddcf351c5ae8ab2179f1aebc89`, the last single-weight files (0.15 MB each, not 4.6 MB) | SIL Open Font License 1.1 |
| Quicksand | `google/fonts` at `f62265cacd`, the single-weight files | SIL Open Font License 1.1 |
| Inter | `@expo-google-fonts/inter` 0.4.3 | SIL Open Font License 1.1 |
| Ubuntu | `google/fonts` at `d50d12f162efc7bde4ce60f64b03949c56c9f317` | Ubuntu Font Licence 1.0 |

The licence texts are in `licences/`.
