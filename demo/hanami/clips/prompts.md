# HANAMI: prompts de los clips (Seedance 2.6, 720p, clips multiplano sin fotograma)

Cada clip se genera solo con referencias y texto. Las referencias se adjuntan en el orden indicado (la primera es @image1, la segunda @image2…). Los archivos están en `referencias/`. Los prompts los compila RIUI desde los datos del proyecto: para cambiarlos, se cambian los datos del plano o de la biblia.

---

## Clip 01: El paseo (@el-paseo), 12 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `dani_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_plate.jpg`
- @image5: `camara_object.png`
- @audio1: `el-paseo_audio1.mp3`
- @audio2: `el-paseo_audio2.mp3`
- @audio3: `el-paseo_audio3.mp3`
- @video1: `dani_voicesheet.mp4`
- @video2: `marta_voicesheet.mp4`
- @video3: `lucia_voicesheet.mp4`

**Prompt** (13918 caracteres):

```text
3 shots. Total 12 seconds — shot 1 runs 0.0–5.0s, shot 2 runs 5.0–9.0s, shot 3 runs 9.0–12.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere. Cuts fall between lines and never inside a word.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. 

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A small cream-yellow plastic instant camera with soft rounded corners and a chunky, toy-like body. A large round lens barrel with a thick ring sits left of centre with a small black lens in it, a small round viewfinder at the top left. It hangs on a black fabric neck strap. It ejects small square-cornered instant photos with a white border from a slot on top, which develop from grey to a full image in a few seconds. Size: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. No logo, no lettering anywhere on the camera or the photos. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 35mm, wide shot. LENS LOCK SHOT 2 = 40mm, medium shot, waist up. LENS LOCK SHOT 3 = 50mm, medium close-up, chest up. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, chest height, following 3 m behind the group on the stalls side of the promenade, at walking pace, looking toward the torii, the stalls passing soft on the right edge.
CAMERA SHOT 2: Handheld, from the stalls side of the promenade, 2 m from them, walking alongside them at their pace, looking across them toward the canal; their faces in three-quarter profile, the lanterns soft behind them.
CAMERA SHOT 3: Handheld, in front of the woman in the yellow raincoat at her eye level, 1.5 m away, drifting back as she stops.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. One row of plain cream paper lanterns hangs on a cable 3 m above the canal edge, one lantern every 4 m; each glows warm amber (about 2200K) and lights the blossoms from below and anyone on the promenade from frame-left in the master view. About 10% of the frame is warm amber lantern light. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–5.0s (SHOT 1, wide shot): The three friends walk toward the torii in a loose group at different depths. the man in the black denim jacket, in the middle, tells a story with big open-hand gestures; the woman in the indigo yukata, nearest the stalls, laughs and shoves his shoulder; the woman in the yellow raincoat, nearest the canal, walks a step ahead and turns half back to listen, grinning.
5.0s HARD CUT
5.0–9.0s (SHOT 2, medium shot, waist up): Mid-conversation, relaxed: the man in the black denim jacket finishes his story with a shrug, the woman in the indigo yukata doubles over laughing and covers her mouth with the back of her wrist, the woman in the yellow raincoat laughs with her head thrown back. Their steps fall out of sync, petals drifting past.
9.0s HARD CUT
9.0–12.0s (SHOT 3, medium close-up, chest up): the woman in the yellow raincoat stops, steps out in front of the others, turns to face them and lifts the instant camera from her chest with both hands, eyes bright.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

DIALOGUE:
@image2 says, at the start, mock-serious, telling a story to his friends: "Os lo juro, el pulpo se ha movido en el plato." Lip-sync exactly to @audio1, which is this line in this person's voice.
@image3 says, laughing through it, at about 5 s: "¡Qué asco, tío!" Lip-sync exactly to @audio2, which is this line in this person's voice.
@image1 says, bright, quick, in the last shot, to her two friends: "¡Esperad, esperad, que os hago una foto!" Lip-sync exactly to @audio3, which is this line in this person's voice.
@video1 is a video character reference of @image2: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image2. Its grey field, panel layout and framing are never reproduced.
@video2 is a video character reference of @image3: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image3. Its grey field, panel layout and framing are never reproduced.
@video3 is a video character reference of @image1: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image1. Its grey field, panel layout and framing are never reproduced.
These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.
Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.
No other voice, no voice off-frame.
Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.

AUDIO: fully diegetic — only the sounds of this place and of the action, and the dialogue above. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 02: El flash (@el-flash), 10 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `dani_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_reverse.png`
- @image5: `camara_object.png`
- @audio1: `el-flash_audio1.mp3`
- @audio2: `el-flash_audio2.mp3`
- @audio3: `el-flash_audio3.mp3`
- @video1: `lucia_voicesheet.mp4`
- @video2: `dani_voicesheet.mp4`
- @video3: `marta_voicesheet.mp4`

**Prompt** (13778 caracteres):

```text
3 shots. Total 10 seconds — shot 1 runs 0.0–4.0s, shot 2 runs 4.0–7.0s, shot 3 runs 7.0–10.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere. Cuts fall between lines and never inside a word.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. 

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A small cream-yellow plastic instant camera with soft rounded corners and a chunky, toy-like body. A large round lens barrel with a thick ring sits left of centre with a small black lens in it, a small round viewfinder at the top left. It hangs on a black fabric neck strap. It ejects small square-cornered instant photos with a white border from a slot on top, which develop from grey to a full image in a few seconds. Size: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. No logo, no lettering anywhere on the camera or the photos. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 40mm, medium shot, waist up. LENS LOCK SHOT 2 = 50mm, medium close-up, chest up. LENS LOCK SHOT 3 = 85mm, insert shot. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, over the right shoulder of the woman in the yellow raincoat: her yellow shoulder and the back of her black bob soft in the near foreground, the camera raised to her face; she and the camera look back along the promenade.
CAMERA SHOT 2: Handheld, from just beside the woman in the yellow raincoat at her shoulder height, close on the two posing.
CAMERA SHOT 3: Handheld, close on the front of the instant camera held at chest height.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. One row of plain cream paper lanterns hangs on a cable 3 m above the canal edge, one lantern every 4 m; each glows warm amber (about 2200K) and lights the blossoms from below and anyone on the promenade from frame-left in the master view. About 10% of the frame is warm amber lantern light. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–4.0s (SHOT 1, medium shot, waist up): 3 m away, the man in the black denim jacket and the woman in the indigo yukata pose close together, his arm around her shoulders, their heads leaning in; the man in the black denim jacket pulls a goofy face, the woman in the indigo yukata laughs and elbows him, then both hold still for the picture. Two cherry trunks stand behind them.
4.0s HARD CUT
4.0–7.0s (SHOT 2, medium close-up, chest up): A hard white flash pops from frame-left. the man in the black denim jacket and the woman in the indigo yukata flinch and screw their eyes shut; the woman in the indigo yukata presses her forearm over her eyes and laughs, the man in the black denim jacket stumbles half a step, blinking, laughing.
7.0s HARD CUT
7.0–10.0s (SHOT 3, insert shot): With a mechanical whirr the cream instant camera pushes a square white-bordered photo out of its front slot; the hand of the woman in the yellow raincoat pulls it free. The photo is still blank grey.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

