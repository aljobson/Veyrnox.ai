// Editable captions stay separate from visual instructions and supplier prompts.
export const specialistPlans = [
  {
    slug: "plan-video-ad", name: "Video Ad", group: "Product ads", template: "first-light", ratio: "16:9",
    subject: "A vintage camera with a brushed silver aperture ring",
    direction: "Let one travelling reflection reveal the product. Keep lens markings and casing faithful to the supplied photo.",
    steps: [
      "Frame a dark camera outline against a soft amber stripe.",
      "Slide across the aperture as the blades open under a narrow beam.",
      "Pull back to a centred camera portrait with the lens facing us.",
    ],
    lines: ["A new perspective", "Follow the light", "See the camera"],
  },
  {
    slug: "plan-product-ad", name: "Product Ad", group: "Product ads", template: "hero-angle", ratio: "9:16",
    subject: "A compact tabletop speaker with a woven grille",
    direction: "Preserve grille texture, dial positions and cabinet proportions. Avoid unverified performance claims.",
    steps: [
      "Start with a tight weave detail and graze it with side light.",
      "Arc around the top edge as a hand turns the volume dial.",
      "Settle at table height with the full speaker and its shadow in view.",
    ],
    lines: ["Small details", "Turn the dial", "Meet the speaker"],
  },
  {
    slug: "plan-features", name: "Product Selling Points", group: "Product ads", template: "three-points", ratio: "9:16",
    subject: "A canvas weekender with brass clips, leather handles and a stitched base",
    direction: "Demonstrate three visible details on the same bag. Use raking light and avoid claims about durability.",
    steps: [
      "Follow a brass clip as it fastens to the side ring.",
      "Pan from the folded handle to its leather underside.",
      "Track the seam around one corner to reveal the broad canvas base.",
    ],
    lines: ["Brass clips", "Leather handles", "Stitched base"],
  },
  {
    slug: "plan-unbox", name: "Product Unboxing Ad", group: "Product ads", template: "box-open", ratio: "9:16",
    subject: "A small ceramic vase packaged in a kraft gift box",
    direction: "Maintain the left hinge and packing order. Shoot on one uninterrupted sand-coloured tabletop.",
    steps: [
      "From overhead, draw the unopened box into a pool of sunlight.",
      "Track the lid upward while a hand parts the tissue once.",
      "Rack focus from the tissue to the upright vase beside its open box.",
    ],
    lines: ["A little surprise", "Inside the box", "Explore the piece"],
  },
  {
    slug: "plan-before-after", name: "Before and After Ad", group: "Product ads", template: "staging", ratio: "16:9",
    subject: "The same loft corner before and after a sofa is placed by the window",
    direction: "Lock lens, sunlight and wall position. Present a staging illustration with unchanged architecture.",
    steps: [
      "Establish the bare loft and its three window frames from waist height.",
      "Hold framing as the seat and back cushions align on the sofa frame.",
      "Reveal a staged corner and hold on the matching window positions.",
    ],
    lines: ["Before styling", "Add the pieces", "Staging example"],
  },
  {
    slug: "plan-how-to-ad", name: "Product Tutorial Ad", group: "Product ads", template: "daily-use", ratio: "9:16",
    subject: "A small glass coffee press and a matching cup",
    direction: "Show the same press throughout. Stage an instructional sequence with clear hand positions and clean cuts.",
    steps: [
      "Frame the empty carafe as measured coffee grounds fall inside.",
      "Watch from the side as water enters and the lid settles onto the rim.",
      "Cut to the lowered plunger and the stream pouring into a cup.",
    ],
    lines: ["Add the grounds", "Fill and steep", "Press and pour"],
  },

  {
    slug: "plan-showcase", name: "Product Showcase", group: "Brand films", template: "full-turn", ratio: "16:9",
    subject: "A sculptural metal desk fan with curved blades",
    direction: "Keep the cage stationary and the blade count consistent. Separate each angle with a neutral reflection.",
    steps: [
      "Begin square to the grille and frame the central disc symmetrically.",
      "Track sideways around the cage to reveal the depth of its casing.",
      "Lower to the base and pull back on a balanced three-quarter view.",
    ],
    lines: ["Front profile", "Side detail", "See the full design"],
  },
  {
    slug: "plan-brand-ad", name: "Brand Ad", group: "Brand films", template: "scent", ratio: "9:16",
    subject: "A fragrance bottle beside orange peel and a lavender stem",
    direction: "Repeat the bottle silhouette across tactile details. Leave clear margins for approved copy.",
    steps: [
      "Follow a coil of orange peel as it lands on a dark stone counter.",
      "Focus through lavender stems onto the bottle behind them.",
      "Hold the bottle against warm backlight as spray crosses the beam.",
    ],
    lines: ["Citrus", "Lavender", "Discover the fragrance"],
  },
  {
    slug: "plan-mission", name: "Mission Story", group: "Brand films", template: "founder", ratio: "16:9",
    subject: "A chair maker showing the craft behind a small wooden chair",
    direction: "Use the maker’s process as evidence. Avoid invented testimony, awards or environmental promises.",
    steps: [
      "Meet the maker at eye level beside a single unfinished chair leg.",
      "Move above the bench to follow a pencil tracing a curved joint.",
      "Frame the maker placing the finished chair beside the workshop window.",
    ],
    lines: ["Why we make", "How we work", "Inside the workshop"],
  },
  {
    slug: "plan-brand-film", name: "Brand TV Commercial", group: "Brand films", template: "drive", ratio: "16:9",
    subject: "A forest-green touring car at rest on a private mountain turnout",
    direction: "Carry the colour of the car through the landscape. Preserve its shape and keep the driver off camera.",
    steps: [
      "Start on deep green pines reflected along the roofline.",
      "Track low beside the parked car as the chrome trim catches daylight.",
      "Widen to frame the vehicle against the mountain pass in still air.",
    ],
    lines: ["An open horizon", "A closer look", "Explore the range"],
  },
  {
    slug: "plan-launch", name: "Product Launch", group: "Brand films", template: "drop-day", ratio: "9:16",
    subject: "A new low-top trainer presented in three approved colours",
    direction: "Keep the sole, lace pattern and camera registration fixed as the colourway changes.",
    steps: [
      "Reveal the toe of the first shoe against a saturated backdrop.",
      "Match cut on the same row of eyelets in a second colour.",
      "Pull back from the third colour and settle on the full side profile.",
    ],
    lines: ["First look", "Another colour", "Find your pair"],
  },
  {
    slug: "plan-campaign", name: "Brand Campaign", group: "Brand films", template: "billboard", ratio: "9:16",
    subject: "A bright orange sphere linking an urban poster series",
    direction: "Use one simple recurring shape across a street launch. Keep all poster surfaces free of generated lettering.",
    steps: [
      "Track a round orange reflection gliding along a bus shelter.",
      "Tilt to find the matching sphere on a tall city display.",
      "Catch the same shape reflected across a shop window at dusk.",
    ],
    lines: ["Look up", "Across the city", "Follow the colour"],
  },
  {
    slug: "plan-behind-scenes", name: "Behind the Scenes", group: "Brand films", template: "atelier", ratio: "16:9",
    subject: "An artisan sewing a leather card holder at a workshop bench",
    direction: "Stay at the maker’s side. Match the thread, tools and unfinished edge between angles.",
    steps: [
      "Establish the cutting mat and line of punched holes in the leather.",
      "Follow a single stitch as the thread tightens against the edge.",
      "Pull back as the maker turns the card holder over for inspection.",
    ],
    lines: ["On the bench", "One stitch", "A final check"],
  },
  {
    slug: "plan-fashion-film", name: "Fashion Film", group: "Brand films", template: "runway", ratio: "9:16",
    subject: "An adult model in a tailored copper coat crosses a sunlit stone passage",
    direction: "Respect the garment’s construction, the model’s identity and the direction of travel.",
    steps: [
      "Frame a long silhouette approaching through a narrow band of sun.",
      "Track the moving sleeve from the side as the coat opens with each step.",
      "Hold the final pose while the coat settles around the hem.",
    ],
    lines: ["The silhouette", "In motion", "Complete the look"],
  },
  {
    slug: "plan-tv-ad", name: "Television Ad", group: "Brand films", template: "pour", ratio: "16:9",
    subject: "A tall iced citrus drink in a transparent faceted glass",
    direction: "Frame widescreen title-safe space and maintain a single continuous fill level across edits.",
    steps: [
      "Begin with a cube of ice turning at the bottom of an empty glass.",
      "Film a golden stream entering and lifting the ice toward the rim.",
      "Resolve on a full glass with condensation and a twist of peel.",
    ],
    lines: ["Start with ice", "Watch the pour", "Serve chilled"],
  },
  {
    slug: "plan-shop-drama", name: "Shoppable Short Drama", group: "Brand films", template: "question", ratio: "9:16",
    subject: "An adult opens a mystery gift to find a folded paper lamp",
    direction: "Tell a short product story with an unresolved question, a discovery and a clear product hold. Keep claims factual.",
    steps: [
      "A puzzled recipient lifts a tissue-wrapped parcel from a plain box.",
      "Lean in as the paper folds open into a small pleated shade.",
      "Move to the glowing lamp on a side table with clear space below.",
    ],
    lines: ["What’s inside?", "Unfold the surprise", "View the lamp"],
  },

  {
    slug: "plan-creator-unbox", name: "Creator Unboxing", group: "Creator videos", template: "gift-wrap", ratio: "9:16",
    subject: "A dark gift box tied with a deep green velvet bow",
    direction: "Use an overhead creator perspective throughout. Match the bow, knot and packaging in the reference.",
    steps: [
      "Bring the untouched package into view with both hands.",
      "Pull one ribbon loop while holding the box steady on the table.",
      "Fold the ribbon to the side and raise the lid towards the camera.",
    ],
    lines: ["First impressions", "Undo the ribbon", "See what’s inside"],
  },
  {
    slug: "plan-creator-change", name: "Creator Before and After", group: "Creator videos", template: "get-ready", ratio: "9:16",
    subject: "An adult creator pinning loose hair with an amber clip",
    direction: "Hold the same mirror angle, hair texture and lighting before and after styling. Avoid performance claims.",
    steps: [
      "Frame the loose hair in a steady side profile.",
      "Follow the creator gathering one section and placing the amber clip.",
      "Return to the original profile to show the finished styling.",
    ],
    lines: ["Before", "Place the clip", "After"],
  },
  {
    slug: "plan-creator-tutorial", name: "Creator Tutorial", group: "Creator videos", template: "creator-demo", ratio: "9:16",
    subject: "An adult barista demonstrating a ceramic pour-over brewer",
    direction: "Alternate the creator’s introduction with close details of the same brewer. Show no endorsements.",
    steps: [
      "The barista presents the dripper and filter at shoulder height.",
      "From overhead, trace a small spiral of water over the coffee bed.",
      "Follow the last drip into the server as the barista raises the cup.",
    ],
    lines: ["My setup", "A slow spiral", "Ready to serve"],
  },
  {
    slug: "plan-creator-solution", name: "Creator Problem and Solution", group: "Creator videos", template: "solution", ratio: "9:16",
    subject: "Tangled charging cables and a compact green travel case",
    direction: "Use tabletop views from one creator’s perspective with consistent cable lengths and pocket positions.",
    steps: [
      "Hold the knotted cables above a crowded desk for a clear opening.",
      "Loop one freed cable and tuck it into the case with both hands.",
      "Sweep across the organised pockets as the case closes neatly.",
    ],
    lines: ["Loose cables?", "Coil and tuck", "Ready to pack"],
  },
  {
    slug: "plan-creator-features", name: "Creator Selling Points", group: "Creator videos", template: "first-look", ratio: "9:16",
    subject: "An adult maker presenting a hand-knitted green scarf by a window",
    direction: "Show only visible features of the garment. Use natural light and maintain the reference weave.",
    steps: [
      "The maker unfolds the scarf between both hands in portrait framing.",
      "Bring the knit close enough to see its rows and border.",
      "Follow the fringe falling as the maker lifts one end into the light.",
    ],
    lines: ["The colour", "The knit", "The finish"],
  },
  {
    slug: "plan-creator-outro", name: "Creator Call to Action", group: "Creator videos", template: "sign-off", ratio: "9:16",
    subject: "An adult baker with a freshly scored loaf at a bakery counter",
    direction: "End with one invitation and clear space beneath the product. Avoid synthetic customer testimonials.",
    steps: [
      "Begin at eye level as the baker brings a loaf towards the lens.",
      "Focus tightly on the scored crust as the loaf turns in both hands.",
      "Widen to a smiling sign-off and hold the loaf above the caption area.",
    ],
    lines: ["Fresh from the oven", "Look at the crust", "See the bakery menu"],
  },
  {
    slug: "plan-review", name: "Testimonial Video", group: "Creator videos", template: "creator-review", ratio: "9:16",
    subject: "An adult gardener demonstrating a brass watering can in a greenhouse",
    direction: "Use a consenting presenter only. Leave opinion and experience to approved customer copy. Do not simulate an endorsement.",
    steps: [
      "Introduce the gardener beside the greenhouse bench with the can visible.",
      "Follow the gardener holding the handle and angling the spout toward a pot.",
      "Finish on the gardener and the actual product with room for the review link.",
    ],
    lines: ["Product review", "A closer look", "Read the full review"],
  },

  {
    slug: "plan-film", name: "Film Sequence", group: "Stories", template: "trailer", ratio: "16:9",
    subject: "An usher in a quiet cinema notices a beam of light before the show",
    direction: "Keep the geometry of the auditorium and the warm projector beam consistent. Build a cinematic reveal through eyelines.",
    steps: [
      "Move down a dark aisle toward the usher in silhouette.",
      "Follow the usher’s gaze to dust particles suspended in the projector beam.",
      "Cut wide as the empty screen glows and the usher quietly takes a seat.",
    ],
    lines: ["Before the doors open", "A flicker of light", "The first screening"],
  },
  {
    slug: "plan-children", name: "Kids Story", group: "Stories", template: "kite", ratio: "16:9",
    subject: "A curious young kite and a patient grown-up at a breezy beach",
    direction: "Tell a gentle story through original paper-cut characters and broad expressions. Keep a safe distance from the sea.",
    steps: [
      "Show a little red kite lying upside down on a beach blanket.",
      "An adult steadies the tail as a light breeze lifts its corners.",
      "Rise with the kite as its ribbon curls into a happy wave.",
    ],
    lines: ["A little kite waits", "Along comes a breeze", "Up it goes!"],
  },
  {
    slug: "plan-adventure", name: "Adventure Story", group: "Stories", template: "lost-map", ratio: "16:9",
    subject: "A forest ranger looking for a wooden marker on an old trail map",
    direction: "Use the map’s folded corner to connect discoveries. Stay on a clearly marked walking trail.",
    steps: [
      "Look over the ranger’s shoulder as a finger traces the map to a fork.",
      "Move with the ranger along a fern-lined path toward a mossy post.",
      "Match the map’s tiny star to a star carved into the marker.",
    ],
    lines: ["A trail on paper", "The path divides", "A familiar sign"],
  },
  {
    slug: "plan-story", name: "Short Story", group: "Stories", template: "night", ratio: "16:9",
    subject: "An unopened letter passed between two neighbours",
    direction: "Let a single red seal carry the plot. Hide addresses and the contents of the letter.",
    steps: [
      "A neighbour discovers a sealed envelope beneath the wrong door.",
      "Follow the red seal down a bright corridor in one steady hand.",
      "A second hand takes the letter and the two neighbours exchange a smile.",
    ],
    lines: ["The wrong door", "A short journey", "The right neighbour"],
  },
  {
    slug: "plan-fantasy", name: "Fantasy Story", group: "Stories", template: "miniature", ratio: "16:9",
    subject: "A tiny wooden windmill asleep inside a clockmaker’s workshop",
    direction: "Give the miniature world believable scale with visible joinery and slow geared movement.",
    steps: [
      "Peer between two large tools to discover the still little windmill.",
      "A small brass gear engages and turns the first wooden sail.",
      "Pull out as warm windows light up throughout the miniature village.",
    ],
    lines: ["A sleeping village", "One turn of a wheel", "Morning arrives"],
  },
  {
    slug: "plan-horror", name: "Atmospheric Horror", group: "Stories", template: "quest", ratio: "16:9",
    subject: "A solitary lantern that moves by itself on a misty forest path",
    direction: "Create suspense through distance and shadow. Keep the setting empty of people and avoid graphic imagery.",
    steps: [
      "Frame a lantern resting on a stump between two dark tree trunks.",
      "Drift behind one trunk and reveal an empty stump in its place.",
      "Find the lantern glowing much closer to the lens at the bottom of frame.",
    ],
    lines: ["A light in the trees", "Where did it go?", "Closer than before"],
  },
  {
    slug: "plan-drama", name: "Short Drama", group: "Stories", template: "train", ratio: "16:9",
    subject: "An adult traveller reconsiders a journey at a quiet station",
    direction: "Let the decision register through stillness and a small hand gesture. Keep the traveller on the safe side of the platform.",
    steps: [
      "Track trolley wheels coming to a stop beside a waiting room bench.",
      "Rise to the traveller pausing over a folded ticket as a train departs.",
      "Follow the traveller folding the ticket away and turning toward the exit.",
    ],
    lines: ["One last train", "A moment to decide", "Another way home"],
  },
  {
    slug: "plan-game", name: "Original Game Trailer", group: "Stories", template: "pixel-world", ratio: "16:9",
    subject: "An original beetle cartographer mapping an amber pixel forest",
    direction: "Use one original pixel character and a locked side view. Keep scale, palette and movement increments consistent.",
    steps: [
      "Scroll past a broken paper bridge and reveal a beetle with a tiny compass.",
      "The beetle rolls a fallen leaf into a ramp and crosses the gap.",
      "Pull back through layers of trees to reveal the next glowing landmark.",
    ],
    lines: ["Explore the canopy", "Build a path", "Find the next landmark"],
  },
  {
    slug: "plan-animation", name: "Animated Short Film", group: "Stories", template: "stop-motion", ratio: "16:9",
    subject: "A tiny clay snail looking for shelter in a garden of oversize leaves",
    direction: "Keep the snail’s shell spiral and handmade texture intact. Move the clay figures in deliberate increments.",
    steps: [
      "Crawl beside the snail as the first drop dents the soft earth.",
      "Tilt upward with its eyes toward a wide leaf bending under the rain.",
      "The snail slides under the leaf and watches the drops roll away.",
    ],
    lines: ["Rain in the garden", "A very big leaf", "Room to rest"],
  },
  {
    slug: "plan-family", name: "Family Moments Montage", group: "Stories", template: "birthday", ratio: "16:9",
    subject: "Three moments from a family birthday supper",
    direction: "Use authorised family references. Preserve the place settings, cake shape and candle positions across the montage.",
    steps: [
      "Establish the family gathering around the table with the cake still uncut.",
      "Catch the family leaning in together as the candlelight goes out.",
      "Drift along the table to hands passing the first slice between plates.",
    ],
    lines: ["All together", "Make a wish", "Save me a slice"],
  },
  {
    slug: "plan-couple", name: "Couple Story", group: "Stories", template: "romance", ratio: "16:9",
    subject: "An adult couple sharing a sunny afternoon at a familiar café",
    direction: "Build intimacy with everyday details. Maintain each adult’s appearance and the direction of their eyelines.",
    steps: [
      "Introduce two cups on a small table with a folded newspaper between them.",
      "A shared joke draws both people out from behind the newspaper.",
      "Ease back from their laughter into the rhythm of the busy terrace.",
    ],
    lines: ["The usual table", "An old joke", "Another afternoon together"],
  },
  {
    slug: "plan-anime", name: "Anime Short", group: "Stories", template: "neon", ratio: "9:16",
    subject: "An original night courier following a ribbon of green light across a rainy city",
    direction: "Animate crisp ink lines, painted backgrounds and held expressions. Keep the courier’s green raincoat consistent.",
    steps: [
      "Track a thin reflected streak of green along the wet pavement.",
      "Tilt to the courier catching the streak in a clear glass pendant.",
      "The pendant glows as the courier looks toward the last lit window.",
    ],
    lines: ["After the rain", "A signal in the street", "One more delivery"],
  },
  {
    slug: "plan-live-portrait", name: "Anime to Live-Action Study", group: "Stories", template: "profile", ratio: "9:16",
    subject: "An original illustrated adult portrait recreated on a live studio set",
    direction: "Match a user-owned drawing to the adult subject, framing, hair part and wardrobe. Preserve natural features and avoid a literal facial morph.",
    steps: [
      "Film the illustrated portrait printed on paper under soft studio light.",
      "Match the printed eyeline to the adult model in the same three-quarter pose.",
      "Let the model turn a few degrees as the light reveals natural fabric and skin texture.",
    ],
    lines: ["The illustration", "Match the pose", "The live portrait"],
  },

  {
    slug: "plan-property-film", name: "Real Estate Video", group: "Property", template: "architecture", ratio: "16:9",
    subject: "A courtyard home with vertical stone walls and a shaded entrance",
    direction: "Follow the actual property reference. Respect boundaries and proportions. Avoid invented amenities, valuations or addresses.",
    steps: [
      "Open wide to establish the relationship between the street and façade.",
      "Track along the stone edge into the shade of the courtyard.",
      "Finish square to the doorway with clear space for viewing information.",
    ],
    lines: ["From the street", "Through the courtyard", "Arrange a viewing"],
  },
  {
    slug: "plan-walkthrough", name: "Property Walkthrough", group: "Property", template: "property", ratio: "16:9",
    subject: "A single-storey home with a garden-facing open living room",
    direction: "Maintain a walkable route at eye level and use only the supplied layout. Prevent shifts to room dimensions or window positions.",
    steps: [
      "Approach the front threshold and pause as the entrance opens.",
      "Glide through the hall following the same strip of timber flooring.",
      "Stop beside the sofa and pan toward the garden through the existing windows.",
    ],
    lines: ["The entrance", "Through the hallway", "The garden view"],
  },
  {
    slug: "plan-home-life", name: "Home Lifestyle", group: "Property", template: "home", ratio: "16:9",
    subject: "A quiet reading corner near the window of an apartment",
    direction: "Demonstrate how a space is used. Keep natural light and furniture scale consistent with the reference.",
    steps: [
      "Establish a woven chair beside a low table in morning light.",
      "Move close as an adult reader places a book and cup on the table.",
      "Look back across the chair toward the window as the curtain stirs.",
    ],
    lines: ["A quiet corner", "Time for a chapter", "Morning at home"],
  },

  {
    slug: "plan-outro", name: "Channel Outro", group: "Social", template: "credits", ratio: "16:9",
    subject: "A cinema spotlight receding from a dark stage",
    direction: "Reserve the right half for a separately added next-video card. Keep the final frame still and uncluttered.",
    steps: [
      "Lock a pool of light on the left of an empty stage.",
      "Draw the edge of the light inward as dust settles in the beam.",
      "Hold on the dimmed stage with a blank right margin for a channel link.",
    ],
    lines: ["Thanks for watching", "More from the series", "Watch next"],
  },
  {
    slug: "plan-faceless", name: "Faceless Video", group: "Social", template: "flat-lay", ratio: "9:16",
    subject: "A travel map, compass and camera arranged on a desk",
    direction: "Keep the framing overhead and only show hands. Conceal personal information, addresses and reflections.",
    steps: [
      "An adult hand unfolds a paper map to reveal a marked walking route.",
      "Slide a brass compass into place at the first bend in the route.",
      "Set down a camera and hold on the completed travel kit.",
    ],
    lines: ["Plan a walk", "Find your bearings", "Pack the camera"],
  },
  {
    slug: "plan-intro", name: "Channel Intro", group: "Social", template: "thumbnail", ratio: "16:9",
    subject: "A wildlife photographer scanning a hillside with binoculars",
    direction: "Create a compact channel opening with a recognisable repeated gesture and space for an edited title.",
    steps: [
      "Begin close to reflections moving across a pair of binoculars.",
      "Track outward as the photographer raises the binoculars toward the hill.",
      "Resolve on an open strip of sky above the ridgeline for the series title.",
    ],
    lines: ["Look closer", "Out in the field", "Today’s episode"],
  },
  {
    slug: "plan-instrument", name: "Instrument Performance Study", group: "Social", template: "solo", ratio: "9:16",
    subject: "An adult cellist demonstrating a slow bow stroke under a stage light",
    direction: "Use silent visuals only. Respect the cello’s scale, the bow grip and the musician’s seated posture. Keep sheet music out of view.",
    steps: [
      "Establish the cello balanced on its endpin beneath a warm spotlight.",
      "Frame the bow hand guiding one smooth silent stroke across the strings.",
      "Back away as the musician relaxes both hands and lowers the bow.",
    ],
    lines: ["Find your position", "Draw the bow", "Rest"],
  },
  {
    slug: "plan-day", name: "Daily Vlog", group: "Social", template: "weekend", ratio: "9:16",
    subject: "An ordinary morning on a shaded kitchen terrace",
    direction: "Keep the camera close to everyday actions. Link the cuts with a green glass and the same slant of daylight.",
    steps: [
      "A hand pushes open the terrace door to let in the early light.",
      "Follow a clear stream of water entering a glass beside a sprig of mint.",
      "Rest beside the glass as a notebook opens in the morning shade.",
    ],
    lines: ["A slow start", "First things first", "Plans for today"],
  },
  {
    slug: "plan-animals", name: "Animal Shorts", group: "Social", template: "pet-dance", ratio: "9:16",
    subject: "A playful dog investigating a moving patch of sunlight on a wooden floor",
    direction: "Shoot at paw height. Preserve coat markings and natural gait. Loop the ending back to the starting pose.",
    steps: [
      "A small dog peeks around the door as sunlight moves across the floor.",
      "Follow its nose toward the bright patch while its ears tip forward.",
      "The dog looks back toward the door and tilts its head once.",
    ],
    lines: ["What’s that?", "A little closer", "There it is again"],
  },

  {
    slug: "plan-explainer", name: "Explainer Video", group: "Learning", template: "overlay", ratio: "16:9",
    subject: "An instructor explaining how to read a contour map",
    direction: "Use a single map reference. Guide attention from one contour to the spacing between contours without adding false labels.",
    steps: [
      "Frame the instructor beside a projected relief map and indicate one curved line.",
      "Move closer as a fingertip follows a narrow cluster of parallel contours.",
      "Pull back to compare the tightly spaced lines with a broad gentle slope.",
    ],
    lines: ["Trace a contour", "Notice the spacing", "Closer lines, steeper slopes"],
  },

  {
    slug: "plan-motion", name: "Motion Graphics", group: "Motion", template: "visualizer", ratio: "16:9",
    subject: "A brass dot sending concentric circles across a charcoal field",
    direction: "Build a seamless visual loop with a fixed centre, evenly paced expansion and a quiet outer margin.",
    steps: [
      "Place a glinting dot at the centre of an empty dark disc.",
      "Expand three thin rings from the dot with a short delay between them.",
      "Fade each ring at the outer edge and return to the original dot.",
    ],
    lines: ["Pulse", "Expand", "Repeat"],
  },
  {
    slug: "plan-data-story", name: "Data Story", group: "Motion", template: "swatches", ratio: "16:9",
    subject: "Three ink swatches representing an illustrative change in colour preference",
    direction: "Use three fixed categories and a common baseline. Reserve measurements for verified caption data. Do not fabricate numbers or causal claims.",
    steps: [
      "Show three coloured strips aligned to one left edge with ample clear space above.",
      "Track across the categories and illuminate the selected strip while the others dim.",
      "Hold on the highlighted category with room alongside for its approved takeaway.",
    ],
    lines: ["Compare the options", "Focus on one category", "Review the difference"],
  },
  {
    slug: "plan-software", name: "Software Demo", group: "Motion", template: "walkthrough", ratio: "16:9",
    subject: "A designer demonstrating how to isolate one layer in a drawing app",
    direction: "Match the supplied interface exactly. Use an anonymous sample document and keep credentials, notifications and private files out of shot.",
    steps: [
      "Begin over a shoulder with the full canvas and visible layer panel in frame.",
      "Slide toward the selected layer while the cursor pauses over its visibility control.",
      "Return to the canvas with that layer isolated and the rest of the interface unchanged.",
    ],
    lines: ["Open the document", "Select a layer", "View it in isolation"],
  },
  {
    slug: "plan-bar-chart", name: "Animated Chart", group: "Motion", template: "chart", ratio: "16:9",
    subject: "An illustrative bar chart built from three coloured stacks",
    direction: "Keep one baseline and equal column widths. Treat values as illustrative unless supplied. Leave numbers and labels to the editor.",
    steps: [
      "Reveal a baseline and three equally spaced locations on a pale grid.",
      "Stack identical blocks vertically at each location with clear pauses between columns.",
      "Lock the camera straight on and outline the tallest column without changing its height.",
    ],
    lines: ["Start at zero", "Build the columns", "Compare heights"],
  },
  {
    slug: "plan-mark", name: "Logo Animation", group: "Motion", template: "mark", ratio: "1:1",
    subject: "An original angular emblem folded from two strips of brushed metal",
    direction: "Follow the reference silhouette, spacing and colours. Animate only the supplied or original shape. Leave the final mark still.",
    steps: [
      "Frame two separated diagonal strips above a muted, textured surface.",
      "Slide both edges along their axes until their inner corners meet.",
      "Pass a soft reflection over the joined emblem and hold the final silhouette.",
    ],
    lines: ["Two shapes", "One gesture", "The finished mark"],
  },
  {
    slug: "plan-demo", name: "Product Demo", group: "Motion", template: "precision", ratio: "9:16",
    subject: "A brass latch securing the flap of a dark leather bag",
    direction: "Demonstrate a single mechanism. Preserve the latch’s orientation and show the actual change of state clearly.",
    steps: [
      "Open with the leather flap lifted just above the fixed brass catch.",
      "Track one hand lowering the flap until both halves of the latch align.",
      "Hold a tight side angle as the brass clasp rotates into the closed position.",
    ],
    lines: ["Find the latch", "Line it up", "Close the clasp"],
  },

  {
    slug: "plan-science", name: "Science Explainer", group: "Learning", template: "science", ratio: "16:9",
    subject: "A tabletop model that shows how meshing gears transfer movement",
    direction: "Use two gears with equal teeth and a fixed centre on each shaft. Maintain contact and show opposite rotation without speed claims.",
    steps: [
      "Show the two stationary gears and their touching teeth from directly above.",
      "A hand turns the wheel on the left clockwise through a quarter turn.",
      "Widen to show the second gear turning counterclockwise as the teeth engage.",
    ],
    lines: ["Two wheels meet", "Turn the first gear", "The second turns the other way"],
  },

  {
    slug: "plan-kinetic", name: "Kinetic Typography", group: "Motion", template: "lyric", ratio: "9:16",
    subject: "Three abstract panels that reveal one short edited word at a time",
    direction: "Leave a clear central band for editable lettering. Synchronise the background motion to the three caption changes without drawing extra text.",
    steps: [
      "Slide a narrow bar upward until it frames an empty dark panel.",
      "Expand two parallel bands apart and leave a wide space between them.",
      "Bring the bands to a slow stop at the outer edges with the centre clear.",
    ],
    lines: ["Lift", "Stretch", "Hold"],
  },
  {
    slug: "plan-motion-lookbook", name: "Motion Lookbook", group: "Motion", template: "lookbook", ratio: "9:16",
    subject: "An adult model presenting a tailored raincoat through matched walking poses",
    direction: "Keep the same model, coat construction and walking direction. Match footfalls at the cut points.",
    steps: [
      "Establish a front three-quarter pose beneath a covered city walkway.",
      "Follow the coat’s side seam through a stride as its hem swings outward.",
      "Hold on a rear three-quarter pose when the model turns toward the light.",
    ],
    lines: ["Front", "In motion", "Back"],
  },

  {
    slug: "plan-clay", name: "Clay Explainer", group: "Learning", template: "maker", ratio: "16:9",
    subject: "A lump of red clay becoming a small bowl through pinching",
    direction: "Show tactile stop-motion increments with thumb marks, a fixed table and a single piece of clay.",
    steps: [
      "A round ball of clay rests in the middle of a wooden board.",
      "A thumb slowly presses a hollow into its centre while the base stays flat.",
      "Pinch around the rim in small steps until a bowl forms.",
    ],
    lines: ["Start with a ball", "Press the centre", "Pinch the rim"],
  },
  {
    slug: "plan-whiteboard", name: "Whiteboard Animation", group: "Learning", template: "whiteboard", ratio: "16:9",
    subject: "A simple board drawing of the water cycle",
    direction: "Use one continuous marker style, blue water and dark outlines. Keep earlier shapes on the board. Reserve terminology for captions.",
    steps: [
      "Draw a pool beneath a small sun and send thin curved arrows upward.",
      "Gather a cluster of dots into a cloud directly above the pool.",
      "Extend short falling strokes from the cloud back to the original pool.",
    ],
    lines: ["Evaporation", "Condensation", "Precipitation"],
  },
  {
    slug: "plan-quiz", name: "Quiz Video", group: "Learning", template: "quiz", ratio: "16:9",
    subject: "Two unmarked cups hiding a small bead on a wooden table",
    direction: "Hold a continuous overhead angle without mirroring or switching cups. Give viewers a silent beat to choose before the reveal.",
    steps: [
      "Show the bead under the cup on the left with the other cup empty.",
      "Slide both cups past each other once and pause in the new positions.",
      "Lift the right cup vertically to reveal the same bead.",
    ],
    lines: ["Watch the left cup", "Where is the bead now?", "Under the right cup"],
  },
  {
    slug: "plan-bilingual", name: "Bilingual Lesson", group: "Learning", template: "sticker", ratio: "16:9",
    subject: "An English and Spanish vocabulary lesson with an orange, a lemon and a pear",
    direction: "Keep the frame uncluttered. Show a single fruit for each bilingual caption. Keep all vocabulary in the editable caption track.",
    steps: [
      "Roll an orange onto the middle of a pale work surface and stop it gently.",
      "Swap to a yellow lemon in the same framing and show its textured skin.",
      "Place a green pear upright and let its curved silhouette fill the centre.",
    ],
    lines: ["Orange · Naranja", "Lemon · Limón", "Pear · Pera"],
  },
  {
    slug: "plan-course", name: "Online Course Video", group: "Learning", template: "course", ratio: "16:9",
    subject: "A brush drawing instructor guiding a first exercise in line weight",
    direction: "Structure one lesson around an objective, a demonstration and practice. Match the original paper, brush and hand throughout.",
    steps: [
      "Overhead, introduce a broad brush and two sample strokes on rice paper.",
      "Follow the tip changing from light to firm pressure along one continuous line.",
      "Slide the page to reveal a clear strip where the learner can practise.",
    ],
    lines: ["Explore line weight", "Press and release", "Try one stroke"],
  },
  {
    slug: "plan-lesson", name: "Educational Video", group: "Learning", template: "ingredients", ratio: "16:9",
    subject: "A botany lesson on the visible parts of a basil leaf",
    direction: "Use a single fresh leaf as a consistent specimen. Keep the frame still enough to inspect the lines on its surface.",
    steps: [
      "Set a basil sprig on a pale surface and isolate one leaf with a pointer.",
      "Follow the raised central vein from the stalk toward the pointed tip.",
      "Widen to show how the finer branching veins spread toward the edges.",
    ],
    lines: ["Find the leaf", "Follow the midrib", "Trace the smaller veins"],
  },
];

const treatments = new Map([
  ["plan-children", "drawnFrame"],
  ["plan-anime", "drawnFrame"],
  ["plan-fantasy", "dimensionalFrame"],
  ["plan-game", "graphicFrame"],
  ["plan-motion", "graphicFrame"],
  ["plan-data-story", "graphicFrame"],
  ["plan-bar-chart", "graphicFrame"],
  ["plan-mark", "graphicFrame"],
  ["plan-kinetic", "graphicFrame"],
  ["plan-whiteboard", "graphicFrame"],
  ["plan-animation", "clayFrame"],
  ["plan-clay", "clayFrame"],
]);

export function specialistTreatment(slug) {
  return treatments.get(slug) ?? 'realFrame';
}
