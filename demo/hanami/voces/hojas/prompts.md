# HANAMI: hojas de voz animadas (voicesheet etapa 7, Seedance 2.6)

Una por personaje: 16:9, 720p, la duración indicada, sin imagen de inicio ni de final. Adjuntos en este orden. El audio sale solo de @video1 (el clip de voz sobre negro). Los compila RIUI: GET /api/library/<id>/voice. Cuando estén, se adjuntan con POST {"sheetMediaId"} y pasan a ser el @video de ese personaje en los clips.

---

## Lucia, 11 s

**Referencias:**
- @image1: `lucia_sheet.jpg`
- @image2: `lucia_face.jpg`
- @video1: `lucia_voice.mp4`

**Prompt** (10701 caracteres):

```text
Two side-by-side panels, total 11 seconds. The LEFT panel is a montage of 5 shots with hard cuts inside the left panel only — shot 1 runs 3 seconds, shots 2 through 5 run 2 seconds each. The RIGHT panel is 1 continuous shot for the full 11 seconds, never cutting. No transitions, no dissolves. All footage real-time, no slow motion, no speed ramping anywhere.

Style: 8K photorealism, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Operating style: clean studio character-reference capture, in-camera feel, tactile textures, photochemical look.

Texture: matte non-reflective surfaces, the outfit's real materials, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE SPEECH IS THE PRIMARY SUBJECT — CRITICAL: in the RIGHT panel the woman speaks out loud to the attached voice recording in @video1, in Castilian Spanish, with natural native pronunciation, every syllable formed on her lips in time with it, for its full length. She is the speaker of this recording, never mouthing along. The words, in order: "¡Quietos, que sale borrosa! El pingüino Wenceslao hizo kilómetros bajo exhaustiva lluvia y frío. Espera. ¿Lo ves? Detrás de ti. No te muevas. Mírame a mí." Every closed consonant lands as a complete visible lip seal held a beat before releasing — both lips press fully together on "borrosa", "pingüino", "kilómetros", "bajo", "exhaustiva", "lluvia", "espera", "ves", "muevas", "mírame", "mí". Open vowels are held open, the jaw working with the phrasing, never lazily half-open or mumbling. Her mouth is the focus of the right panel.

THE HEAD TURN AND THE MOUTH — CRITICAL: in the right panel she turns her head naturally while speaking, so the camera reads her facial expressions and bone structure from several angles: brisk, clean turns that land and hold, a fast snap toward camera-left on the sharp line and a hard still hold at the end. Every turn stays about fifteen to twenty degrees either side of front. Her mouth stays unobstructed and clearly readable in every frame and at every angle. Nothing ever covers it — no hand, no hair, no collar, strap or accessory.

THE TWO PANELS — CRITICAL: the frame is two equal side-by-side vertical panels on one continuous flat neutral 18% gray field, separated by a thin straight seam of the same gray. Every cut happens inside the LEFT panel only; the RIGHT panel runs unbroken through every left-panel cut, its performance never jumping, resetting, or pausing. Only the right panel speaks — in the left panel her face is fully visible and sharp, her mouth closed, never forming words, never mouthing along with the recording. The two panels never mirror each other or move in sync. The layout never shifts, resizes, or merges.

ASSETS:
@image1 = identity and wardrobe reference only — its layout, panel arrangement, and framing are never reproduced. A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Exactly one instant camera, always on its strap at her chest or in her hands. Raincoat hood always down. No jewellery. THIS SCENE: standing alone on the gray field. Her face identical in both panels. 100% match to the reference.
@image2 = face and bone structure only; its hair, wardrobe, and framing are not used.

GEOMETRY MAP: LEFT panel — each montage shot centred on her body against the bare gray field. RIGHT panel — tight close-up from just above the crown of her head to just below the top of the neckline, her body angled slightly toward camera-left while the head turns on the neck. She is sharp in every shot, the gray field behind softly falling off. Nobody else is in either panel.

FIRST FRAME: already in motion in both panels — the left panel already mid-turn, the right panel already drawing a quick decisive breath before the first word. No empty establishing hold, no static frame.

LENS LOCK LEFT, shots 1–3 = 84° (24mm) full body head to shoe soles with clear gray margin above and below, kept at distance so proportions stay true, no edge distortion. LENS LOCK LEFT, shots 4–5 = 12° (180mm) tight detail inserts. LENS LOCK RIGHT = 18° (120mm) — a LONG lens, strong compression, the gray thrown soft, only her face sharp. NOT wide-angle, no deep focus. No focal drift within any shot.

CAMERA: locked-off for every shot in both panels, real tripod weight, no movement. The stillness of the frame is the subject.

LIGHT: relight from scratch overriding reference lighting. One broad, very soft diffused key from the front and slightly above, warm-neutral, wrapping evenly, faithful skin, a gentle soft triangle of light on the shadow cheek in the right panel that travels naturally across the face as the head turns, showing the brow, cheekbone, and jaw from each angle. The background is completely shadowless — no cast shadow from her body on the field or floor at any point, the gray evenly lit edge to edge. Soft highlights travel along any shiny material or hardware. Blacks lifted, highlights rolled off softly.

ATMOSPHERE: the air carries real density at every depth — a continuous soft scattering gradient from the lens to the gray field, blacks lifted on the darkest garments, the field falling off gently behind her. Low macro contrast; high micro contrast — the outfit's textures, individual hair strands, skin pores, and hardware. She moves through the air without disturbing it. No plumes, no wisps, no beams, no rays. Nothing in the air is emitted by anything.

ACTION:
LEFT panel, shot 1, full body: a turn on the spot, quick, decisive, to her OWN left, from front through three-quarter toward profile.
LEFT panel, shot 2, full body: her back to the lens, weight shifting from one hip to the other — the hair from behind, the back of every garment, the heels of the footwear.
LEFT panel, shot 3, full body: her right side in profile, completing the turn back to front and settling, a glance toward camera-right.
LEFT panel, shot 4, insert: the top of the outfit and its construction, collar to hem.
LEFT panel, shot 5, insert: the hands and anything carried or worn at the chest or wrists.
RIGHT panel, throughout: she speaks with the recording while the head turns as described, her eyes moving past the lens toward camera-left and back, never into the lens. The shoulders stay square, small and controlled. Most of the movement lives in the neck, the jaw, and the face.
Micro-motion: breathing in a quick rhythm, hair shifting and settling on every head movement, fabric creasing and settling. Nothing in the environment moves.

PHYSICS: real gravity and bodyweight — the footwear planting and pivoting with weight transfer through the hips, garments and anything carried swinging and settling, hair moving with real weight. She stands firmly grounded on the shadowless floor. Nothing floats, nothing slides.

ACTING: RIGHT panel — the presence is quick, decisive, with active brows and eyes matched to each line in order: first, on "¡Quietos, que sale borrosa! El pingüino Wenceslao hizo kilómetros bajo exhaustiva lluvia y frío" (cheerful), the brows lift, the eyes open wide and bright, the mouth corners up; then, on "Espera" (serious), the smile drops in one beat, the brows level, the gaze fixes; then, on "¿Lo ves? Detrás de ti" (whispers), the voice drops, the head draws in a touch, the lips barely parting, the eyes going wide and careful; last, on "No te muevas. Mírame a mí" (firm), the jaw sets, the brows draw down, the chin lowers, the gaze steady and hard. Every expression lives in real facial muscle, never a frozen mask, never dead eyes. LEFT panel — the carriage is quick, decisive, with a neutral face with natural blinking and small idle shifts of the eyes, never mannequin-stiff.

AUDIO: the attached clip @video1 is the sole and complete audio source for this sequence. Generate no additional audio of any kind — no room tone, no foley, no ambience, no breath, no added dialogue. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: two panels held for the full take — the left panel a 5-shot outfit montage from three full-body angles into 2 detail inserts, the right panel one unbroken close-up speaking with the recording while the head turns through about fifteen to twenty degrees either side of front. Cuts stay inside the left panel. One woman, identical to @image1 throughout. Face: A Spanish woman, 165 cm, slim, olive skin with faint freckles across the nose, dark brown eyes, thick straight black hair cut in a blunt chin-length bob with a short fringe. Outfit: A mustard-yellow hooded rubberised raincoat, knee-length, open at the front, hood down; underneath a plain charcoal crew-neck sweater, black straight jeans, white canvas trainers. A cream instant camera hangs at her chest from a black strap around her neck. Only the right panel speaks; the left panel mouth stays closed. Speech applies per THE SPEECH. The background stays completely shadowless and the light stays soft and identical across both panels. The air holds uniform density. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Dani, 14 s

**Referencias:**
- @image1: `dani_sheet.jpg`
- @image2: `dani_face.jpg`
- @video1: `dani_voice.mp4`

**Prompt** (10731 caracteres):

```text
Two side-by-side panels, total 14 seconds. The LEFT panel is a montage of 7 shots with hard cuts inside the left panel only — shot 1 runs 2 seconds, shots 2 through 7 run 2 seconds each. The RIGHT panel is 1 continuous shot for the full 14 seconds, never cutting. No transitions, no dissolves. All footage real-time, no slow motion, no speed ramping anywhere.