DIALOGUE:
@image1 says, playful, during the first shot, behind the camera: "Juntitos… tres, dos…" Lip-sync exactly to @audio1, which is this line in this person's voice.
@image2 says, laughing, blinking, right after the flash: "¡Ay, joder, que me he quedado ciego!" Lip-sync exactly to @audio2, which is this line in this person's voice.
@image3 says, laughing, eyes still covered, just after him: "¡Avisa, tía!" Lip-sync exactly to @audio3, which is this line in this person's voice.
@video1 is a video character reference of @image1: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image1. Its grey field, panel layout and framing are never reproduced.
@video2 is a video character reference of @image2: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image2. Its grey field, panel layout and framing are never reproduced.
@video3 is a video character reference of @image3: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image3. Its grey field, panel layout and framing are never reproduced.
These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.
Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.
No other voice, no voice off-frame.
Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.

AUDIO: fully diegetic — only the sounds of this place and of the action, and the dialogue above. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 03: La foto (@la-foto), 13 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `dani_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_reverse.png`
- @image5: `camara_object.png`
- @image6: `ciervo_object.jpg`
- @audio1: `la-foto_audio1.mp3`
- @audio2: `la-foto_audio2.mp3`
- @audio3: `la-foto_audio3.mp3`
- @video1: `lucia_voicesheet.mp4`
- @video2: `dani_voicesheet.mp4`
- @video3: `marta_voicesheet.mp4`

**Prompt** (16426 caracteres):

