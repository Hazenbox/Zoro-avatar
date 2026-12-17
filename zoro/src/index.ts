export { mountZoro, type MountOptions, type ZoroHandle } from "./mount";
export { Zoro, MASCOT_STATES, takesNotes, takesState, type MascotState, type MascotEmote, type MascotAddon, type ZoroBeat, type ZoroEvents } from "./zoro";
export { getLighting, setLighting } from "./gl-core";
export { add, solvePose, wave, type PoseTable } from "./pose";
export { Chain, Emitter, SUBSTEP, Spring, Timers, damp, rng, substeps } from "./motion";
export {
  COLOR_SWATCHES,
  DEFAULT_LOOK,
  HEAD_LABEL,
  HEAD_STYLES,
  isClassic,
  colorOf,
  lookOf,
  sameLook,
  type HeadStyle,
  type MascotLook,
} from "./look";
export { ADDON_LABEL, HEADSET_FIT, MASCOT_ADDONS, outfitOf, toggleAddon } from "./addons";
export {
  FUR_GROUPS,
  FUR_PARAMS,
  FUR_PARAM_KEYS,
  FUR_STYLES,
  FUR_STYLE_HINT,
  FUR_STYLE_LABEL,
  furStyleOf,
  furValues,
  withTweak,
  type FurParam,
  type FurStyle,
  type FurTune,
} from "./fur-style";
export {
  FACE_GROUPS,
  FACE_PARAMS,
  FACE_PARAM_KEYS,
  faceValues,
  withFaceTweak,
  type FaceGroup,
  type FaceTune,
} from "./face-style";
export { lookThumb, thumbLook } from "./thumbs";
export { CUES as SOUND_CUES, renderZoroCue, type SoundOptions, type ZoroCue } from "./sound";
export { createMascotMediaStream as createZoroMediaStream, type MascotStreamHandle as ZoroStreamHandle } from "./camera";