Style: 8K photorealism, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Operating style: clean studio character-reference capture, in-camera feel, tactile textures, photochemical look.

Texture: matte non-reflective surfaces, the outfit's real materials, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE SPEECH IS THE PRIMARY SUBJECT — CRITICAL: in the RIGHT panel the man speaks out loud to the attached voice recording in @video1, in Castilian Spanish, with natural native pronunciation, every syllable formed on his lips in time with it, for its full length. He is the speaker of this recording, never mouthing along. The words, in order: "Vale, vale, escuchad: el viejo juez fue a Cádiz con whisky y kiwis. ¿Habéis oído eso? No pasa nada… seguro que es un chiste del festival. Venga, una foto más y nos vamos." Every closed consonant lands as a complete visible lip seal held a beat before releasing — both lips press fully together on "vale", "viejo", "habéis", "pasa", "festival", "venga", "más", "vamos". Open vowels are held open, the jaw working with the phrasing, never lazily half-open or mumbling. His mouth is the focus of the right panel.

THE HEAD TURN AND THE MOUTH — CRITICAL: in the right panel he turns his head naturally while speaking, so the camera reads his facial expressions and bone structure from several angles: easy, generous turns, leaning in a little on the warm lines, eyes moving past the lens and back. Every turn stays about fifteen to twenty degrees either side of front. His mouth stays unobstructed and clearly readable in every frame and at every angle. Nothing ever covers it — no hand, no hair, no collar, strap or accessory.

