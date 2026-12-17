# Changelog

All notable changes to `zoro-avatar`. The project follows [semantic versioning](https://semver.org); before 1.0, minor versions may change the API.

## 0.1.0 (unreleased)

The first public release.

### Characters

- **Classic**, **Screen** and **Orb**, drawn in Canvas 2D and WebGL2, with a 2D fallback where WebGL2 is missing.
- The Classic takes any colour, five coats (plush, shaggy, silky, minky, pompom), a headset, goggles, a visor or a knitted scarf, and a tunable face.
- **Plush fur** (`furStyle: "plush"`, the new default): a plush toy's soft pile, curving fibres in small fluffy tufts with light tips and a hairy outline. **Shaggy** (`"shaggy"`) is a long, curly shag in shaded locks. Three new settings: Curl, Strand thickness and Lock shade.
- **Studio headset**: reshaped to the reference turnaround: tall oval cups (a convex cushion, a soft housing and a domed plate), a thick padded band with rounded ends, and short stalks, in a warm, matte off-white. On fur it is sized to rest on the fluff, whose tufts lap over the cups' edges.

### States and reactions

- Idle, listening, thinking, loading, processing, generating, speaking, nodding, happy, unimpressed, error, sleeping and dizzy, on every character.
- Meditating, on the Orb: it floats in a breathing aura, hands in a mudra.
- The Orb acts its states out: a hand to its cheek while it thinks, arms raised inside a trail of light while it generates, rings of light while it processes, an arc of dots while it loads.
- Seven reactions on top of any state: love, proud, surprised, wink, excited, confused, and notes (Classic).
- `takesState` and `takesNotes` say what each character can do.

### Everything else

- A React component (`zoro-avatar/react`) and a framework-free `mountZoro`.
- Live sound for every state and reaction, off by default.
- `createZoroMediaStream` for virtual cameras and video calls.
- Respects reduced motion, pauses off screen, no dependencies.
- The playground: design a character, share it by link, copy the code.
