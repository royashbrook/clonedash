import type { Loop } from "./loop-schema.ts";
export const GAME_MODES = ["square", "plane", "wheel", "pogo", "angle", "croissant", "door"] as const;
export type GameMode = typeof GAME_MODES[number];
// What the player SEES for an id whose upper-cased form is not the label. Stored ids that were
// renamed for real (jumper became pogo) are mapped on read instead: engine.ts LEGACY_TYPES.
const LABELS: Partial<Record<string, string>> = {
  "w-block": "WALL PASS",
  "r-block": "ROOF PASS",
  "speed-slow": "SLOW",
  "speed-normal": "NORMAL SPEED",
  "speed-fast": "FAST",
  "speed-faster": "FASTER",
  "follow-trigger": "ADV FOLLOW",
  "move-trigger": "MOVE TRIGGER",
  "color-trigger": "COLOR TRIGGER",
  "yellow-pad": "YELLOW BOOSTER",
  "pink-pad": "PINK BOOSTER",
  "red-pad": "RED BOOSTER",
  "blue-pad": "BLUE BOOSTER",
  "green-pad": "GREEN BOOSTER",
  "black-pad": "BLACK BOOSTER",
  "gray-pad": "GRAY BOOSTER",
  "drop-ring": "BLACK RING",
  "teleport-ring": "TELEPORT RING",
  "teleport-trigger": "TELEPORT TRIGGER",
  "stop-ring": "GRAY RING",
};
export const labelOf = (id: string): string => LABELS[id] ?? id.toUpperCase();
export type ObjectType =
  | GameMode
  | "gravity-up"
  | "gravity-down"
  | "speed-slow"
  | "speed-normal"
  | "speed-fast"
  | "speed-faster"
  | "block"
  | "grid"
  | "black"
  | "outline"
  | "plain-black"
  | "w-block"
  | "r-block"
  | "spike"
  | "half"
  | "small"
  | "quarter"
  | "ramp"
  | "ramp-grid"
  | "ramp-black"
  | "scoop"
  | "scoop-grid"
  | "scoop-black"
  | "hill"
  | "hill-grid"
  | "hill-black"
  | "ring"
  | "coin"
  | "text"
  | "follow-trigger"
  | "move-trigger"
  | "color-trigger"
  | "teleport-trigger"
  | "yellow-pad"
  | "pink-pad"
  | "red-pad"
  | "blue-pad"
  | "green-pad"
  | "black-pad"
  | "gray-pad"
  | "drop-ring"
  | "stop-ring"
  | "teleport-ring";
export type Point = [number, number];
export type Transform =
  "left" | "right" | "up" | "down" | "cw" | "ccw" | "flipX" | "flipY";
