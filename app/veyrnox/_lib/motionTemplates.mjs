import { motionConcepts } from './motionConcepts.mjs';
import { productLink } from './motionProducts.mjs';
import { validateSubtitleCues } from './subtitleTranscript.js';
// Original Veyrnox motion briefs. Each entry owns its copy, direction and
// sequence. IDs are stable so saved project files can survive reordering.
const packs = [
  ['launch', 'Product launches', 'orbit', '9:16', 'Show the product in context|Isolate its signature detail|Close on the complete product', [
    ['first-light', 'First light', 'A new arrival', 'Light the silhouette from behind, then reveal the front in one slow arc.'],
    ['box-open', 'The unboxing', 'Inside the box', 'Start on the seal, follow the lid up, then settle over the contents.'],
    ['hero-angle', 'Hero angle', 'Made to stand out', 'Hold a low angle on a single object while a narrow reflection moves over its edges.'],
    ['pocket-size', 'Pocket size', 'Small by design', 'Show scale beside a hand, then move to a clean macro view.'],
    ['daily-use', 'One daily ritual', 'Part of the routine', 'Show one ordinary task from start to finish with the product kept in frame.'],
    ['precision', 'Built in detail', 'Look a little closer', 'Use a shallow focus pull between material, fastening and finished edge.'],
    ['drop-day', 'Drop day', 'The collection is here', 'Alternate tightly framed variants on a single coloured plinth.'],
    ['full-turn', 'Studio rotation', 'See every side', 'Turn the product on a fixed pedestal with constant light and accurate geometry.'],
    ['side-by-side', 'Side by side', 'Find your fit', 'Arrange two options at equal scale and highlight only verified differences.'],
    ['maker', 'From the workbench', 'Meet the maker', 'Cut from hands working on the raw material to the finished object.'],
  ]],
  ['creator', 'Creator ads', 'window', '9:16', 'Open on a familiar problem|Show one real action|Invite the viewer to try it', [
    ['creator-demo', 'Show me how', 'Three simple steps', 'Use an eye-level presenter, a clear overhead demonstration and an uncluttered finish.'],
    ['first-look', 'First impressions', 'A first look', 'Frame a consenting creator opening a parcel by a window. Keep reactions natural.'],
    ['proof', 'Before and after', 'What changed?', 'Keep the camera, lighting and crop matched. Use only documented results.'],
    ['question', 'Answer a question', 'You asked', 'Open with a visual question, then demonstrate the answer in one continuous take.'],
    ['solution', 'Problem solved', 'A simpler way', 'Start with the point of friction and show exactly how the product changes the task.'],
    ['three-points', 'Three selling points', 'The short list', 'Use a different close-up for each supplied benefit and avoid adding claims.'],
    ['creator-review', 'Customer story', 'In their words', 'Use an approved quote and show the speaker in their ordinary setting.'],
    ['get-ready', 'Get ready with me', 'Today’s routine', 'Keep mirror framing consistent as the presenter demonstrates a routine.'],
    ['sign-off', 'Closing invitation', 'Take the next step', 'Leave negative space beside the presenter for the final action.'],
  ]],
  ['fashion', 'Fashion and styling', 'split', '9:16', 'Introduce the look|Follow the fabric in motion|Return to a full silhouette', [
    ['runway', 'Street runway', 'On the move', 'Track a confident walk through alternating sun and shade.'],
    ['lookbook', 'Seasonal lookbook', 'The new edit', 'Keep the model at a fixed distance while the surroundings change between looks.'],
    ['outfit-cut', 'Wardrobe cut', 'One pose, three looks', 'Match a hand gesture and stance across outfit changes on the beat.'],
    ['accessory', 'Accessory spotlight', 'The finishing touch', 'Crop close on a bracelet or bag, then pull out to reveal the complete outfit.'],
    ['eyewear', 'Through the lens', 'A different view', 'Cross a bright reflection over a pair of lenses and reveal a daylight portrait.'],
    ['streetwear', 'Streetwear release', 'After hours', 'Frame trainers from pavement height under reflected shop lights.'],
    ['fabric', 'Texture study', 'Feel the weave', 'Rake soft light across the fabric as a hand folds the material.'],
    ['fit-check', 'Fit check', 'From every angle', 'Plan front, side and back poses of the same outfit against a neutral wall.'],
    ['atelier', 'Inside the atelier', 'From sketch to seam', 'Move from chalk markings to a seam and then the garment on a rail.'],
  ]],
  ['shop', 'Shop and packaging', 'grid', '1:1', 'Establish shape and scale|Show the material up close|Place it in the customer’s world', [
    ['listing-set', 'Listing image set', 'The essentials', 'Plan a neutral hero, a detail crop and an in-use view with consistent packaging.'],
    ['flat-lay', 'Flat lay', 'Laid out simply', 'Arrange the kit from directly overhead on matte paper with even spacing.'],
    ['packshot', 'Clean packshot', 'Front and centre', 'Keep the product upright on seamless white with true colour and a subtle contact shadow.'],
    ['floating', 'Weightless display', 'In suspension', 'Suspend the product just above the surface with a soft, connected shadow.'],
    ['on-body', 'On-body detail', 'A closer fit', 'Use a consented wearer and show stitching and scale without changing proportions.'],
    ['ghost-form', 'Invisible form', 'Shape and structure', 'Photograph a fitted garment against a seamless background with a hollow neckline.'],
    ['bundle', 'Bundle reveal', 'Better together', 'Arrange complementary items one at a time without hiding labels.'],
    ['gift-wrap', 'Gift wrap', 'Ready to give', 'Follow a ribbon across a closed box to a hand-written gift card.'],
    ['in-hand', 'In hand', 'True to scale', 'Hold the product at a natural grip point and turn it slowly into daylight.'],
    ['shelf', 'Shelf line-up', 'Choose your favourite', 'Pan across aligned variants with evenly lit labels and a single horizon.'],
  ]],
  ['beauty', 'Beauty and food', 'bloom', '9:16', 'Set the mood with colour|Show texture in motion|Hold the final arrangement', [
    ['serum', 'Serum ritual', 'One drop', 'Follow a glass pipette down to a single bead catching the light.'],
    ['skin', 'Beauty close-up', 'Natural light', 'Move across a softly lit portrait, retaining real skin texture and fine detail.'],
    ['scent', 'Scent notes', 'A trace of fragrance', 'Show a fine spray in backlight beside the bottle and its key ingredients.'],
    ['pour', 'The perfect pour', 'Freshly poured', 'Follow the stream into a clear glass and hold on the surface ripples.'],
    ['splash', 'Splash frame', 'A burst of colour', 'Capture a single splash around a stationary bottle in slow motion.'],
    ['ingredients', 'Ingredient map', 'What goes in', 'Arrange verified ingredients around the finished product on a matching surface.'],
    ['menu', 'Menu feature', 'Today’s special', 'Move from preparation to plating to a clean overhead view.'],
    ['cafe', 'Morning service', 'The first cup', 'Track warm steam from a ceramic cup to a softly lit cafe counter.'],
    ['swatches', 'Palette swatches', 'Colour in daylight', 'Line up material or cosmetic swatches under the same white-balanced light.'],
  ]],
  ['motion', 'Camera and transitions', 'tunnel', '9:16', 'Establish a clear subject|Build the camera move|Land on a stable composition', [
    ['orbit', 'Half orbit', 'Turn the corner', 'Sweep a level camera halfway around the subject while keeping it centred.'],
    ['push', 'Dolly reveal', 'Into focus', 'Move from a wide frame to an intimate close-up on a straight track.'],
    ['wipe', 'Passing wipe', 'Through the crowd', 'Let a close foreground object fill the frame before revealing a new setting.'],
    ['match', 'Match cut', 'Same shape, new place', 'Keep a circular object at the same screen position across two locations.'],
    ['zoom', 'Vertigo zoom', 'A shift in scale', 'Dolly backward and tighten the lens while holding the subject at constant size.'],
    ['crane', 'Rooftop rise', 'Above the streets', 'Lift from a shoulder-level portrait to a wide rooftop skyline.'],
    ['train', 'Platform rush', 'Last departure', 'Hold a still portrait as a train streaks past in the background.'],
    ['mirror', 'Mirror turn', 'The other side', 'Pass through a reflected composition into a matched frontal view.'],
    ['whip', 'Whip pan', 'Change of scene', 'Match two quick lateral pans with a brief blur at their midpoint.'],
    ['freeze', 'Time slice', 'A second suspended', 'Move around a held pose while suspended particles catch side light.'],
  ]],
  ['effects', 'Visual effects', 'pulse', '9:16', 'Start with an everyday scene|Introduce a surprising change|Resolve the visual illusion', [
    ['giant', 'Giant city', 'Out of scale', 'Show a huge original character stepping carefully between miniature rooftops.'],
    ['miniature', 'Pocket world', 'In the palm', 'Frame a tiny village on an open palm with crisp tilt-shift focus.'],
    ['levitate', 'Zero gravity', 'Lift off', 'Raise loose objects in a gentle spiral and preserve their cast shadows.'],
    ['petals', 'Petal drift', 'Carried away', 'Release a cloud of petals from the edge of a coat in a steady breeze.'],
    ['frost', 'Frost line', 'Below zero', 'Grow branching ice crystals across a clear pane from a single point.'],
    ['echo', 'Motion echoes', 'One more step', 'Repeat a dancer’s path with progressively delayed translucent silhouettes.'],
    ['cloudfall', 'Cloud descent', 'Past the skyline', 'Glide through soft clouds into an expansive view of a fictional city.'],
    ['neon', 'Neon pulse', 'Electric night', 'Run a coloured light pulse through the signs along an empty street.'],
    ['billboard', 'Beyond the billboard', 'Break the frame', 'Use forced perspective so a simple object appears to extend beyond the display.'],
    ['smoke', 'Colour in the air', 'Smoke signal', 'Backlight a plume of coloured stage fog around a static silhouette.'],
  ]],
  ['stories', 'Stories and short films', 'horizon', '16:9', 'Meet the central character|Put a choice in their path|Show the consequence', [
    ['lost-map', 'The lost map', 'One last turn', 'A young explorer follows a hand-drawn route to a surprising garden.'],
    ['river', 'Across the river', 'A bridge between us', 'Two neighbours build opposite halves of a bridge and meet in the middle.'],
    ['pet-school', 'Puppy school', 'The first lesson', 'A small dog learns to wait at a gate and earns a joyful welcome.'],
    ['kite', 'Wind and string', 'Up together', 'Two friends untangle a kite and share the moment it lifts.'],
    ['night', 'Midnight carriage', 'The last passenger', 'Use a moving train interior and a mysterious envelope for a restrained suspense scene.'],
    ['romance', 'A second coffee', 'A familiar face', 'Return two old friends to the same cafe table in different seasons.'],
    ['quest', 'The lantern keeper', 'A light in the fog', 'Follow a lantern through a misty forest until a hidden harbour appears.'],
    ['documentary', 'Local voices', 'A place remembered', 'Intercut an approved interview with observed details of a changing neighbourhood.'],
    ['trailer', 'Short film trailer', 'Before the curtain', 'Build tension with a location, a decisive gesture and a hard cut to a title.'],
    ['stop-motion', 'Clay adventure', 'Made by hand', 'Pose a handmade clay creature in stepped movements on a tabletop set.'],
    ['pixel-world', 'Pixel quest', 'One more level', 'Use an original pixel landscape with layered scrolling and a looping walk cycle.'],
    ['wildlife', 'The hidden trail', 'After the rain', 'Follow small footprints through wet leaves to a sheltered woodland clearing.'],
  ]],
  ['present', 'Presenters and explainers', 'window', '16:9', 'Pose the question|Walk through the example|Summarise the takeaway', [
    ['guest', 'Guest interview', 'In conversation', 'Frame the guest at eye level, with a reverse shot and room for a name caption.'],
    ['podcast', 'Podcast highlight', 'Worth hearing', 'Use a close shot of the speaker, a reaction and a two-person wide shot.'],
    ['walkthrough', 'Screen walkthrough', 'See how it works', 'Keep screen details readable and reserve a corner for the presenter.'],
    ['overlay', 'Presenter overlay', 'Behind the screen', 'Place the speaker on the left and keep the demonstration visible on the right.'],
    ['whiteboard', 'Whiteboard lesson', 'One idea at a time', 'Build a diagram with three deliberate marker strokes on a clean board.'],
    ['science', 'Science in motion', 'A closer look', 'Use a physical model to explain the mechanism with one clear change per step.'],
    ['chart', 'Numbers in context', 'Follow the data', 'Use only supplied figures. Keep axes steady while revealing one series at a time.'],
    ['course', 'Course preview', 'Learn by doing', 'Show a sample task and its outcome before introducing the lesson.'],
    ['quiz', 'Quick quiz', 'Make your choice', 'Pause for a response before revealing the correct answer and the reason.'],
    ['founder', 'Founder story', 'Why we began', 'Use a direct address, an early prototype and a return to the present.'],
  ]],
  ['spaces', 'Property and travel', 'horizon', '16:9', 'Arrive at the location|Move through the space|Find a memorable detail', [
    ['property', 'Property tour', 'Step inside', 'Walk from the street through the entrance and into the main room with a level horizon.'],
    ['architecture', 'Building study', 'Lines and light', 'Follow the facade upward while keeping verticals straight.'],
    ['interior', 'Interior reveal', 'Room to breathe', 'Dolly past the doorframe into a softly lit furnished room.'],
    ['staging', 'Staging concept', 'Imagine the space', 'Present a clearly labelled furnishing concept while preserving doors and windows.'],
    ['home', 'At home', 'Morning light', 'Follow changing sunlight across a chair, table and textured curtain.'],
    ['drive', 'Vehicle profile', 'Ready for the road', 'Track along a parked vehicle from the headlight to the full side profile.'],
    ['journey', 'Travel diary', 'A long weekend', 'Link the arrival, a street market and a sunset overlook through colour.'],
    ['field', 'Outdoor gear', 'Off the path', 'Show equipment being packed, carried and used on a real trail.'],
  ]],
  ['social', 'Social and seasonal', 'pulse', '9:16', 'Catch attention|Make the moment personal|End on an invitation', [
    ['weekend', 'Weekend recap', 'The highlights', 'Cut from a wide group scene to a detail and a candid reaction.'],
    ['birthday', 'Birthday message', 'Make a wish', 'Frame a single candle, smiling faces and a gently lit keepsake.'],
    ['graduation', 'Graduation', 'The next chapter', 'Start on a tassel, follow a walk across the stage and end on a family photograph.'],
    ['wedding', 'Wedding vows', 'Our promise', 'Alternate quiet portraits with close details of the ceremony.'],
    ['winter', 'Winter delivery', 'A little surprise', 'Follow a bright parcel down a snowy path to a warm front door.'],
    ['ornament', 'Glass keepsake', 'Inside the globe', 'Reveal a miniature snowy scene inside a reflective glass ornament.'],
    ['autumn', 'Autumn collection', 'A change of season', 'Use amber leaves in the foreground to frame a textured product still.'],
    ['midnight', 'Midnight sale', 'The weekend edit', 'Highlight only a supplied offer with readable dates and an uncomplicated product frame.'],
    ['halloween', 'Lantern night', 'After dark', 'Reveal glowing carved lanterns in sequence along an illustrated garden path.'],
    ['pet-dance', 'Pet dance', 'Little steps', 'Animate a fictional pet with a playful two-step and a pause for the camera.'],
    ['sport', 'Match day', 'The final move', 'Follow a ball from a controlled dribble to a clean shot and team celebration.'],
    ['festival', 'Festival diary', 'From the crowd', 'Cut between stage lights, a wide festival crowd and the final bow.'],
  ]],
  ['design', 'Design and identity', 'grid', '1:1', 'Introduce the identity|Present the important detail|Leave a clear next step', [
    ['mark', 'Logo reveal', 'A new signature', 'Trace the supplied mark on a plain background and hold the resolved silhouette.'],
    ['poster', 'Event poster', 'Save the date', 'Use bold editorial typography above a clear venue and date block.'],
    ['invite', 'Invitation', 'You’re invited', 'Set the occasion in large type and reserve the lower edge for RSVP details.'],
    ['contact', 'Business card', 'Let’s connect', 'Balance a simple mark with a name, role and contact line.'],
    ['flyer', 'Launch flyer', 'Opening soon', 'Place a single large visual above a compact message and address.'],
    ['profile', 'Profile portrait', 'Meet the team', 'Use centred headroom and a clean backdrop that stays clear under a circular crop.'],
    ['thumbnail', 'Video thumbnail', 'The big question', 'Leave a bold empty region for a short title opposite one expressive subject.'],
    ['album', 'Cover artwork', 'A new release', 'Frame an abstract cover image with a restrained title and credit.'],
    ['sticker', 'Sticker sheet', 'Collect the set', 'Arrange hand-drawn original shapes with clean outlines on a flat sheet.'],
    ['mockup', 'Packaging mockup', 'Ready for print', 'Show the supplied design wrapped around a simple paper carton with natural shadows.'],
  ]],
  ['rhythm', 'Performance and sound', 'orbit', '9:16', 'Set the tempo visually|Build a repeating movement|Finish on a strong pose', [
    ['dance', 'Dance loop', 'Find the rhythm', 'Frame a full-body performer returning to the starting pose for a clean loop.'],
    ['duet', 'Dance duet', 'Two in sync', 'Stage mirrored steps between two performers and keep both silhouettes clear.'],
    ['stage', 'Live session', 'Under the lights', 'Move from an instrument detail to a wide stage and then a performer portrait.'],
    ['visualizer', 'Rhythm study', 'In the pulse', 'Time concentric forms to a regular visual rhythm against a dark surface.'],
    ['lyric', 'Type in motion', 'Every word', 'Move short supplied phrases one at a time across a high-contrast background.'],
    ['solo', 'Instrument solo', 'One take', 'Observe the player’s hands closely before following their gaze towards the audience.'],
    ['curtain', 'Show opening', 'Tonight on stage', 'Open a pool of light on the empty stage as a silhouette enters.'],
    ['credits', 'End titles', 'Made together', 'Keep a stable dark background for a sequence of legible contributor names.'],
  ]],
];