THE TWO PANELS — CRITICAL: the frame is two equal side-by-side vertical panels on one continuous flat neutral 18% gray field, separated by a thin straight seam of the same gray. Every cut happens inside the LEFT panel only; the RIGHT panel runs unbroken through every left-panel cut, its performance never jumping, resetting, or pausing. Only the right panel speaks — in the left panel his face is fully visible and sharp, his mouth closed, never forming words, never mouthing along with the recording. The two panels never mirror each other or move in sync. The layout never shifts, resizes, or merges.

ASSETS:
@image1 = identity and wardrobe reference only — its layout, panel arrangement, and framing are never reproduced. A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. The red towel is always around his neck. Jacket always worn open. One plain steel watch on the left wrist. THIS SCENE: standing alone on the gray field. His face identical in both panels. 100% match to the reference.
@image2 = face and bone structure only; its hair, wardrobe, and framing are not used.

GEOMETRY MAP: LEFT panel — each montage shot centred on his body against the bare gray field. RIGHT panel — tight close-up from just above the crown of his head to just below the top of the neckline, his body angled slightly toward camera-left while the head turns on the neck. He is sharp in every shot, the gray field behind softly falling off. Nobody else is in either panel.

FIRST FRAME: already in motion in both panels — the left panel already mid-turn, the right panel already drawing an easy open breath before the first word. No empty establishing hold, no static frame.

LENS LOCK LEFT, shots 1–3 = 84° (24mm) full body head to shoe soles with clear gray margin above and below, kept at distance so proportions stay true, no edge distortion. LENS LOCK LEFT, shots 4–7 = 12° (180mm) tight detail inserts. LENS LOCK RIGHT = 18° (120mm) — a LONG lens, strong compression, the gray thrown soft, only his face sharp. NOT wide-angle, no deep focus. No focal drift within any shot.