export interface Piece {
  type: ObjectType;
  text?: string;
  lettering?: "plain" | "cursive" | "dots";
  x: number;
  y: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  layer?: "background";
  scale?: number; // 0.25..4 on any piece with a body (not triggers); absent means 1 (kept absent so old levels stay byte-identical); grows from its base
  scaleX?: number; // width and height (#117), always together, never with scale: 0.25..4 each, grows from its middle
  scaleY?: number;
  touch?: true; // triggers only (#117): fires when the player touches its cell, not when the run passes it
  multi?: true; // a touch trigger fires on every new touch; a ring works again once you have left it (#117)
  color?: string; // rings and colour triggers, #rrggbb; absent means the original yellow
  bounce?: number; // rings only, peak height in blocks; absent means the original 2.25
  flipsGravity?: true; // rings only, the dark blue orb: a tap flips gravity instead of bouncing
  boost?: true; // gravity rings only, the green one: the flip comes with a bounce up the screen
  dash?: true; // rings only, the dash orb: held, it carries the run the way it points (yellow, with flipsGravity: it flips you too)
  noTouch?: true; // drawn, never collides (any piece but a zone)
  hidden?: true; // collides, never drawn in play; the editor shows it faint (any piece but a zone)
  wallPass?: true; // blocks and slopes: its side stops the run instead of crashing it, like a W
  roofPass?: true; // blocks: a head hit bumps instead of crashing, like an R
  edges?: Edges; // outlined blocks only, which sides get the white line; absent means all four
  group?: number; // 1..99, what a trigger aims at; any piece but a trigger, absent means none
  groups?: number[]; // two or more memberships, never combined with group
  target?: number; // triggers and the teleport ring: the group it works on; absent means it does nothing
  leader?: number; // advanced follow: source group, absent means the player
  axis?: "x" | "y"; // absent means both axes
  moveX?: number; // move triggers only, whole blocks right (negative is left); absent means 0
  moveY?: number; // move triggers only, whole blocks up (negative is down); absent means 0
  duration?: number; // triggers only, seconds the move or fade takes; absent means instant
}
// Outline variants, in the block's own frame (rotation and flips turn them): edge = the top
// side, parallel = top and bottom, outer = top and left meeting at a corner, inner = a short
// corner mark at the top left. Drawing only; collision is the full block either way.
export type Edges = "edge" | "parallel" | "outer" | "inner" | "three" | "none";
export interface Level {
  name: string;
  length: number;
  objects: Piece[];
  height?: number;
  startMode?: GameMode;
  startSpeed?: number;
  offMap?: true;
  song?: number;
  // a custom level's own music, a copy of a loop (#121); a level has a song or a loop, never both
  loop?: Loop;
  arrangement?: import("./arrangement.ts").Arrangement;
  note?: string;
  color?: string;
  // #172, drawing only, #rrggbb lowercase; absent means the original look, so old levels keep
  // their bytes. A level with either shares as cdl6 (src/transfer.ts).
  backgroundColor?: string;
  groundColor?: string;
}
export interface GameState {
  x: number;
  y: number;
  vy: number;
  mode: GameMode;
  gravity: number;
  speed: number; // forward speed multiplier, 1 until a speed portal changes it
  wall: number | null; // the wall face a W is holding the run against this step, else null
  dash: number | null; // the climb (rise per block forward) of the dash orb being held, else null
  doorLift?: true; // only the uninterrupted hold that started this door jump can lift it
  inputHeld: boolean;
  grounded: boolean;
  status: "playing" | "dead" | "complete";
  time: number;
  touchingPortals: number[];
  usedRings: number[];
  level: Level;
  // Coins and triggers, only on a run of a level that has them, so a run of any other level has
  // exactly the state it always had. engine.ts effects() builds it once per run.
  fx?: RunEffects;
}
// Everything a run does to its level lives here and in the run's own copy of the level; the
// authored level is never written. Arrays are sized once per run, indexed by object.
export interface RunEffects {
  coinTotal: number;
  coins: number; // picked up this run
  got: Uint8Array; // 1 once that coin is picked up
  picked: number[]; // coins picked up by this step's contact pass, undone if contact runs again
  triggers: number[]; // trigger indices, in authored order (the order ties fire in)
  fired: Uint8Array; // 1 once that trigger has fired this run
  inside: Uint8Array; // touch triggers: 1 while the body overlapped its cell at the last trigger pass
  groups: Map<number, number[]>; // group id -> member indices, built once per run
  // a move command per object, 6 slots: from x, from y, offset x, offset y, start, length
  move: Float64Array;
  movers: number[]; // objects with a move still running
  follows?: Map<number, { leader?: number; anchor: number; axis?: "x" | "y"; x: number; y: number }>;
  // a colour command per object, 8 slots: from r, g, b, alpha, to r, g, b, start; and its length
  tint: Float64Array;
  fade: Float64Array;
  tinted: Uint8Array;
  boosters: number[]; // booster indices, in authored order, built once per run
  pads: number[]; // boosters the body touched at the end of the last step; one fires on first touch
  // teleports (#139, docs/teleport.md): crossing triggers a teleport jumped over, uncounted until the
  // player is behind them again; whether this step already teleported; a trigger teleport waiting
  // for the end of the step
  skipped: Uint8Array;
  hopped: boolean;
  jump: [number, number] | null;
}
export interface SaveData {
  version: 1;
  best: Record<number, number>;
  coins?: Record<number, number>; // best coins in one completed run, per built-in trail
  draft: Level;
  sound: boolean;
  customLevels: { id: number; level: Level; coins?: number }[]; // coins: as above, per level
  activeLevel: number;
}
