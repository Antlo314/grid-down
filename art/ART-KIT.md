# Grid Down art kit

Textured, semi-realistic tabletop miniatures of a modern city during a blackout. Not neon, not cartoon, not photo-real: think premium painted board-game pieces. Any city in the world, never one real place.

## The look

- Worldwide: no landmarks, no country-specific signs, no flags, no text, no brand names or logos.
- Weathered real materials: cracked concrete, asphalt, rusted steel, corrugated metal, tarp, plywood, sandbags, chipped paint, dusty glass.
- Muted, desaturated colors. Each zone keeps its color, toned down (faded orange, steel gray, pale blue, olive green, hazard yellow, charred red).
- It is night and the power is out. The only light is warm: lanterns, fire, lit windows. Only crews' camps and strongholds glow (plus a few bulbs at trading posts).
- Chunky, readable shapes that still read from above at phone size. Slightly exaggerated proportions are good.

Palette: Asphalt `#2b2d31` · Concrete `#8a8d8f` · Rust `#8b4a2b` · Fuel orange `#c2652a` · Steel `#7d8b99` · Water blue `#4f7f9e` · Garden green `#6b8a4a` · Hazard yellow `#c9a227` · Dead zone `#5a2a24` · Warm light `#ffc76b`

Do: wear, dirt, rust, patches; warm light only where crews live; one clear object per model; blank signs and boards.

Don't: neon or glowing outlines; shiny plastic or toy look; real brands, words, flags; landmarks of a real city.

## 3D models (Tripo)

| Setting | Value |
| --- | --- |
| Mode | Text to 3D (or Image to 3D from a concept image) |
| Style | None |
| Texture | On, HD texture on |
| PBR | On |
| Smart Low Poly | On, face limit from each card below |
| Export | GLB |
| Plan | Paid plan for the final models (free-plan models are not for commercial use) |

Keeping them one set:

1. Make the Gas Station first and regenerate until you love it. That model is the style master: every other model should look like it came from the same box.
2. Use the same style ending, negative prompt and settings for every model (the copy buttons below include them).
3. For the tightest match: in Tripo's image generator, use the master's image as the reference with the Variants template, cut out each item, then send them through Batch to 3D.
4. Before saving a model, look at it next to the master. Same wear, same color strength, same chunkiness? Keep it.

Negative prompt (every model except Raiders):

```
text, letters, numbers, logos, brand names, writing on signs, flags, neon, glowing outlines, cartoon, plastic toy, people, floating parts, thin wires, pedestal, base plate, background scenery
```

### Zones

**Gas Station** (makes Fuel): save as `public/assets/models/zone-fuel.glb`, face limit 8,000

Make this one first: it becomes the style master for every other model.

```
Small abandoned gas station during a citywide power outage: a flat canopy roof on four square pillars over two old fuel pumps, a small boxy kiosk with dark windows and a half-closed roll-up shutter, dented red fuel cans and a hand pump beside it, on a cracked concrete slab. Faded orange and off-white paint, rust streaks, dust. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Junkyard** (makes Parts): save as `public/assets/models/zone-parts.glb`, face limit 8,000

```
Compact scrapyard heap: two stacked wrecked cars, a pile of old tires, engine blocks, gears, pipes and bent sheet metal, a small hand-cranked crane built from steel beams, corrugated metal fence panels leaning on the heap. Gray steel, heavy rust, oil stains, chipped blue-gray paint. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Reservoir** (makes Water): save as `public/assets/models/zone-water.glb`, face limit 8,000

```
City water tower on four steel legs with a rounded tank, a ladder and a catwalk, a small brick pump house next to it, sealed blue water barrels and jugs stacked on a wooden pallet. Weathered pale-blue tank paint, rust at the seams, damp concrete. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Community Garden** (makes Food): save as `public/assets/models/zone-food.glb`, face limit 8,000

```
Small urban community garden: three raised wooden planter beds full of leafy vegetables and tomato vines, a low plastic greenhouse tunnel, a rain barrel, wooden crates of produce and canned food. Olive and leaf greens, warm weathered wood, scuffed clear plastic. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Substation** (makes Power): save as `public/assets/models/zone-power.glb`, face limit 8,000

```
Small electrical substation: two large transformers with cooling fins, ceramic insulators on a steel frame gantry, a stack of car batteries and a portable generator, chain-link fence panels with a striped hazard gate. Galvanized steel, chipped hazard-yellow paint, scorch marks. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Dead Zone** (makes nothing (Raiders start here)): save as `public/assets/models/zone-dead.glb`, face limit 8,000

```
Burned-out collapsed corner building: two broken brick walls with empty window holes, scorched roof beams, a rubble mound of concrete chunks and bent rebar, an overturned shopping cart and a bare toppled sign pole. Charred black, ash gray, rust red. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

