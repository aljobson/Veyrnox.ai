// First-party listed samples; verified against lib/musicDiscover.js by the drift test. No runtime web import.
export const DISCOVER_SEEDS = [
    {
        "id": "neon-rain",
        "title": "Neon Rain",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Hip-hop",
        "bpm": 86,
        "musicalKey": "C minor",
        "duration": "0:12",
        "artwork": "/music-discover/samples/neon-rain.svg",
        "recipe": "Rain-soaked boom bap: dusty swung drums, warm upright bass, muted jazz guitar loop, vinyl crackle, a lonely flugelhorn line in the second half. Instrumental, 86 BPM, C minor"
    },
    {
        "id": "pocket-theory",
        "title": "Pocket Theory",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Hip-hop",
        "bpm": 92,
        "musicalKey": "F minor",
        "duration": "0:12",
        "artwork": "/music-discover/samples/pocket-theory.svg",
        "recipe": "Bouncy West Coast-style hip-hop: rubbery synth bass, high whistle lead, clap on two and four, sunny talkbox-like chords, open drop before the hook. Instrumental, 92 BPM, F minor"
    },
    {
        "id": "eastbound-static",
        "title": "Eastbound Static",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Hip-hop",
        "bpm": 78,
        "musicalKey": "D major",
        "duration": "0:12",
        "artwork": "/music-discover/samples/eastbound-static.svg",
        "recipe": "Dark drill-adjacent hip-hop: sliding 808, tight off-grid hats, eerie choir pad, detuned piano stabs, sparse and menacing. Instrumental, 78 BPM, D major"
    },
    {
        "id": "low-key-cinema",
        "title": "Low Key Cinema",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Hip-hop",
        "bpm": 84,
        "musicalKey": "E minor",
        "duration": "0:12",
        "artwork": "/music-discover/samples/low-key-cinema.svg",
        "recipe": "Soul-sample hip-hop: chopped pitched-up string and horn phrases, fat kick, rimshot snare, tambourine, a big cinematic swell at the turnaround. Instrumental, 84 BPM, E minor"
    },
    {
        "id": "corner-light",
        "title": "Corner Light",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Hip-hop",
        "bpm": 96,
        "musicalKey": "A minor",
        "duration": "0:12",
        "artwork": "/music-discover/samples/corner-light.svg",
        "recipe": "Jazzy alternative hip-hop: live bass and drums, Rhodes chords with a flute melody, playful scratch accents, bright and conversational. Instrumental, 96 BPM, A minor"
    },
    {
        "id": "velvet-circuit",
        "title": "Velvet Circuit",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Rock",
        "bpm": 122,
        "musicalKey": "C-sharp minor",
        "duration": "0:12",
        "artwork": "/music-discover/samples/velvet-circuit.svg",
        "recipe": "Synth-driven new wave rock: chorused clean guitar arpeggios, motorik drums, pulsing synth bass, a glassy lead that doubles the hook. Instrumental, 122 BPM, C-sharp minor"
    },
    {
        "id": "iron-harbour",
        "title": "Iron Harbour",
        "creator": "Veyrnox.ai Sessions",
        "section": "For you",
        "mood": "Rock",
        "bpm": 108,
        "musicalKey": "E-flat major",
        "duration": "0:12",
        "artwork": "/music-discover/samples/iron-harbour.svg",
        "recipe": "Heavy stoner rock: down-tuned fuzz guitar riff, thick bass, pounding tom grooves, half-time breakdown, sludgy and huge. Instrumental, 108 BPM, E-flat major"
    }
] as const;
export type DiscoverSeed = typeof DISCOVER_SEEDS[number];
export function buildSamplePrompt(seed: Pick<DiscoverSeed, 'id'>, direction = '') {
    const canonical = DISCOVER_SEEDS.find(s => s.id === seed.id);
    if (!canonical) return '';
    const next = direction.trim().slice(0, 200);
    return (canonical.recipe + (next ? '. New direction: ' + next : '. Create a fresh instrumental variation with a distinct melody and arrangement.')).slice(0, 500);
}