```text
4 shots. Total 13 seconds — shot 1 runs 0.0–4.0s, shot 2 runs 4.0–7.0s, shot 3 runs 7.0–10.0s, shot 4 runs 10.0–13.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere. Cuts fall between lines and never inside a word.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. 

THE OBJECTS — CRITICAL: The machine deer: Only inside the instant photo, small, between two trunks behind the two posing friends; never in person in the frame. Exactly one machine deer until the others emerge while the friends run; from then on exactly seven identical machine deer. Exactly one steel fox, never visible until it leaps out of the cedar grove beside the torii. The machine deer face plate is one piece of white porcelain until it splits along its central seam, the moment its blades come out. The paper lanterns are either all lit or all dark. They go dark all at once, in a single instant, never one by one, and never light again. The instant camera ejects square instant photos from its front slot; it is the only camera in the film. Petals fall only from the trees, slowly, a few at a time; they never swirl unless a body passes through them. Audio is diegetic only: footsteps on stone, canal water, wind in the blossoms, servo clicks, camera shutter. No music in the clips.

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A small cream-yellow plastic instant camera with soft rounded corners and a chunky, toy-like body. A large round lens barrel with a thick ring sits left of centre with a small black lens in it, a small round viewfinder at the top left. It hangs on a black fabric neck strap. It ejects small square-cornered instant photos with a white border from a slot on top, which develop from grey to a full image in a few seconds. Size: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. No logo, no lettering anywhere on the camera or the photos. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. 100% match to the reference.
@image6 = A life-size sika deer built as a machine. Body of segmented black lacquered steel plates over exposed brass pistons at the joints, thin legs with polished steel hooves. The head is a smooth one-piece mask of white glazed porcelain in the shape of a deer's face, with two empty black almond eye holes and fine hairline cracks; a vertical seam runs down the centre of the face. Hidden behind the mask: a ring of twelve curved chrome blades, each a crescent 15 cm long with a mirror edge, mounted on a brass hub; when the face splits, the two porcelain halves swing open like doors and the blades unfold outward and spin. The antlers are branching brass rods with small real cherry blossoms caught in their tips. Size: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. Never eyes that glow: the eye holes are always empty and black. Moves in stepped, mechanical increments, never fluid like a real animal. The porcelain face is intact until it splits along its central seam; then the halves swing open and show exactly twelve curved chrome blades on a brass hub. In this shot: Only inside the instant photo, small, between two trunks behind the two posing friends; never in person in the frame. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 35mm, medium shot, waist up. LENS LOCK SHOT 2 = 85mm, insert shot. LENS LOCK SHOT 3 = 50mm, medium close-up, chest up. LENS LOCK SHOT 4 = 50mm, close-up. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, at chest height, 2 m in front of the three, swaying slightly as they gather.
CAMERA SHOT 2: Handheld, close over their shoulders on the photo held at chest height.
CAMERA SHOT 3: Handheld, on the three faces lit from below by the pale photo, close.
CAMERA SHOT 4: Handheld, close on the woman in the indigo yukata, then drifting past her shoulder.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. One row of plain cream paper lanterns hangs on a cable 3 m above the canal edge, one lantern every 4 m; each glows warm amber (about 2200K) and lights the blossoms from below and anyone on the promenade from frame-left in the master view. About 10% of the frame is warm amber lantern light. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–4.0s (SHOT 1, medium shot, waist up): the woman in the yellow raincoat flaps the square photo in the air to develop it; the man in the black denim jacket and the woman in the indigo yukata come up on either side and huddle shoulder to shoulder over it, still smiling, heads bowed toward the picture.
4.0s HARD CUT
4.0–7.0s (SHOT 2, insert shot): The square photo fills most of the frame and develops from grey: the man in the black denim jacket and the woman in the indigo yukata posing, flash-lit, and behind them, small, between two cherry trunks, the machine deer with its white porcelain face, looking straight at the lens.
7.0s HARD CUT
7.0–10.0s (SHOT 3, medium close-up, chest up): The smiles fade. the man in the black denim jacket leans closer to the photo, frowning; the woman in the yellow raincoat stops breathing, the photo still in her hand.
10.0s HARD CUT
10.0–13.0s (SHOT 4, close-up): the woman in the indigo yukata turns her head slowly and looks BACK over her own shoulder, toward the trees where they posed, her eyes searching. Past her shoulder: the gap between the two trunks is empty, a few petals falling.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

DIALOGUE:
@image1 says, half-laughing, while flapping the photo: "Espera, que sale… sale…" Lip-sync exactly to @audio1, which is this line in this person's voice.
@image2 says, quiet, puzzled, a real question, in the third shot: "¿Qué es eso?" Lip-sync exactly to @audio2, which is this line in this person's voice.
@image3 says, barely above a whisper, after looking back, unsure: "Ahí no hay nada." Lip-sync exactly to @audio3, which is this line in this person's voice.
@video1 is a video character reference of @image1: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image1. Its grey field, panel layout and framing are never reproduced.
@video2 is a video character reference of @image2: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image2. Its grey field, panel layout and framing are never reproduced.
@video3 is a video character reference of @image3: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image3. Its grey field, panel layout and framing are never reproduced.
These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.
Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.
No other voice, no voice off-frame.
Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.

AUDIO: fully diegetic — only the sounds of this place and of the action, and the dialogue above. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 04: Como en Nara (@como-en-nara), 14 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `dani_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_plate.jpg`
- @image5: `ciervo_object.jpg`
- @audio1: `como-en-nara_audio1.mp3`
- @audio2: `como-en-nara_audio2.mp3`
- @audio3: `como-en-nara_audio3.mp3`
- @video1: `marta_voicesheet.mp4`
- @video2: `dani_voicesheet.mp4`
- @video3: `lucia_voicesheet.mp4`

**Prompt** (14495 caracteres):

```text
4 shots. Total 14 seconds — shot 1 runs 0.0–4.0s, shot 2 runs 4.0–7.0s, shot 3 runs 7.0–11.0s, shot 4 runs 11.0–14.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere. Cuts fall between lines and never inside a word.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. 

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A life-size sika deer built as a machine. Body of segmented black lacquered steel plates over exposed brass pistons at the joints, thin legs with polished steel hooves. The head is a smooth one-piece mask of white glazed porcelain in the shape of a deer's face, with two empty black almond eye holes and fine hairline cracks; a vertical seam runs down the centre of the face. Hidden behind the mask: a ring of twelve curved chrome blades, each a crescent 15 cm long with a mirror edge, mounted on a brass hub; when the face splits, the two porcelain halves swing open like doors and the blades unfold outward and spin. The antlers are branching brass rods with small real cherry blossoms caught in their tips. Size: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. Never eyes that glow: the eye holes are always empty and black. Moves in stepped, mechanical increments, never fluid like a real animal. The porcelain face is intact until it splits along its central seam; then the halves swing open and show exactly twelve curved chrome blades on a brass hub. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 35mm, wide shot. LENS LOCK SHOT 2 = 50mm, medium close-up, chest up. LENS LOCK SHOT 3 = 40mm, medium shot, waist up. LENS LOCK SHOT 4 = 40mm, medium shot, waist up. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, chest height, behind the three friends, looking toward the torii.
CAMERA SHOT 2: Handheld, low, at the deer's eye height, facing the three friends from 3 m.
CAMERA SHOT 3: Handheld, side-on from the canal edge, the deer on the right, the friends on the left.
CAMERA SHOT 4: Handheld, behind the man in the black denim jacket's shoulder on the canal side, moving in with him.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. One row of plain cream paper lanterns hangs on a cable 3 m above the canal edge, one lantern every 4 m; each glows warm amber (about 2200K) and lights the blossoms from below and anyone on the promenade from frame-left in the master view. About 10% of the frame is warm amber lantern light. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–4.0s (SHOT 1, wide shot): The three turn back toward the torii and freeze: the machine deer stands in the middle of the promenade 8 m ahead, under the lanterns, as if it had always been there. It tilts its head with two stiff clicks and shuffles one hoof, a little clumsy, a petal stuck on its antler.
4.0s HARD CUT
4.0–7.0s (SHOT 2, medium close-up, chest up): Their fear melts. the woman in the indigo yukata presses her hands together under her chin and smiles; the man in the black denim jacket lets out a breath and laughs; the woman in the yellow raincoat relaxes her shoulders.
7.0s HARD CUT
7.0–11.0s (SHOT 3, medium shot, waist up): the machine deer lowers its head in a slow bow, in stepped increments, servos clicking. the man in the black denim jacket laughs and bows back, deep and theatrical, hands on his thighs.
11.0s HARD CUT
11.0–14.0s (SHOT 4, medium shot, waist up): the man in the black denim jacket straightens and steps forward, reaching one open hand toward the bowed porcelain head; the woman in the indigo yukata and the woman in the yellow raincoat stay a step behind, smiling.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