export const collections = packs.map(([id, name]) => ({ id, name }));
export const motionTemplates = packs.flatMap(([group, collection, layout, ratio, steps, entries]) =>
  entries.map(([id, name, headline, direction], index) => ({
    id, name, headline, direction, group, collection, layout, ratio, steps: steps.split('|'), index,
  })));

export const palette = ['#55f2d6', '#b99aff', '#f1c75b', '#ff9678', '#91e8ff', '#f99dc8'];
export const formats = { '9:16': [720, 1280], '1:1': [1080, 1080], '16:9': [1280, 720] };
export const sceneLengths = [2, 3, 4, 5, 6, 8, 10];

export function startMotion(template) {
  return {
    version: 1, template: template.id, ratio: template.ratio,
    accent: palette[template.index % palette.length], brand: 'Veyrnox',
    subject: '', direction: template.direction, seconds: 3, footage: true,
    scenes: template.steps.map((step, index) => ({
      title: [template.headline, template.name, 'Veyrnox'][index], line: '', step,
    })),
  };
}

// Project files are data only. Never hydrate a file URL, HTML, model ID or price.
export function readMotion(value) {
  const template = motionTemplates.find(item => item.id === value?.template);
  const valid = (text, limit) => typeof text === 'string' && text.length <= limit;
  if (!template || value.version !== 1 || typeof value.ratio !== 'string' || !Object.hasOwn(formats, value.ratio)
    || typeof value.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.accent) || !sceneLengths.includes(value.seconds)
    || !valid(value.brand, 32) || !valid(value.subject, 160) || !valid(value.direction, 600)
    || !Array.isArray(value.scenes) || !value.scenes.length || value.scenes.length > 8
    || !value.scenes.every(scene => valid(scene?.title, 60) && valid(scene.line, 100) && valid(scene.step, 200))) return null;
  const { ratio, accent, brand, subject, direction, seconds } = value;
  const cues = value.cues;
  if (cues !== undefined && (!Array.isArray(cues) || cues.length > 80 || !cues.every(cue =>
    valid(cue?.text,500) && ['number','string'].includes(typeof cue.start) && ['number','string'].includes(typeof cue.end))
    || (cues.length && !validateSubtitleCues(cues,seconds*value.scenes.length).ok))) return null;
  return { version: 1, template: template.id, ratio, accent, brand, subject, direction, seconds, footage: value.footage === true,
    ...(cues ? { cues:cues.map(({start,end,text})=>({start:Number(start),end:Number(end),text})) } : {}),
    ...(value.burn !== undefined ? {burn:value.burn !== false} : {}),
    ...(valid(value.product?.sku,80) ? { product:{sku:value.product.sku,url:productLink(value.product.url)} } : {}),
    scenes: value.scenes.map(({ title, line, step }) => ({ title, line, step })) };
}

export function shotPrompt(project, index, kind = 'video', garment = false) {
  const scene = project.scenes[index];
  if (garment) return [
    'Image 1 is the adult wearer. Image 2 is the garment reference. Photograph the same adult wearing that garment over appropriate base clothing.',
    'Keep the face, hair, proportions and skin tone consistent. Preserve the material, construction, colour and pattern of the garment. Natural folds, full coverage, no added text.',
    project.subject.trim(), project.direction.trim(), scene.step.trim(),
  ].filter(Boolean).join(' ');
  return [project.subject.trim() || motionConcepts[project.template], project.direction.trim(),
    scene.step.trim() && 'This scene only — ' + scene.step.trim(),
    kind === 'image' ? 'Photoreal still photograph. One composition, no captions or logos. Leave room for titles.'
      : 'Photoreal live action. Film one continuous shot. Leave room for titles. No captions, added logos or music.']
    .filter(Boolean).map(text => /[.!?]$/.test(text) ? text : text + '.').join(' ');
}

export function findMotion(group, query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return motionTemplates.filter(item => {
    if (group && group !== item.group) return false;
    const text = [item.name, item.headline, item.collection, item.direction, motionConcepts[item.id], ...item.steps].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
}
