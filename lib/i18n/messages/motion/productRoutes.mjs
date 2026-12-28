// Keep source-dependent edits on the photo route. Product details and selected
// angles use the same editor and catalogue quotes as the other shop briefs.
export const productRoutes = [
  {
    key: 'single-product', name: 'Single product shot', template: 'first-light',
    shelf: 'shop', kind: 'image', ratio: '1:1',
    subject: 'A compact black camera with a textured grip and one lens',
    steps: [
      'Make one square studio photograph on a pale seamless sweep. Hold the whole item in focus at a slight turn, with equal margins and a short contact shadow.',
    ],
  },
  {
    key: 'product-retouch', name: 'Product photo polish', template: 'precision',
    shelf: 'shop', kind: 'image', ratio: '1:1', requiresPhoto: true,
    subject: 'The original product photo, including its real finish and construction',
    steps: [
      'Keep crop, edges, wear, seams, texture and markings. Balance exposure, reduce glare and remove loose dust from the background only.',
    ],
  },
  {
    key: 'product-match', name: 'Match a product photo', template: 'packshot',
    shelf: 'shop', kind: 'image', ratio: '1:1', requiresPhoto: true,
    subject: 'The supplied product and the original camera setup',
    steps: [
      'Match lens height, crop, orientation, backdrop, light direction and shadow length. Preserve packaging and markings. Stay inside the original frame.',
    ],
  },
  {
    key: 'product-stage', name: 'Stage a product', template: 'listing-set',
    shelf: 'shop', kind: 'image', ratio: '4:5', requiresPhoto: true,
    subject: 'The supplied item in a new setting, retaining its original geometry',
    steps: [
      'Stage the complete item on a pale stone plinth with a plain warm wall, soft side light and a grounded contact shadow. Keep the original viewpoint and colour.',
      'Place the same item on a wooden counter beside a sunlit window. Match the first framing and scale. Keep nearby objects away from its outline.',
      'Move the setting to a matte charcoal shelf with a narrow rim light. Retain the original camera height, proportions and complete silhouette.',
    ],
  },
  {
    key: 'room-stage', name: 'Virtual room staging', template: 'staging',
    shelf: 'shop', kind: 'image', ratio: '16:9', requiresPhoto: true,
    subject: 'The supplied room with illustrative furniture arrangements',
    steps: [
      'Add neutral seating on the visible floor. Preserve walls, openings, view, perspective and lighting in the source photo. Keep exits clear.',
      'Keep the camera locked. Arrange a reading chair, side table and rug. Match floor contact and daylight. Preserve the architecture and view.',
    ],
  },
  {
    key: 'listing-panels', name: 'Product listing panels', template: 'shelf',
    shelf: 'shop', kind: 'image', ratio: '16:9',
    subject: 'A set of ceramic cups in muted colours with a rounded rim',
    steps: [
      'Create a wide introductory banner with the complete set at right and open space at left for a separately added headline. Keep the image free of text.',
      'Fill a second wide panel with one visible construction detail. Use grazing light and a consistent palette. Leave room for verified feature copy.',
      'Show the item at natural scale in a simple everyday setting. Keep its proportions and finish intact. Leave the lower edge clear for a caption.',
      'Return to a clean overview panel with the exact supplied contents evenly spaced. Include only the shown variants. Leave space for an editable closing line.',
    ],
  },
];