DIALOGUE:
@image3 says, delighted, soft, in the second shot: "¡Ay, qué mono!" Lip-sync exactly to @audio1, which is this line in this person's voice.
@image2 says, half-laughing, low, a statement, to his friends, just before he bows: "Es como en Nara. Hay que devolver el saludo." Lip-sync exactly to @audio2, which is this line in this person's voice.
@image1 says, gentle, half-smiling, as he reaches out: "Eh… no lo toques." Lip-sync exactly to @audio3, which is this line in this person's voice.
@video1 is a video character reference of @image3: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image3. Its grey field, panel layout and framing are never reproduced.
@video2 is a video character reference of @image2: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image2. Its grey field, panel layout and framing are never reproduced.
@video3 is a video character reference of @image1: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image1. Its grey field, panel layout and framing are never reproduced.
These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.
Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.
No other voice, no voice off-frame.
Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.

AUDIO: fully diegetic — only the sounds of this place and of the action, and the dialogue above. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 05: Las cuchillas (@las-cuchillas), 9 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `dani_sheet.jpg`
- @image2: `lucia_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_plate.jpg`
- @image5: `ciervo_object.jpg`
- @audio1: `las-cuchillas_audio1.mp3`
- @video1: `lucia_voicesheet.mp4`

**Prompt** (13395 caracteres):

