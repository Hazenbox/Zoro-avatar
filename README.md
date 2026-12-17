<div align="center">

<img src="assets/hero.gif" alt="Three Zoro characters, Classic, Screen and Orb, moving together from listening to thinking to generating to happy" width="100%">

# Zoro

### A face for your AI.

Small animated characters that show what your AI is doing (listening, thinking, generating),<br>so waiting feels like watching someone work.

[![CI](https://github.com/Hazenbox/Zoro-avatar/actions/workflows/ci.yml/badge.svg)](https://github.com/Hazenbox/Zoro-avatar/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-18181b)](LICENSE)
[![No dependencies](https://img.shields.io/badge/dependencies-0-18181b)](zoro/package.json)
[![About 65 KB](https://img.shields.io/badge/size-~65%20KB%20gzipped-18181b)](#built-to-ship)

**[Open the playground](https://zoro-avatar.vercel.app)** · [Quick start](#quick-start) · [States](#every-state) · [API](#api) · [Contributing](CONTRIBUTING.md)

</div>

<br>

## Why

Ask an AI something and you usually get a blank screen or a spinner. Those first seconds are when people decide whether to trust it. A spinner says *wait*; a face says *I'm on it*.

Zoro is that face. It leans in while you type, looks up while it thinks, and gets to work while the answer streams in. Anyone can read it at a glance, with no copy and no explanation.

<div align="center">
<img src="assets/chat.gif" alt="A chat window: someone asks to plan a weekend in Kyoto, Zoro listens while they type, thinks, then shows it is generating while the answer streams in, and is pleased when it is done" width="100%">
</div>

## Quick start

React:

```tsx
import { ZoroAvatar } from "zoro-avatar/react";

<ZoroAvatar size={64} state="thinking" label="Assistant" />
```

Any framework, or none:

```ts
import { mountZoro } from "zoro-avatar";

const zoro = mountZoro(document.querySelector("canvas")!, { state: "listening" });
zoro.setState("generating");
```

Change `state` as your AI moves along and Zoro follows, with a smooth transition every time. Not a developer? [Design your character in the playground](https://zoro-avatar.vercel.app) and hand over the code it writes for you.

> **Install:** `zoro-avatar` is not on npm yet. Until it is, clone this repository, run `npm install && npm run build` in `zoro/`, and `npm link` it into your app.

## Meet the characters

<div align="center">
<img src="assets/follow.gif" alt="The three characters on their own cards, all turning to follow a point of light as it moves across the frame" width="100%">
</div>

<table>
<tr>
<td width="33%" valign="top">

### Classic
A soft, furry ball with big feelings. Pick any colour and a coat (plush, shaggy, silky, minky or pompom), add a headset, goggles, a visor or a knitted scarf, and tune its face.

</td>
<td width="33%" valign="top">

### Screen
A glossy helmet with a screen for a face and a rainbow rim. Its expressions are drawn on the screen: dots while it loads, a page while it writes.

</td>
<td width="33%" valign="top">

### Orb
A small blue character with arms and legs, so it can act things out: a hand to its cheek, arms up as it creates, a float while it meditates.

</td>
</tr>
</table>

All three follow what you point at. The eyes lead, the head follows, and soft parts swing and settle behind. They blink, breathe and glance around without getting in the way.

## Every state

<div align="center">
<img src="assets/states.gif" alt="A grid of the three characters in five working states: listening, thinking, loading, processing and generating" width="100%">
</div>

<br>

| When your AI is… | Zoro… |
| --- | --- |
| **Idle** | breathes, blinks and glances around |
| **Listening** | leans in, with sound waves that rise with the room |
| **Thinking** | looks up, mid-thought |
| **Loading** | waits under a ring of light |
| **Processing** | works through it: eyes scanning, rings of light orbiting the Orb |
| **Generating** | gets to work: a page writing itself on the Screen, a trail of light round the Classic and the Orb |
| **Speaking** | talks, its mouth following your audio level |
| **Nodding** | nods yes |
| **Happy, unimpressed, error** | smiles, sulks, or shows it is stuck |
| **Sleeping, dizzy** | dozes off, or sees spirals after three quick pokes |
| **Meditating** *(Orb only)* | floats, eyes closed, hands in a mudra, inside a breathing aura |

Seven quick reactions play on top of any state: **love, proud, surprised, wink, excited, confused**, and **notes** (Classic only), where it writes on a little pad.

## The Orb

<div align="center">
<img src="assets/orb.gif" alt="The Orb in five states: thinking with a hand to its cheek, loading under an arc of dots, generating with arms raised inside a trail of light, meditating in a floating aura, and processing inside orbiting rings" width="100%">
</div>

The Orb has a body, so its states are poses as well as faces. Each state is one row in a pose table and one light effect, and every change between them is a smooth transition, never a cut.

## Make it yours

<div align="center">
<img src="assets/looks.gif" alt="Four Classic characters, each a different colour and wearing a headset, a scarf, goggles or a visor, reacting in turn with love, a wink, excitement and surprise" width="100%">
</div>

Pick a colour, a coat and something to wear. Your design is saved in the playground's link, so you can send it to a teammate and they see exactly what you made. The playground writes the code for it too.

## Sound

Every state and reaction has its own small sound: two rising blips when it starts listening, a low "hmm" while it thinks, a sparkle as it generates, a boop when poked. Every sound is made live in the browser; there are no audio files.

```tsx
<ZoroAvatar state="thinking" sound />                     // cues
<ZoroAvatar state="generating" sound={{ ambient: true }} /> // plus a quiet bed while it works
```

Sound is off unless you turn it on, plays quietly, and stays silent until someone has clicked or typed on the page. You can swap in your own file for any cue.

## API

### `<ZoroAvatar>`

| Prop | | Default |
| --- | --- | --- |
| `state` | `"idle"`, `"listening"`, `"thinking"`, `"loading"`, `"processing"`, `"generating"`, `"speaking"`, `"nodding"`, `"happy"`, `"unimpressed"`, `"error"`, `"sleeping"`, `"dizzy"`, `"meditating"` | `"idle"` |
| `look` | `{ head, color, fur, furStyle, addons, facePlate, faceRing }`: `head` is `"classic"`, `"screen"` or `"orb"` | the Screen |
| `size` | a square, in CSS px; or size the canvas yourself with `className` or `style` | |
| `emote` | plays a reaction each time it changes | |
| `voice`, `room` | 0 to 1: your audio levels, for speaking and listening | `0` |
| `sound` | `true`, or `{ volume, ambient, samples }` | `false` |
| `label` | spoken by screen readers; without it the avatar is decorative | |
| `glow`, `shadow` | the halo behind it and the shadow under it | `0.3`, `true` |
| `followPointer` | the eyes follow the pointer | `true` |
| `reducedMotion` | `"auto"` follows the system setting | `"auto"` |
| `seed` | the same seed gives the same blinks and glances | random |

Pass a `ref` for the handle below.

### `mountZoro(canvas, options)`

Takes the same options and returns a handle: `setState`, `emote`, `poke`, `setLook`, `setVoice`, `setRoom`, `setSound`, `lookAt(x, y, seconds)` and `destroy`. `handle.zoro` is the engine itself.

### Also exported

- `createZoroMediaStream(options)`: the same character as a `MediaStream`, for a virtual camera or a video-call tile.
- `takesState(head, state)`, `takesNotes(head)`: what each character can do (Meditating is the Orb's; notes are the Classic's).
- `setLighting(amount)`: an optional studio light for the solid characters.
- The motion pieces the engine is built from (springs, a seeded clock, pose tables). See [zoro/README.md](zoro/README.md).

## Built to ship

- **No dependencies.** React is optional. Everything is drawn in code (Canvas 2D, and WebGL2 for the solid characters, with a 2D fallback), so there are no images, animation files or sounds to load.
- **About 65 KB** gzipped once your bundler minifies it, sound included.
- **Kind to people.** It calms down for anyone who asks their device for less motion, stays silent unless you turn sound on, and has a `label` for screen readers.
- **Kind to devices.** It pauses when it is off screen, and draws its solid characters at a lower resolution when frames run slow.
- **Private.** The library records nothing and sends nothing anywhere. (The playground counts views and reactions, keeping only one-way hashes of its visitors, never their addresses.)
- **Tested.** Tests cover the engine, its motion at any frame rate, golden poses, and every state on every character.

## What's inside

| Folder | |
| --- | --- |
| [`zoro/src`](zoro/src) | The library: the engine, the three characters, wearables, fur, sound, the React wrapper |
| [`zoro/playground`](zoro/playground) | The [playground](https://zoro-avatar.vercel.app), running on the library's own source |
| [`zoro/tests`](zoro/tests) | Tests for the engine, the poses and the look |
| [`api`](api) | The playground's views and reactions: one Vercel function, storing counts in Upstash Redis |
| [`assets`](assets) | The animations on this page, rendered by Zoro itself ([how](zoro/tools/capture.md)) |

Run the playground locally: `cd zoro && npm install && npm run dev`.

## Contributing

New states, reactions, wearables and fixes are welcome. Read [CONTRIBUTING](CONTRIBUTING.md) to get started, and please follow the [code of conduct](CODE_OF_CONDUCT.md). Report security issues privately, as described in [SECURITY](SECURITY.md).

## Credits

- Designed and built by **[Upen](https://www.linkedin.com/in/upen-design/)**.
- Inspired by coucou's Mochi; no code is shared.
- The playground's icons are from **[Upen Icons](https://upen.vercel.app/upen-icons)** (© 2026 Upen, Apache-2.0, derived from Google Material Symbols).
- The playground is set in **Upen Sans**, a modified version of [Inter](https://github.com/rsms/inter) (© The Inter Project Authors), and **[Geist Mono](https://vercel.com/font)** (© Vercel), both under the [SIL Open Font License](zoro/playground/fonts/UpenSans-OFL.txt). The library itself ships no fonts.

## Licence

[MIT](LICENSE) © 2026 Upen