### Crew pieces

**Camp**: save as `public/assets/models/piece-camp.glb`, face limit 3,000, glow: lantern

Keep it neutral: the game adds the crew's color (banner, ground ring, colored light).

```
Small survivor camp: one canvas dome tent and a tarp lean-to, a campfire ring with a cooking pot, a camping lantern hanging from a pole, supply crates and a jerry can, all packed into a small round footprint. Khaki canvas, gray tarp, worn wood, warm lantern light. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Stronghold**: save as `public/assets/models/piece-stronghold.glb`, face limit 5,000, glow: windows

Keep it neutral: the game adds the crew's color. Lit windows are the one glow on purpose.

```
Fortified two-story concrete building with its lights back on: boarded and sandbagged ground floor, warm yellow light in the upper windows, solar panels and a small wind turbine on the flat roof, a work light on a mast, a generator and fuel drums by the steel door, a low chain-link fence around a small yard. Concrete gray, rust, warm window glow. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Raiders**: save as `public/assets/models/raiders.glb`, face limit 5,000

Take "people" out of the negative prompt for this one (the copy button already does).

```
Menacing raider scavenger, a single standing figure: hooded jacket, gas mask, heavy gloves, a backpack stuffed with loot, a crowbar in one hand and a flashlight in the other, ragged scarf, patched cargo pants, boots. Dark olive, black and rust-red cloth, worn leather. Heroic miniature proportions with a slightly oversized head and hands so it reads from far away. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

Negative prompt for this one:

```
text, letters, numbers, logos, brand names, writing on signs, flags, neon, glowing outlines, cartoon, plastic toy, floating parts, thin wires, pedestal, base plate, background scenery
```

### Map

**Trading Post**: save as `public/assets/models/trading-post.glb`, face limit 4,000, glow: a few bulbs

The game prints the trade rate (3:1, 2:1) next to it.

```
Trading post made from a shipping container: one long side opened into a counter under a fold-out awning, shelves of goods inside, a hand cart, barrels and crates out front, a blank chalkboard, a string of small bulbs along the awning. Faded teal container paint, rust, worn wood, a few warm bulbs. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

### Map extras (optional)

**Streetlight**: save as `public/assets/models/prop-streetlight.glb`, face limit 1,500

Made unlit: the game switches streetlights on near crews.

```
Single city street lamp: a tall steel pole with a curved arm and a flat lamp head, bolted at the foot, unlit, leaning slightly, peeling gray paint. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

**Abandoned car**: save as `public/assets/models/prop-wreck.glb`, face limit 3,000

```
Abandoned compact hatchback car with flat tires, dusty windows, one door hanging open, rust on the wheel arches, faded paint. Style: stylized realistic tabletop miniature for a strategy board game, hand-painted PBR textures, weathered modern-day materials, muted desaturated colors, chunky readable shapes for a high three-quarter top-down view, one solid object standing flat on the ground, no base, no pedestal, no text, no logos.
```

What the game does for you:

- Scales every model to fit its spot, so size in Tripo doesn't matter. The front should face you.
- Draws the hex ground, the supply routes, number tokens, dice and trade rates, so they line up perfectly and stay readable.
- Adds each crew's color to camps and strongholds, and turns on lights near crews.

Optional cleanup in Blender:

1. Download each model as GLB with the file name from its card (a doubled ".glb.glb" is fine).
2. Put them all in one folder, then run: python scripts/shrink-models.py <that folder>
3. That shrinks the textures for phones and copies the models into public/assets/models/.
4. Blender is only needed if a model comes out tilted or off-center: fix it there and export GLB again.

## Card images (Dreamina, Image 5.0 / Seedream 5.0)

| Setting | Value |
| --- | --- |
| Where | Dreamina, AI Image |
| Model | Image 5.0 (Seedream 5.0) |
| Aspect ratio | 2:3 (cards), 16:9 and 9:16 (title screen) |
| Resolution | 2K |
| Seed | Reuse the seed of your best card |

Keeping them one set:

1. Make the Fuel card first and regenerate until you love it. That image is the style master.
2. For every other card, upload the master as a reference image. The copy buttons add a line telling the model to match its style.
3. Same aspect ratio, resolution, negative prompt and seed every time.
4. The game puts the name and text over the bottom third, so keep that part dark and calm.

Negative prompt:

```
text, letters, words, numbers, logos, watermark, signature, border, frame, neon, cartoon, anime, photograph, blurry, extra fingers, distorted hands, close-up faces
```

Card layout: 2:3 art fills the whole card. The game adds a type badge top left and the name (plus the card text on radio cards) over a dark band across the bottom third.

### Resource cards

**Fuel**: save as `public/assets/cards/card-fuel.png`, aspect 2:3, style master (no reference image)

Make this one first: it becomes the style reference for every other card.

```
Three dented red jerry cans and a siphon hose standing on wet cracked asphalt, a puddle reflecting a distant fire. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame.
```

**Parts**: save as `public/assets/cards/card-parts.png`, aspect 2:3, upload the master as reference

```
A workbench piled with salvaged parts: gears, a car alternator, bolts, copper wire spools and a wrench, lit by a headlamp beam. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Water**: save as `public/assets/cards/card-water.png`, aspect 2:3, upload the master as reference