```text
3 shots. Total 9 seconds — shot 1 runs 0.0–3.0s, shot 2 runs 3.0–6.0s, shot 3 runs 6.0–9.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere. Cuts fall between lines and never inside a word.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. 

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A life-size sika deer built as a machine. Body of segmented black lacquered steel plates over exposed brass pistons at the joints, thin legs with polished steel hooves. The head is a smooth one-piece mask of white glazed porcelain in the shape of a deer's face, with two empty black almond eye holes and fine hairline cracks; a vertical seam runs down the centre of the face. Hidden behind the mask: a ring of twelve curved chrome blades, each a crescent 15 cm long with a mirror edge, mounted on a brass hub; when the face splits, the two porcelain halves swing open like doors and the blades unfold outward and spin. The antlers are branching brass rods with small real cherry blossoms caught in their tips. Size: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. Never eyes that glow: the eye holes are always empty and black. Moves in stepped, mechanical increments, never fluid like a real animal. The porcelain face is intact until it splits along its central seam; then the halves swing open and show exactly twelve curved chrome blades on a brass hub. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 65mm, close-up. LENS LOCK SHOT 2 = 65mm, close-up. LENS LOCK SHOT 3 = 35mm, medium shot, waist up. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, close on the bowed porcelain face from the side, the open hand of the man in the black denim jacket entering the edge of frame 30 cm away.
CAMERA SHOT 2: Handheld, close and frontal on the deer's face, a small jolt as it opens.
CAMERA SHOT 3: Handheld, behind the deer's shoulder looking at the friends, shaking as it steps back.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. At the first instant every paper lantern over the canal glows warm amber (about 2200K), one every 4 m on the cable 3 m above the canal edge. At the moment the action names, every lantern goes dark in the same instant, all at once, with one dull electrical clunk, never one by one; from then on only the steel-blue moonlight from behind the torii and the faint far city glow remain, rimming hair, antlers and blossoms. The light changes only as described, nothing else about it.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–3.0s (SHOT 1, close-up): The porcelain head snaps up level in one hard click, stopping just short of the hand.
3.0s HARD CUT
3.0–6.0s (SHOT 2, close-up): The face splits along its central seam; the two porcelain halves swing open like doors and twelve curved chrome blades unfold outward on their brass hub and start to spin with a rising metallic whine. In that same instant every lantern goes dark at once with one dull electrical clunk; only moonlight remains, glinting on the blades.
6.0s HARD CUT
6.0–9.0s (SHOT 3, medium shot, waist up): In moonlight, the man in the black denim jacket yanks his hand back and stumbles backward into the woman in the indigo yukata; the woman in the yellow raincoat grabs the woman in the indigo yukata's sleeve and pulls, already turning to run.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

DIALOGUE:
@image2 says, a sharp, breathless shout, in the last shot: "¡Corred!" Lip-sync exactly to @audio1, which is this line in this person's voice.
@image1 and @image3 keep their mouths closed and say nothing.
@video1 is a video character reference of @image2: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image2. Its grey field, panel layout and framing are never reproduced.
These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.
Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.
No other voice, no voice off-frame.
Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.

AUDIO: fully diegetic — only the sounds of this place and of the action, and the dialogue above. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 06: Corred (@corred), 12 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `dani_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_reverse_lanterns-off.png`
- @image5: `ciervo_object.jpg`

**Prompt** (13627 caracteres):

```text
3 shots. Total 12 seconds — shot 1 runs 0.0–4.0s, shot 2 runs 4.0–8.0s, shot 3 runs 8.0–12.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. Nobody speaks: every mouth stays closed, never forming a word.

