// Grid Down art kit: one look for every 3D model (Tripo) and every card image
// (Dreamina Image 5.0 / Seedream 5.0). scripts/art-kit.js turns this into
// art/ART-KIT.md and a phone-friendly page with copy buttons.

export const LOOK = {
  summary: 'Textured, semi-realistic tabletop miniatures of a modern city during a blackout. Not neon, not cartoon, not photo-real: think premium painted board-game pieces. Any city in the world, never one real place.',
  rules: [
    'Worldwide: no landmarks, no country-specific signs, no flags, no text, no brand names or logos.',
    'Weathered real materials: cracked concrete, asphalt, rusted steel, corrugated metal, tarp, plywood, sandbags, chipped paint, dusty glass.',
    'Muted, desaturated colors. Each zone keeps its color, toned down (faded orange, steel gray, pale blue, olive green, hazard yellow, charred red).',
    'It is night and the power is out. The only light is warm: lanterns, fire, lit windows. Only crews\' camps and strongholds glow (plus a few bulbs at trading posts).',
    'Chunky, readable shapes that still read from above at phone size. Slightly exaggerated proportions are good.',
  ],
  palette: [
    ['Asphalt', '#2b2d31'], ['Concrete', '#8a8d8f'], ['Rust', '#8b4a2b'], ['Fuel orange', '#c2652a'],
    ['Steel', '#7d8b99'], ['Water blue', '#4f7f9e'], ['Garden green', '#6b8a4a'], ['Hazard yellow', '#c9a227'],
    ['Dead zone', '#5a2a24'], ['Warm light', '#ffc76b'],
  ],
  do: ['wear, dirt, rust, patches', 'warm light only where crews live', 'one clear object per model', 'blank signs and boards'],
  dont: ['neon or glowing outlines', 'shiny plastic or toy look', 'real brands, words, flags', 'landmarks of a real city'],
};

// ---------------------------------------------------------------- Tripo