CAMERA: locked-off for every shot in both panels, real tripod weight, no movement. The stillness of the frame is the subject.

LIGHT: relight from scratch overriding reference lighting. One broad, very soft diffused key from the front and slightly above, warm-neutral, wrapping evenly, faithful skin, a gentle soft triangle of light on the shadow cheek in the right panel that travels naturally across the face as the head turns, showing the brow, cheekbone, and jaw from each angle. The background is completely shadowless — no cast shadow from his body on the field or floor at any point, the gray evenly lit edge to edge. Soft highlights travel along any shiny material or hardware. Blacks lifted, highlights rolled off softly.

ATMOSPHERE: the air carries real density at every depth — a continuous soft scattering gradient from the lens to the gray field, blacks lifted on the darkest garments, the field falling off gently behind him. Low macro contrast; high micro contrast — the outfit's textures, individual hair strands, skin pores, and hardware. He moves through the air without disturbing it. No plumes, no wisps, no beams, no rays. Nothing in the air is emitted by anything.

ACTION:
LEFT panel, shot 1, full body: a turn on the spot, warm, open, to his OWN left, from front through three-quarter toward profile.
LEFT panel, shot 2, full body: his back to the lens, weight shifting from one hip to the other — the hair from behind, the back of every garment, the heels of the footwear.
LEFT panel, shot 3, full body: his right side in profile, completing the turn back to front and settling, a glance toward camera-right.
LEFT panel, shot 4, insert: the top of the outfit and its construction, collar to hem.
LEFT panel, shot 5, insert: the hands and anything carried or worn at the chest or wrists.
LEFT panel, shot 6, insert: the hips, the waistband and the trouser or skirt line.
LEFT panel, shot 7, insert: the footwear, one heel lifting as the weight shifts.
RIGHT panel, throughout: he speaks with the recording while the head turns as described, his eyes moving past the lens toward camera-left and back, never into the lens. The shoulders move a little with each turn. Most of the movement lives in the neck, the jaw, and the face.
Micro-motion: breathing in a warm rhythm, hair shifting and settling on every head movement, fabric creasing and settling. Nothing in the environment moves.

PHYSICS: real gravity and bodyweight — the footwear planting and pivoting with weight transfer through the hips, garments and anything carried swinging and settling, hair moving with real weight. He stands firmly grounded on the shadowless floor. Nothing floats, nothing slides.

ACTING: RIGHT panel — the presence is warm, open, with active brows and eyes matched to each line in order: first, on "Vale, vale, escuchad: el viejo juez fue a Cádiz con whisky y kiwis" (laughs softly), the cheeks lift and the eyes crease, a real laugh breaking through the words, the shoulders giving a small bounce; then, on "¿Habéis oído eso" (nervous), a thin uncertain smile, the eyes flicking aside and back, a quick swallow; then, on "No pasa nada… seguro que es un chiste del festival" (whispers), the voice drops, the head draws in a touch, the lips barely parting, the eyes going wide and careful; last, on "Venga, una foto más y nos vamos" (sighs), the shoulders drop on an audible exhale, the eyelids heavy for a beat, a small rueful smile. Every expression lives in real facial muscle, never a frozen mask, never dead eyes. LEFT panel — the carriage is warm, open, with a neutral face with natural blinking and small idle shifts of the eyes, never mannequin-stiff.

AUDIO: the attached clip @video1 is the sole and complete audio source for this sequence. Generate no additional audio of any kind — no room tone, no foley, no ambience, no breath, no added dialogue. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: two panels held for the full take — the left panel a 7-shot outfit montage from three full-body angles into 4 detail inserts, the right panel one unbroken close-up speaking with the recording while the head turns through about fifteen to twenty degrees either side of front. Cuts stay inside the left panel. One man, identical to @image1 throughout. Face: A Spanish man, 182 cm, lean with broad shoulders, light tan skin, short dark beard trimmed close, brown eyes, wavy dark brown hair pushed back, slightly long at the nape. Outfit: A faded black denim trucker jacket over a plain white T-shirt, dark olive cargo trousers, black leather boots. A red cotton festival towel hangs around his neck, both ends loose over his chest. Only the right panel speaks; the left panel mouth stays closed. Speech applies per THE SPEECH. The background stays completely shadowless and the light stays soft and identical across both panels. The air holds uniform density. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