THE OBJECTS — CRITICAL: The machine deer: One machine deer at first, chasing in stiff stepped strides; from the second shot six more identical machine deer emerge: seven in total. Exactly one machine deer until the others emerge while the friends run; from then on exactly seven identical machine deer. Exactly one steel fox, never visible until it leaps out of the cedar grove beside the torii. The machine deer face plate is one piece of white porcelain until it splits along its central seam, the moment its blades come out. The paper lanterns are either all lit or all dark. They go dark all at once, in a single instant, never one by one, and never light again. The instant camera ejects square instant photos from its front slot; it is the only camera in the film. Petals fall only from the trees, slowly, a few at a time; they never swirl unless a body passes through them. Audio is diegetic only: footsteps on stone, canal water, wind in the blossoms, servo clicks, camera shutter. No music in the clips.

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A life-size sika deer built as a machine. Body of segmented black lacquered steel plates over exposed brass pistons at the joints, thin legs with polished steel hooves. The head is a smooth one-piece mask of white glazed porcelain in the shape of a deer's face, with two empty black almond eye holes and fine hairline cracks; a vertical seam runs down the centre of the face. Hidden behind the mask: a ring of twelve curved chrome blades, each a crescent 15 cm long with a mirror edge, mounted on a brass hub; when the face splits, the two porcelain halves swing open like doors and the blades unfold outward and spin. The antlers are branching brass rods with small real cherry blossoms caught in their tips. Size: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. Never eyes that glow: the eye holes are always empty and black. Moves in stepped, mechanical increments, never fluid like a real animal. The porcelain face is intact until it splits along its central seam; then the halves swing open and show exactly twelve curved chrome blades on a brass hub. In this shot: One machine deer at first, chasing in stiff stepped strides; from the second shot six more identical machine deer emerge: seven in total. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: 1.5 m tall at the top of the antlers, the shoulder at the height of a person's waist (about 95 cm); 1.4 m long. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 28mm, medium shot, waist up. LENS LOCK SHOT 2 = 35mm, wide shot. LENS LOCK SHOT 3 = 40mm, medium close-up, chest up. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, running backward 3 m in front of the three as they sprint toward the lens, low and shaking with each stride.
CAMERA SHOT 2: Handheld, at head height, looking back along the promenade from just behind the running friends.
CAMERA SHOT 3: Handheld, running beside them, close, chaotic.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. Every paper lantern over the canal is dark. The moonlight from behind rims hair, antlers and blossoms; faces sit in cool shadow, lifted just enough by the faint warm city glow and the far sodium street lamps beyond the torii to stay readable. The dark lanterns still show as pale paper shapes. No warm light near the friends except the two lantern eyes of the steel fox when it is in frame. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–4.0s (SHOT 1, medium shot, waist up): The three sprint toward camera in a ragged group, breathing hard; behind them the open-faced deer clatters after them in stiff, jerky strides, blades spinning.
4.0s HARD CUT
4.0–8.0s (SHOT 2, wide shot): White porcelain faces rise everywhere: one deer lifts its head from behind a stall shutter on the left, another steps out between two cherry trunks, another climbs up over the canal edge on the right, others further back: seven in all, at different depths, each joining the chase in stepped strides.
8.0s HARD CUT
8.0–12.0s (SHOT 3, medium close-up, chest up): the woman in the indigo yukata loses one wooden sandal on the stone and stumbles; the man in the black denim jacket grabs her wrist and hauls her on; the woman in the yellow raincoat glances back over her shoulder, wide-eyed, and keeps running.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

AUDIO: fully diegetic — only the sounds of this place and of the action. No words are spoken by anyone. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 07: El zorro (@el-zorro), 11 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `dani_sheet.jpg`
- @image3: `marta_sheet.png`
- @image4: `paseo-del-canal_plate_lanterns-off.png`
- @image5: `kitsune_object.jpg`

**Prompt** (12170 caracteres):