export const TRIPO = {
  settings: [
    ['Mode', 'Text to 3D (or Image to 3D from a concept image)'],
    ['Style', 'None'],
    ['Texture', 'On, HD texture on'],
    ['PBR', 'On'],
    ['Smart Low Poly', 'On, face limit from each card below'],
    ['Export', 'GLB'],
    ['Plan', 'Paid plan for the final models (free-plan models are not for commercial use)'],
  ],
  style: 'Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.',
  negative: 'text, letters, numbers, logos, brand names, writing on signs, flags, neon, glowing outlines, cartoon, plastic toy, people, floating parts, thin wires, pedestal, base plate, background scenery',
  consistency: [
    'Make the Gas Station first and regenerate until you love it. That model is the style master: every other model should look like it came from the same box.',
    'Use the same style ending, negative prompt and settings for every model (the copy buttons below include them).',
    'For the tightest match: in Tripo\'s image generator, use the master\'s image as the reference with the Variants template, cut out each item, then send them through Batch to 3D.',
    'Before saving a model, look at it next to the master. Same wear, same color strength, same chunkiness? Keep it.',
  ],
  models: [
    { group: 'Zones', name: 'Gas Station', makes: 'Fuel', file: 'zone-fuel.glb', faces: 8000, master: true,
      note: 'Make this one first: it becomes the style master for every other model.',
      prompt: 'Small abandoned gas station during a citywide power outage: a flat canopy roof on four square pillars over two old fuel pumps, a small boxy kiosk with dark windows and a half-closed roll-up shutter, dented red fuel cans and a hand pump beside it, on a cracked concrete slab. Faded orange and off-white paint, rust streaks, dust.' },
    { group: 'Zones', name: 'Junkyard', makes: 'Parts', file: 'zone-parts.glb', faces: 8000,
      prompt: 'Compact scrapyard heap: two stacked wrecked cars, a pile of old tires, engine blocks, gears, pipes and bent sheet metal, a small hand-cranked crane built from steel beams, corrugated metal fence panels leaning on the heap. Gray steel, heavy rust, oil stains, chipped blue-gray paint.' },
    { group: 'Zones', name: 'Reservoir', makes: 'Water', file: 'zone-water.glb', faces: 8000,
      prompt: 'City water tower on four steel legs with a rounded tank, a ladder and a catwalk, a small brick pump house next to it, sealed blue water barrels and jugs stacked on a wooden pallet. Weathered pale-blue tank paint, rust at the seams, damp concrete.' },
    { group: 'Zones', name: 'Community Garden', makes: 'Food', file: 'zone-food.glb', faces: 8000,
      prompt: 'Small urban community garden: three raised wooden planter beds full of leafy vegetables and tomato vines, a low plastic greenhouse tunnel, a rain barrel, wooden crates of produce and canned food. Olive and leaf greens, warm weathered wood, scuffed clear plastic.' },
    { group: 'Zones', name: 'Substation', makes: 'Power', file: 'zone-power.glb', faces: 8000,
      prompt: 'Small electrical substation: two large transformers with cooling fins, ceramic insulators on a steel frame gantry, a stack of car batteries and a portable generator, chain-link fence panels with a striped hazard gate. Galvanized steel, chipped hazard-yellow paint, scorch marks.' },
    { group: 'Zones', name: 'Dead Zone', makes: 'nothing (Raiders start here)', file: 'zone-dead.glb', faces: 8000,
      prompt: 'Burned-out collapsed corner building: two broken brick walls with empty window holes, scorched roof beams, a rubble mound of concrete chunks and bent rebar, an overturned shopping cart and a bare toppled sign pole. Charred black, ash gray, rust red.' },
    { group: 'Crew pieces', name: 'Camp', file: 'piece-camp.glb', faces: 3000, glow: 'lantern',
      note: 'Keep it neutral: the game adds the crew\'s color (banner, ground ring, colored light).',
      prompt: 'Small survivor camp: one canvas dome tent and a tarp lean-to, a campfire ring with a cooking pot, a camping lantern hanging from a pole, supply crates and a jerry can, all packed into a small round footprint. Khaki canvas, gray tarp, worn wood, warm lantern light.' },
    { group: 'Crew pieces', name: 'Stronghold', file: 'piece-stronghold.glb', faces: 5000, glow: 'windows',
      note: 'Keep it neutral: the game adds the crew\'s color. Lit windows are the one glow on purpose.',
      prompt: 'Fortified two-story concrete building with its lights back on: boarded and sandbagged ground floor, warm yellow light in the upper windows, solar panels and a small wind turbine on the flat roof, a work light on a mast, a generator and fuel drums by the steel door, a low chain-link fence around a small yard. Concrete gray, rust, warm window glow.' },
    { group: 'Crew pieces', name: 'Raiders', file: 'raiders.glb', faces: 5000, people: true,
      note: 'Take "people" out of the negative prompt for this one (the copy button already does).',
      prompt: 'Menacing raider scavenger, a single standing figure: hooded jacket, gas mask, heavy gloves, a backpack stuffed with loot, a crowbar in one hand and a flashlight in the other, ragged scarf, patched cargo pants, boots. Dark olive, black and rust-red cloth, worn leather. Heroic miniature proportions with a slightly oversized head and hands so it reads from far away.' },
    { group: 'Map', name: 'Trading Post', file: 'trading-post.glb', faces: 4000, glow: 'a few bulbs',
      note: 'The game prints the trade rate (3:1, 2:1) next to it.',
      prompt: 'Trading post made from a shipping container: one long side opened into a counter under a fold-out awning, shelves of goods inside, a hand cart, barrels and crates out front, a blank chalkboard, a string of small bulbs along the awning. Faded teal container paint, rust, worn wood, a few warm bulbs.' },
    { group: 'Map extras (optional)', name: 'Streetlight', file: 'prop-streetlight.glb', faces: 1500,
      note: 'Made unlit: the game switches streetlights on near crews.',
      prompt: 'Single city street lamp: a tall steel pole with a curved arm and a flat lamp head, bolted at the foot, unlit, leaning slightly, peeling gray paint.' },
    { group: 'Map extras (optional)', name: 'Abandoned car', file: 'prop-wreck.glb', faces: 3000,
      prompt: 'Abandoned compact hatchback car with flat tires, dusty windows, one door hanging open, rust on the wheel arches, faded paint.' },
  ],
  gameDoes: [
    'Scales every model to fit its spot, so size in Tripo doesn\'t matter. The front should face you.',
    'Draws the hex ground, the supply routes, number tokens, dice and trade rates, so they line up perfectly and stay readable.',
    'Adds each crew\'s color to camps and strongholds, and turns on lights near crews.',
  ],
  cleanup: [
    'Download each model as GLB with the file name from its card (a doubled ".glb.glb" is fine).',
    'Put them all in one folder, then run: python scripts/shrink-models.py <that folder>',
    'That shrinks the textures for phones and copies the models into public/assets/models/.',
    'Blender is only needed if a model comes out tilted or off-center: fix it there and export GLB again.',
  ],
};

// ---------------------------------------------------------------- cards