---

## Marta, 11 s

**Referencias:**
- @image1: `marta_sheet.png`
- @image2: `marta_face.png`
- @video1: `marta_voice.mp4`

**Prompt** (10348 caracteres):

```text
Two side-by-side panels, total 11 seconds. The LEFT panel is a montage of 5 shots with hard cuts inside the left panel only — shot 1 runs 3 seconds, shots 2 through 5 run 2 seconds each. The RIGHT panel is 1 continuous shot for the full 11 seconds, never cutting. No transitions, no dissolves. All footage real-time, no slow motion, no speed ramping anywhere.

Style: 8K photorealism, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.

Operating style: clean studio character-reference capture, in-camera feel, tactile textures, photochemical look.

Texture: matte non-reflective surfaces, the outfit's real materials, no digital gloss, no plastic sheen.

Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.

Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.

NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.

THE SPEECH IS THE PRIMARY SUBJECT — CRITICAL: in the RIGHT panel the woman speaks out loud to the attached voice recording in @video1, in Castilian Spanish, with natural native pronunciation, every syllable formed on her lips in time with it, for its full length. She is the speaker of this recording, never mouthing along. The words, in order: "¡Ay, para, que me meo! Mira, mira cómo mueve la cabeza, qué mono. Ahí no hay nada… ¿verdad? Lucía, vámonos ya." Every closed consonant lands as a complete visible lip seal held a beat before releasing — both lips press fully together on "para", "me", "meo", "mira", "cómo", "mueve", "cabeza", "mono", "verdad", "vámonos". Open vowels are held open, the jaw working with the phrasing, never lazily half-open or mumbling. Her mouth is the focus of the right panel.

THE HEAD TURN AND THE MOUTH — CRITICAL: in the right panel she turns her head naturally while speaking, so the camera reads her facial expressions and bone structure from several angles: easy, generous turns, leaning in a little on the warm lines, eyes moving past the lens and back. Every turn stays about fifteen to twenty degrees either side of front. Her mouth stays unobstructed and clearly readable in every frame and at every angle. Nothing ever covers it — no hand, no hair, no collar, strap or accessory.

THE TWO PANELS — CRITICAL: the frame is two equal side-by-side vertical panels on one continuous flat neutral 18% gray field, separated by a thin straight seam of the same gray. Every cut happens inside the LEFT panel only; the RIGHT panel runs unbroken through every left-panel cut, its performance never jumping, resetting, or pausing. Only the right panel speaks — in the left panel her face is fully visible and sharp, her mouth closed, never forming words, never mouthing along with the recording. The two panels never mirror each other or move in sync. The layout never shifts, resizes, or merges.

ASSETS:
@image1 = identity and wardrobe reference only — its layout, panel arrangement, and framing are never reproduced. A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Hair always in the low bun. Wooden geta sandals click on the stone when she walks. Empty hands, no bag. THIS SCENE: standing alone on the gray field. Her face identical in both panels. 100% match to the reference.
@image2 = face and bone structure only; its hair, wardrobe, and framing are not used.

GEOMETRY MAP: LEFT panel — each montage shot centred on her body against the bare gray field. RIGHT panel — tight close-up from just above the crown of her head to just below the top of the neckline, her body angled slightly toward camera-left while the head turns on the neck. She is sharp in every shot, the gray field behind softly falling off. Nobody else is in either panel.

FIRST FRAME: already in motion in both panels — the left panel already mid-turn, the right panel already drawing an easy open breath before the first word. No empty establishing hold, no static frame.

LENS LOCK LEFT, shots 1–3 = 84° (24mm) full body head to shoe soles with clear gray margin above and below, kept at distance so proportions stay true, no edge distortion. LENS LOCK LEFT, shots 4–5 = 12° (180mm) tight detail inserts. LENS LOCK RIGHT = 18° (120mm) — a LONG lens, strong compression, the gray thrown soft, only her face sharp. NOT wide-angle, no deep focus. No focal drift within any shot.

CAMERA: locked-off for every shot in both panels, real tripod weight, no movement. The stillness of the frame is the subject.

LIGHT: relight from scratch overriding reference lighting. One broad, very soft diffused key from the front and slightly above, warm-neutral, wrapping evenly, faithful skin, a gentle soft triangle of light on the shadow cheek in the right panel that travels naturally across the face as the head turns, showing the brow, cheekbone, and jaw from each angle. The background is completely shadowless — no cast shadow from her body on the field or floor at any point, the gray evenly lit edge to edge. Soft highlights travel along any shiny material or hardware. Blacks lifted, highlights rolled off softly.

ATMOSPHERE: the air carries real density at every depth — a continuous soft scattering gradient from the lens to the gray field, blacks lifted on the darkest garments, the field falling off gently behind her. Low macro contrast; high micro contrast — the outfit's textures, individual hair strands, skin pores, and hardware. She moves through the air without disturbing it. No plumes, no wisps, no beams, no rays. Nothing in the air is emitted by anything.

ACTION:
LEFT panel, shot 1, full body: a turn on the spot, warm, open, to her OWN left, from front through three-quarter toward profile.
LEFT panel, shot 2, full body: her back to the lens, weight shifting from one hip to the other — the hair from behind, the back of every garment, the heels of the footwear.
LEFT panel, shot 3, full body: her right side in profile, completing the turn back to front and settling, a glance toward camera-right.
LEFT panel, shot 4, insert: the top of the outfit and its construction, collar to hem.
LEFT panel, shot 5, insert: the hands and anything carried or worn at the chest or wrists.
RIGHT panel, throughout: she speaks with the recording while the head turns as described, her eyes moving past the lens toward camera-left and back, never into the lens. The shoulders move a little with each turn. Most of the movement lives in the neck, the jaw, and the face.
Micro-motion: breathing in a warm rhythm, hair shifting and settling on every head movement, fabric creasing and settling. Nothing in the environment moves.

PHYSICS: real gravity and bodyweight — the footwear planting and pivoting with weight transfer through the hips, garments and anything carried swinging and settling, hair moving with real weight. She stands firmly grounded on the shadowless floor. Nothing floats, nothing slides.

ACTING: RIGHT panel — the presence is warm, open, with active brows and eyes matched to each line in order: first, on "¡Ay, para, que me meo! Mira, mira cómo mueve la cabeza, qué mono" (laughs), the cheeks lift and the eyes crease, a real laugh breaking through the words, the shoulders giving a small bounce; then, on "Ahí no hay nada… ¿verdad" (whispers), the voice drops, the head draws in a touch, the lips barely parting, the eyes going wide and careful; last, on "Lucía, vámonos ya" (scared), the brows pull up and together, the eyes widen, the breath catches high in the chest. Every expression lives in real facial muscle, never a frozen mask, never dead eyes. LEFT panel — the carriage is warm, open, with a neutral face with natural blinking and small idle shifts of the eyes, never mannequin-stiff.

AUDIO: the attached clip @video1 is the sole and complete audio source for this sequence. Generate no additional audio of any kind — no room tone, no foley, no ambience, no breath, no added dialogue. No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.

LOCKS: two panels held for the full take — the left panel a 5-shot outfit montage from three full-body angles into 2 detail inserts, the right panel one unbroken close-up speaking with the recording while the head turns through about fifteen to twenty degrees either side of front. Cuts stay inside the left panel. One woman, identical to @image1 throughout. Face: A Spanish woman, 170 cm, pale skin, light hazel eyes, long wavy auburn hair gathered in a loose low bun with a few strands free at the temples. Outfit: A rented cotton yukata in deep indigo printed with small white cherry blossoms, tied with a plain mustard obi sash in a simple flat knot at the back; white tabi socks and plain wooden geta sandals with black straps. Only the right panel speaks; the left panel mouth stays closed. Speech applies per THE SPEECH. The background stays completely shadowless and the light stays soft and identical across both panels. The air holds uniform density. Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.
```