```
Stacked sealed water jugs and a rain-collection barrel with a dripping spigot, droplets catching warm lantern light. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Food**: save as `public/assets/cards/card-food.png`, aspect 2:3, upload the master as reference

```
A wooden crate of fresh vegetables and canned food beside a raised garden bed on a rooftop, soft lantern light. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Power**: save as `public/assets/cards/card-power.png`, aspect 2:3, upload the master as reference

```
A row of old car batteries wired to a small inverter, coiled cables, and one bare light bulb glowing warm. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

### Radio cards

**Guards**: save as `public/assets/cards/card-guards.png`, aspect 2:3, upload the master as reference

```
Two crew guards behind a sandbag barricade seen from behind, flashlight beams cutting through the dark street ahead. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Convoy**: save as `public/assets/cards/card-convoy.png`, aspect 2:3, upload the master as reference

```
A pickup truck and a box truck driving in a line down a dark empty avenue, headlights blazing through dust. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Supply Drop**: save as `public/assets/cards/card-drop.png`, aspect 2:3, upload the master as reference

```
A wooden supply crate drifting down under a parachute between dark apartment towers, lit by a red flare. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Black Market**: save as `public/assets/cards/card-market.png`, aspect 2:3, upload the master as reference

```
A shady market stall under a tarp in a narrow alley, crates of goods and batteries on the counter, one hanging lantern. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Restored Block**: save as `public/assets/cards/card-block.png`, aspect 2:3, upload the master as reference

```
One city block with its lights back on, warm glowing windows, while the rest of the skyline stays dark. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

### Bonus cards

**Longest Supply Line**: save as `public/assets/cards/card-bonus-longest.png`, aspect 2:3, upload the master as reference

```
A long winding road lined with lanterns and barricades stretching across a dark city to the horizon, seen from above. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Toughest Crew**: save as `public/assets/cards/card-bonus-army.png`, aspect 2:3, upload the master as reference

```
A crew of five survivors standing together on a rooftop, seen from behind, silhouetted against a warm fire glow. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

### Card backs

**Resource card back**: save as `public/assets/cards/card-back-resource.png`, aspect 2:3, upload the master as reference

No logo in the image: the game adds it.

```
Card back: dark cracked asphalt texture with a faded yellow road line through the middle, subtle and symmetrical, no objects. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Radio card back**: save as `public/assets/cards/card-back-radio.png`, aspect 2:3, upload the master as reference

No logo in the image: the game adds it.

```
Card back: close-up of an old walkie-talkie speaker grille and dials, dark worn metal, a faint amber light, symmetrical. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. One clear subject in the upper two thirds; the bottom third darker and simple for card text. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

### Title screen (optional)

**Key art, wide (16:9)**: save as `public/assets/cards/keyart-wide.png`, aspect 16:9, upload the master as reference

```
Title screen background: a wide view of a modern city skyline during a blackout at night, mostly dark, a few neighborhoods lit warmly by survivor crews, thin lines of headlights on empty highways, storm clouds above. Leave the center calm for the game title. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

**Key art, phone (9:16)**: save as `public/assets/cards/keyart-tall.png`, aspect 9:16, upload the master as reference

```
Title screen background, tall phone format: a dark modern city street during a blackout seen from street level, towers rising into storm clouds, a few warm lit windows and a lantern-lit crew camp far down the street. Leave the top half calm for the game title. Painterly semi-realistic digital illustration with visible brushwork and texture. A modern city anywhere in the world during a total blackout at night. Cool blue-gray shadows; the only light is warm: fire, lanterns, flashlights, a few lit windows. Muted, desaturated colors, gritty but hopeful. No recognizable landmarks. No text, letters, logos, border or frame. Match the painting style, lighting and colors of the reference image.
```

## Where the files go

- Models: `public/assets/models/` (GLB), names exactly as above.
- Cards: `public/assets/cards/` (PNG), names exactly as above. Card ids match the rules pack, so an expansion's new cards follow the same pattern: `card-<id>.png`.
- Until a file exists, the game keeps using its built-in drawings.