```text
3 shots. Total 11 seconds — shot 1 runs 0.0–4.0s, shot 2 runs 4.0–7.0s, shot 3 runs 7.0–11.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image4, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 3 people are in the frame for the whole take. Nobody speaks: every mouth stays closed, never forming a word.

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image3 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image5 = A colossal mechanical fox of brushed dark steel and vermilion-lacquered plates. Long narrow muzzle, tall pointed ears, a lean body in a low crouch. Nine long segmented tails, each built from overlapping steel vertebrae, unfold behind it like a fan. Its two eyes are round paper lanterns set into the skull; they stay unlit and dark until the moment they light up deep red from inside. Size: Its body is 7 m long; its head alone is taller than a person (2 m); each tail is 6 m long. Exactly nine tails, no more, no fewer. Its eyes are the only red light source after the lanterns go out. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: Its body is 7 m long; its head alone is taller than a person (2 m); each tail is 6 m long. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 28mm, wide shot. LENS LOCK SHOT 2 = 35mm, detail shot. LENS LOCK SHOT 3 = 24mm, wide shot. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, running behind the three, looking toward the torii 25 m ahead.
CAMERA SHOT 2: Handheld, very low, almost on the stone, in front of the torii.
CAMERA SHOT 3: Handheld, low behind the three friends, tilting up.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. Every paper lantern over the canal is dark. The moonlight from behind rims hair, antlers and blossoms; faces sit in cool shadow, lifted just enough by the faint warm city glow and the far sodium street lamps beyond the torii to stay readable. The dark lanterns still show as pale paper shapes. No warm light near the friends except the two lantern eyes of the steel fox when it is in frame. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–4.0s (SHOT 1, wide shot): the woman in the yellow raincoat, the man in the black denim jacket and the woman in the indigo yukata run toward the torii, the woman in the yellow raincoat nearest the canal a stride ahead. On the torii's right the dark cedar grove shakes; branches burst and the steel fox leaps out of the trees in one long arc across the moonlight, its nine tails trailing behind it.
4.0s HARD CUT
4.0–7.0s (SHOT 2, detail shot): Two huge steel forepaws slam down on the stone; a crack runs through it and fallen petals blow flat. The white trainers of the woman in the yellow raincoat, the black boots of the man in the black denim jacket and one bare white tabi sock of the woman in the indigo yukata skid to a stop at the edge of frame.
7.0s HARD CUT
7.0–11.0s (SHOT 3, wide shot): the steel fox rises to its full height between the friends and the torii, the nine tails fanning open behind it like a wall; its two lantern eyes light deep red. the woman in the indigo yukata grabs the man in the black denim jacket's arm, the man in the black denim jacket steps back half in front of her, the woman in the yellow raincoat stands frozen, chest heaving, one hand closing on the camera at her chest.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

AUDIO: fully diegetic — only the sounds of this place and of the action. No words are spoken by anyone. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Clip 08: Dispara (@dispara), 7 s

**Inicio:** sin fotograma

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `marta_sheet.png`
- @image3: `paseo-del-canal_plate_lanterns-off.png`
- @image4: `camara_object.png`
- @image5: `kitsune_object.jpg`
- @audio1: `dispara_audio1.mp3`
- @video1: `lucia_voicesheet.mp4`

**Prompt** (12362 caracteres):

```text
2 shots. Total 7 seconds — shot 1 runs 0.0–3.0s, shot 2 runs 3.0–7.0s. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere. Cuts fall between lines and never inside a word.

Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

LOOK: Cinematic night horror, Japanese urban folklore, shot handheld throughout: one camera operator on foot, with small natural sway and breathing, reframing with the action and running with the characters when they run; never locked off, never a gimbal glide. Captured with a large-format anamorphic cinema look: oval bokeh from distant lanterns, soft frame-edge falloff, gentle horizontal flare only from visible lantern bulbs. Color-negative motion-picture film rendition with fine grain heaviest in the lifted shadows. Deep but lifted blacks, highlights rolling off softly; high micro contrast with razor texture in wet stone, cherry bark, lacquered metal, cracked porcelain and cotton fabric. A real photographic frame from a real camera on a real location — no CGI look, no plastic surfaces, no glossy AI sheen, no HDR overprocessing.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE PLACE — CRITICAL: there is no start frame, so the place is built from @image3, which governs geography, materials and light direction only; its camera position and framing are never reproduced. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.

NOBODY ELSE IS IN THE FRAME — CRITICAL: only these 2 people are in the frame for the whole take. The man in the black denim jacket is not in this shot. 

THE GEOGRAPHY — CRITICAL: One straight stone promenade, 6 m wide and 120 m long, measured from the three friends' starting point (0 m) toward the vermilion torii at the far end (120 m). In the master view, looking down the promenade toward the torii: the canal runs along the LEFT, its water 1 m below a low granite edge; the lantern cable hangs over that left edge; the shuttered wooden food stalls stand in a row along the RIGHT. Cherry trees line both edges, one every 6 m, their canopies meeting overhead. The torii is 6 m tall, with a top crossbeam 7 m wide. Just right of the torii, behind the last stall, a dense grove of tall dark cedars rises 15 m, black against the moonlit sky; nothing in it can be seen until it moves. In the reverse view everything mirrors: canal and lanterns on the RIGHT, stalls on the LEFT, the moonlit torii behind camera.