export const CARDS = {
  settings: [
    ['Where', 'Dreamina, AI Image'],
    ['Model', 'Image 5.0 (Seedream 5.0)'],
    ['Aspect ratio', '2:3 (cards), 16:9 and 9:16 (title screen)'],
    ['Resolution', '2K'],
    ['Seed', 'Reuse the seed of your best card'],
  ],
  style: 'Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame.',
  negative: 'text, letters, words, numbers, logos, watermark, signature, border, frame, neon, cartoon, anime, photograph, blurry, extra fingers, distorted hands, close-up faces',
  match: 'Match the painting style, lighting and colors of the reference image.',
  consistency: [
    'Make the Fuel card first and regenerate until you love it. That image is the style master.',
    'For every other card, upload the master as a reference image. The copy buttons add a line telling the model to match its style.',
    'Same aspect ratio, resolution, negative prompt and seed every time.',
    'The game puts the name and text over the bottom third, so keep that part dark and calm.',
  ],
  cards: [
    { group: 'Resource cards', name: 'Fuel', file: 'card-fuel.png', icon: 'fuel', color: '#c2652a', master: true,
      note: 'Make this one first: it becomes the style reference for every other card.',
      prompt: 'Three dented red jerry cans and a siphon hose standing on wet cracked asphalt, a puddle reflecting a distant fire.' },
    { group: 'Resource cards', name: 'Parts', file: 'card-parts.png', icon: 'parts', color: '#7d8b99',
      prompt: 'A workbench piled with salvaged parts: gears, a car alternator, bolts, copper wire spools and a wrench, lit by a headlamp beam.' },
    { group: 'Resource cards', name: 'Water', file: 'card-water.png', icon: 'water', color: '#4f7f9e',
      prompt: 'Stacked sealed water jugs and a rain-collection barrel with a dripping spigot, droplets catching warm lantern light.' },
    { group: 'Resource cards', name: 'Food', file: 'card-food.png', icon: 'food', color: '#6b8a4a',
      prompt: 'A wooden crate of fresh vegetables and canned food beside a raised garden bed on a rooftop, soft lantern light.' },
    { group: 'Resource cards', name: 'Power', file: 'card-power.png', icon: 'power', color: '#c9a227',
      prompt: 'A row of old car batteries wired to a small inverter, coiled cables, and one bare light bulb glowing warm.' },
    { group: 'Radio cards', name: 'Guards', file: 'card-guards.png', icon: 'guards', color: '#ffb020',
      prompt: 'Two crew guards behind a sandbag barricade seen from behind, flashlight beams cutting through the dark street ahead.' },
    { group: 'Radio cards', name: 'Convoy', file: 'card-convoy.png', icon: 'convoy', color: '#ffb020',
      prompt: 'A pickup truck and a box truck driving in a line down a dark empty avenue, headlights blazing through dust.' },
    { group: 'Radio cards', name: 'Supply Drop', file: 'card-drop.png', icon: 'drop', color: '#ffb020',
      prompt: 'A wooden supply crate drifting down under a parachute between dark apartment towers, lit by a red flare.' },
    { group: 'Radio cards', name: 'Black Market', file: 'card-market.png', icon: 'market', color: '#ffb020',
      prompt: 'A shady market stall under a tarp in a narrow alley, crates of goods and batteries on the counter, one hanging lantern.' },
    { group: 'Radio cards', name: 'Restored Block', file: 'card-block.png', icon: 'block', color: '#ffb020',
      prompt: 'One city block with its lights back on, warm glowing windows, while the rest of the skyline stays dark.' },
    { group: 'Bonus cards', name: 'Longest Supply Line', file: 'card-bonus-longest.png', icon: 'route', color: '#ffb020',
      prompt: 'A long winding road lined with lanterns and barricades stretching across a dark city to the horizon, seen from above.' },
    { group: 'Bonus cards', name: 'Toughest Crew', file: 'card-bonus-army.png', icon: 'shield', color: '#ffb020',
      prompt: 'A crew of five survivors standing together on a rooftop, seen from behind, silhouetted against a warm fire glow.' },
    { group: 'Card backs', name: 'Resource card back', file: 'card-back-resource.png', back: true,
      note: 'No logo in the image: the game adds it.',
      prompt: 'Card back: dark cracked asphalt texture with a faded yellow road line through the middle, subtle and symmetrical, no objects.' },
    { group: 'Card backs', name: 'Radio card back', file: 'card-back-radio.png', back: true,
      note: 'No logo in the image: the game adds it.',
      prompt: 'Card back: close-up of an old walkie-talkie speaker grille and dials, dark worn metal, a faint amber light, symmetrical.' },
    { group: 'Title screen (optional)', name: 'Key art, wide (16:9)', file: 'keyart-wide.png', ratio: '16:9', keyart: true,
      prompt: 'Title screen background: a wide view of a modern city skyline during a blackout at night, mostly dark, a few neighborhoods lit warmly by survivor crews, thin lines of headlights on empty highways, storm clouds above. Leave the center calm for the game title.' },
    { group: 'Title screen (optional)', name: 'Key art, phone (9:16)', file: 'keyart-tall.png', ratio: '9:16', keyart: true,
      prompt: 'Title screen background, tall phone format: a dark modern city street during a blackout seen from street level, towers rising into storm clouds, a few warm lit windows and a lantern-lit crew camp far down the street. Leave the top half calm for the game title.' },
  ],
};

// The full text to paste for a model or a card (style ending included).
export const tripoPrompt = (m) => `${m.prompt} ${TRIPO.style}`;
export const tripoNegative = (m) => (m.people ? TRIPO.negative.replace('people, ', '') : TRIPO.negative);
export const cardPrompt = (c) => {
  const style = c.keyart ? CARDS.style.replace(' One clear subject in the upper two thirds; the bottom third darker and simple for card text.', '') : CARDS.style;
  return `${c.prompt} ${style}${c.master ? '' : ` ${CARDS.match}`}`;
};
