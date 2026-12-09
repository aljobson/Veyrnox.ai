// The curated "Put yourself in" row (web /app and the phone home). Picked by fixed criteria, listed in the PR that added it:
// in TEMPLATE_SWAP_CLIPS, role "the main character" (one person), no car/brand/animal/duo scenes, not a withdrawn duplicate,
// one per scene family, the largest posters per category, plus the two ids proven on staging. Name, video, poster and ratio are copied
// from the template data (tests/templateSwapRow.test.mjs fails if they drift) so the row never imports the 2 MB template catalog.
// Whether a card shows is decided by the server: GET /api/catalog?template_swap_row=1 answers only the ids that are live.
// 2026-11-20: basketball-3, community-billboard-product-swap and community-stadium-ball-control left the row. A one-photo swap can drop the
// second person in the scene (seen on basketball-3, ADR-0351 amendment 12). They stay swappable by direct link; the registry is unchanged.
// 2026-11-20: storefront-hero-swap (no clear lead) and garden-path-tea (no face) are hidden from the registry and the row (amendment 17).
export const TEMPLATE_SWAP_ROW = Object.freeze([
  {"id":"community-broomstick-flight-swap","name":"BROOMSTICK FLIGHT SWAP","video":"/showcase/viral-community-broomstick-flight-swap.mp4","poster":"/showcase/viral-community-broomstick-flight-swap.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-summit-lounge-style","name":"SUMMIT LOUNGE STYLE","video":"/showcase/creator-community-summit-lounge-style.mp4","poster":"/showcase/creator-community-summit-lounge-style.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-urban-fashion-stroll","name":"URBAN FASHION STROLL","video":"/showcase/viral-community-urban-fashion-stroll.mp4","poster":"/showcase/viral-community-urban-fashion-stroll.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-suit-walk","name":"SUIT WALK","video":"/showcase/viral-community-suit-walk.mp4","poster":"/showcase/viral-community-suit-walk.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-street-vendor-swap","name":"STREET VENDOR SWAP","video":"/showcase/creator-community-street-vendor-swap.mp4","poster":"/showcase/creator-community-street-vendor-swap.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-kitchen-fish-slice","name":"KITCHEN FISH SLICE","video":"/showcase/creator-community-kitchen-fish-slice.mp4","poster":"/showcase/creator-community-kitchen-fish-slice.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-brooklyn-bridge-groove","name":"BROOKLYN BRIDGE GROOVE","video":"/showcase/creator-community-brooklyn-bridge-groove.mp4","poster":"/showcase/creator-community-brooklyn-bridge-groove.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-nightclub-dj-set","name":"NIGHTCLUB DJ SET","video":"/showcase/creator-community-nightclub-dj-set.mp4","poster":"/showcase/creator-community-nightclub-dj-set.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-kitchen-dance-swap","name":"KITCHEN DANCE SWAP","video":"/showcase/creator-community-kitchen-dance-swap.mp4","poster":"/showcase/creator-community-kitchen-dance-swap.jpg","aspectRatio":"600 / 1066"},
  {"id":"community-apocalypse-lounge","name":"APOCALYPSE LOUNGE","video":"/showcase/creator-community-apocalypse-lounge.mp4","poster":"/showcase/creator-community-apocalypse-lounge.jpg","aspectRatio":"480 / 854"},
  {"id":"community-natural-face-swap","name":"NATURAL FACE SWAP","video":"/showcase/creator-community-natural-face-swap.mp4","poster":"/showcase/creator-community-natural-face-swap.jpg","aspectRatio":"600 / 1062"},
].map(Object.freeze));