ASSETS:
@image1 = A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image2 = A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. This reference governs: 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head. 100% match to the reference.
@image4 = A small cream-yellow plastic instant camera with soft rounded corners and a chunky, toy-like body. A large round lens barrel with a thick ring sits left of centre with a small black lens in it, a small round viewfinder at the top left. It hangs on a black fabric neck strap. It ejects small square-cornered instant photos with a white border from a slot on top, which develop from grey to a full image in a few seconds. Size: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. No logo, no lettering anywhere on the camera or the photos. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: About 12 cm wide, smaller than a hand span; each photo 5 × 8 cm, the size of a credit card. 100% match to the reference.
@image5 = A colossal mechanical fox of brushed dark steel and vermilion-lacquered plates. Long narrow muzzle, tall pointed ears, a lean body in a low crouch. Nine long segmented tails, each built from overlapping steel vertebrae, unfold behind it like a fan. Its two eyes are round paper lanterns set into the skull; they stay unlit and dark until the moment they light up deep red from inside. Size: Its body is 7 m long; its head alone is taller than a person (2 m); each tail is 6 m long. Exactly nine tails, no more, no fewer. Its eyes are the only red light source after the lanterns go out. This reference governs: 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size; the size is: Its body is 7 m long; its head alone is taller than a person (2 m); each tail is 6 m long. 100% match to the reference.

SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame.

FIRST FRAME: already in motion. No empty establishing hold.

LENS LOCK SHOT 1 = 50mm, medium close-up, chest up. LENS LOCK SHOT 2 = 40mm, close-up. No focal drift mid-shot.

CAMERA SHOT 1: Handheld, close on the woman in the yellow raincoat, lit only by the red glow from above frame, the woman in the indigo yukata's shoulder soft at the edge.
CAMERA SHOT 2: Handheld, over the shoulder of the woman in the yellow raincoat toward the fox, the two red lantern eyes filling the background.

LIGHT: Night, 23:40, clear sky, no rain. Moonlight from high behind the torii, a desaturated steel blue, never electric blue. Far beyond the torii, a few distant sodium street lamps glow dim orange and the low sky carries a faint warm city glow. The stone is damp and holds soft reflections. Low-key exposure like real night film photography: deep shadows, faces still readable. Colour: blue-black night, pale pink-white blossom, small warm practicals. Every paper lantern over the canal is dark. The moonlight from behind rims hair, antlers and blossoms; faces sit in cool shadow, lifted just enough by the faint warm city glow and the far sodium street lamps beyond the torii to stay readable. The dark lanterns still show as pale paper shapes. No warm light near the friends except the two lantern eyes of the steel fox when it is in frame. Light direction and temperature never change during the take.

ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.

ACTION TIMING:
0.0–3.0s (SHOT 1, medium close-up, chest up): the woman in the yellow raincoat, breathing hard, whispers to the woman in the indigo yukata beside her without taking her eyes off the fox, and lifts the instant camera to her eye.
3.0s HARD CUT
3.0–7.0s (SHOT 2, close-up): She presses the shutter: the flash floods the whole frame to pure white and holds white.

PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides. No object moves before a hand or a body has touched it.

ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens. Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.

DIALOGUE:
@image1 says, a hard whisper, steady, a statement, to her friend beside her, never to the camera: "No mires. Dispara." Lip-sync exactly to @audio1, which is this line in this person's voice.
@image2 keeps the mouth closed and says nothing.
@video1 is a video character reference of @image1: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from @image1. Its grey field, panel layout and framing are never reproduced.
These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.
Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.
No other voice, no voice off-frame.
Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.

AUDIO: fully diegetic — only the sounds of this place and of the action, and the dialogue above. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light across all cuts. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. Inline: never: No characters, kanji or letters on the lanterns, the stalls or the torii; never: No blood and no gore; never: No cute or cartoon robots; never: No fog, smoke or drifting particles other than falling petals; never: No other people on the promenade; never: No lit stall interiors; never: No tripods, light stands, film crew or camera equipment anywhere in frame. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

Total: 88 s. Todos llevan el aviso de la ley 6: sin fotograma, el lugar, la escala y las posiciones pueden cambiar de un plano a otro.
