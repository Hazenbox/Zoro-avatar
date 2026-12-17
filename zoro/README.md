# zoro-avatar

A face for your AI: small animated characters that show what your product is doing, so waiting feels like watching someone work.

<img src="https://raw.githubusercontent.com/Hazenbox/Zoro-avatar/main/assets/hero.gif" alt="Three Zoro characters, Classic, Screen and Orb, moving together from listening to thinking to generating" width="100%">

The pictures, every state and the full API are on the project page: **https://github.com/Hazenbox/Zoro-avatar**. Try it live in the **[playground](https://zoro-avatar.vercel.app)**.

```tsx
import { ZoroAvatar } from "zoro-avatar/react";

<ZoroAvatar size={96} state="thinking" label="Assistant" />;
```

```ts
import { mountZoro } from "zoro-avatar";

const zoro = mountZoro(canvas, { look: { head: "orb" }, state: "listening" });
zoro.setState("generating");
```

No dependencies (React is optional), no image or sound files, about 65 KB gzipped once minified.

## Going further

`mountZoro(canvas, options)` puts Zoro on a canvas and runs the loop. Besides the look, state and sound options, `seed` makes an avatar's blinks and glances repeatable: the same seed gives the same animation, and two avatars on one page with different seeds never move in step.

Not every character takes every state: Meditating is the Orb's, and the notes reaction the Classic's. `takesState(head, state)` and `takesNotes(head)` tell you; a state a character does not take leaves it as it is.

### Studio lighting

The Orb and the furry Classic are solids drawn on the GPU. They can be lit by a small studio (a softbox, a fill, two strips behind) that adds soft reflections, light through thin parts and a fuzzy edge glow. It is off by default.

```ts
import { setLighting } from "zoro-avatar";

setLighting(1); // 0 is each character's own lighting; anything between mixes the two
```

It applies to every avatar on the page. The smooth, furless Classic and the Screen are drawn in 2D and are not affected.

### Motion primitives

The numbers the engine animates are built from a few exported pieces, so your own additions move the way Zoro's do:

| | |
| --- | --- |
| `Spring` | A damped spring, tuned by frequency (Hz) and damping ratio. It keeps its velocity, so a new target bends the motion instead of cutting it. `kick` pushes it, `set` jumps it. |
| `substeps(dt, fn)` | Cuts a frame into fine 1/120 s steps so springs stay stable through a slow frame. |
| `damp(x, target, dt, halfLife)` | Eases toward a target without overshoot, the same at any frame rate. |
| `rng(seed)` | A seeded random stream (mulberry32). |
| `Timers` | "In 0.2 s, do this", counted on the engine's own clock, so a paused avatar is paused and a test can run a minute in a millisecond. |
| `Emitter` | A small typed event bus. The engine's `zoro.events` carries its cues, state changes and beats (blink, land, syllable). |
| `Chain` | A soft limb: point masses hung from a moving anchor that lag and whip behind it. The Orb's arms and legs are chains. |

### Pose tables

What each state asks of a figure's joints is data, not branches. A table lists a figure's channels, a rest value for each, and a layer per state and emote; `solvePose(table, state, emote, ctx)` gives each channel's target, and the figure's springs chase it. A value is a number, or a function of the moment, so a layer can replace a channel or add to it (`add`, `wave`). A new state is a new row.

```ts
import { add, solvePose, wave, type PoseTable } from "zoro-avatar";
```

## Licence

MIT © 2026 Upen
