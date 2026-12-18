/**
 * Verbatim blocks. They are repeated identically in every prompt of a project:
 * that repetition is what holds the look and the light across shots
 * (docs/PRODUCTION_BIBLE.md §4). Wording comes from the skills.
 */

/** scenecraft: the overlay line every still carries. */
export const NO_TEXT_IMAGE =
  "NO ON-SCREEN TEXT: no captions, no subtitles, no titles, no lower thirds, no watermarks, no logos overlaid on the image, no timecode, no UI or social-media overlays, no borders, no frame labels anywhere in the image.";

/**
 * Keyframes, right after the camera. HANAMI: every multi-person keyframe came out as a centred,
 * symmetrical poster with the people in a flat row facing the lens, whatever the camera said.
 */
export const COMPOSITION =
  "COMPOSITION: a frame from a film, never a poster or a group photo. The camera position, height, angle and direction above are exact; obey them before anything else. People stand at different depths and overlap, never in a flat row facing the lens; nobody looks into the lens or poses for it. Asymmetric balance, with a foreground, a middle ground and a background.";

/** The cast step: the framing already exists, so only the staging rules apply. */
export const COMPOSITION_CAST =
  "STAGING: a frame from a film, never a poster or a group photo. People stand at different depths and overlap, never in a flat row facing the lens; nobody looks into the lens or poses for it.";

/** The empty set of a shot: the framing a director of photography would choose, before anyone enters. */
export const SET_COMPOSITION =
  "COMPOSITION: the camera position, height, angle and direction above are exact. Compose like a director of photography: asymmetric balance, a foreground element, a middle ground and a background, leading lines into depth, and the space where the action happens left open and readable.";

/** shotcaller slot 3, always third, never with an exception. */
export const NO_TEXT_VIDEO =
  "NO ON-SCREEN TEXT — CRITICAL: no on-screen text of any kind anywhere in frame at any point. No captions, no subtitles, no burned-in dialogue, no auto-captions, no karaoke text, no lower thirds, no titles, no title cards, no credits, no watermarks, no logos, no timecode, no UI overlays, no social-media overlays, no interface elements. The frame is clean of all overlay graphics from first frame to last.";

/** happydirector: short form. */
export const NO_TEXT_SHORT =
  "NO ON-SCREEN TEXT: no captions, no subtitles, no titles, no credits, no watermark, no logo, no timecode, no lettering of any kind anywhere in frame.";

/** scenecraft finish, used when the bible has no look of its own. */
export const DEFAULT_FINISH =
  "Captured with a wide-latitude cinema look — soft frame-edge falloff, natural bloom around every point light source. Color-negative motion-picture film rendition, heavy fine grain across the entire frame and heaviest in the lifted shadows. Low macro contrast with blacks lifted at every depth and highlights rolling off softly, never clipping; high micro contrast with razor texture in every surface — stone, metal, wood, glass, fabric, skin. A real photographic frame from a real camera on a real location — no CGI, no rendered look, no game-engine look, no digital cleanliness, no plastic surfaces, no glossy AI sheen, no oversharpening, no HDR overprocessing.";

/** shotcaller slot 2. The render quad is always all four. */
export const STYLE_PREFIX = [
  "Style: 8K photorealism, real organic film grain and halation, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.",
  "Texture: matte non-reflective surfaces, lived-in worn materials, organic grain, no digital gloss, no plastic sheen.",
  "Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.",
  "Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.",
].join("\n\n");

/** shotcaller slot 11 (no fog: air is density; vapor only from a source in frame). */
export const ATMOSPHERE =
  "ATMOSPHERE: the air carries real density at every depth — a continuous scattering gradient from the lens to the far background, blacks lifted at every plane, each plane further away a touch paler and softer. Low macro contrast; high micro contrast — razor skin and fabric texture, heavy grain inside the lifted shadows, natural bloom at point light sources. Any visible vapor is emitted by a source in frame and nothing else in the air is emitted by anything.";

/** shotcaller slot 13. */
export const PHYSICS =
  "PHYSICS: real gravity and bodyweight — weight settled through the feet, fabric hanging heavy and lagging every turn, objects resting with grounded contact shadows, every contact deforming and rebounding with real mass. Nothing floats, nothing slides.";

/** shotcaller music suppression tail: every diegetic prompt closes its audio on it. */
export const MUSIC_TAIL =
  "No music, no score, no singing, no humming, no laugh track, no ambient pad, no swell, no drone, no rising tone, no added foley beyond what is physically in frame, no voices off-frame.";

/** shotcaller slot 16 closing tail. */
export const SKIN_TAIL =
  "Skin reads true cinematic matte — zero shine on forehead, nose bridge, cheekbones and collarbones, real fine even pore texture, peach fuzz at the jaw and hairline, rendering true and natural, never plastic — no blemishes, fine flattering texture. No CGI, no rendered look, no digital cleanliness, no AI smoothness, no frozen posing, no stabilized glide, no high-shutter crispness, no frame interpolation, no dropped frames.";

/** castkit: the neutral reference background. */
export const GREY_BACKDROP =
  "Plain flat seamless 18% neutral grey background (#808080), evenly lit, with no gradient, no floor line, no cast shadows and no baked-in lighting, so the reference carries no light of its own.";

/** happydirector: the opening line of its final block, verbatim. */
export const IF_ANY = "IF ANY OF THE BELOW HAPPENS, THE SCENE IS WRONG:";

/** Joey (IVY): objects move only when something touches them. */
export const CAUSALITY = "No object moves before a hand or a body has touched it.";

/** HANAMI (user): with two or more people, the ones not driving the action must not freeze while another acts. */
export const ENSEMBLE =
  "Nobody waits frozen while another acts: every person in frame stays alive on their own clock — breathing, small weight shifts, glances, a hand that adjusts a strap or a sleeve — and reacts to what happens with a timed micro-expression, never a held pose.";

/** Joey (SW, RE): the script formula that stops improvisation. */
export const SCRIPT_RULE =
  "These are the only words spoken in this take, spoken exactly as written, in this order, each by its assigned speaker. Nothing improvised, added, paraphrased, reordered or skipped. Cuts and pauses fall between lines, never inside a word.";

/** Joey (ZARA, SW): every line and look has a target inside the scene. */
export const EYELINES = "Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.";

/** Joey (RE): two or more people hold their screen sides. */
export const SCREEN_POSITIONS =
  "SCREEN POSITIONS: every person keeps the side of the frame they hold in the start frame for the whole take. Nobody swaps sides; the frame never mirrors or flips.";
