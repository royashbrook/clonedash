# Background and ground colours (#172)

In the editor, open **LEVEL SETTINGS** to pick the level's **BACKGROUND** and **GROUND** colours.
Each has a **RESET** that puts back the original look. They show in the editor and in a run.

## What they change

- **BACKGROUND** fills the sky with one plain colour in place of the original dark gradient. On a
  light colour the faint grid and parallax lines, and the editor's grid and numbers, turn dark so
  they still show.
- **GROUND** fills the ground under the floor line, and the strip along the ceiling, in place of
  the original `#0a111c`.
- The line colour, the pieces and the player are drawn as before. In the off-map editor the grid
  below the floor stays open as it was.
- Drawing only. The run, the physics, collisions, recordings and results are the same as the same
  level without colours, frame for frame.

## In the level

Two optional level fields, `backgroundColor` and `groundColor`, each `#rrggbb` in lowercase.
Absent means the original look. Picking the original colour, or RESET, removes the field, so a
level that sets neither has the same bytes it always had: in the save, in a whole save, and in
every code, link and file.

Every reader checks them the same way (`validateLevel` in `src/engine.ts`, which the save, a whole
save, an import, a code, a link, a file and the published content all go through). Anything other
than lowercase `#rrggbb` is refused whole, never trimmed, fixed or dropped.

## Sharing: `cdl6`

A level that sets either colour shares as `cdl6`, whatever else it uses (a loop, a song, starting
settings, wide pieces). An older copy of the game whitelists level fields, so it would quietly drop
the colours from a `cdl1` to `cdl5` code and play the level in the original look. It refuses
`cdl6` instead ("Use a Cube Dash level code or link"), the same rule `cdl4` follows for starting
settings. Each prefix means one thing: colours under `cdl1` to `cdl5`, or a `cdl6` with neither
colour, are refused as invalid codes. A level without colours keeps its old prefix and bytes.

A whole save (`cdb1`) needs no new prefix: an older copy already refuses a save holding a level
field it does not know ("This save is from a newer Cube Dash").

## Tests

- `tests/level-colours.test.mjs`: old levels of every prefix keep their code, link, save and whole
  save bytes, checked against the copy of the game before colours; painted levels travel as `cdl6`
  and come back equal; bad colours are refused by every reader; that older copy refuses `cdl6`
  codes, links and whole saves; a painted level plays frame for frame like the plain one; unset
  colours draw the same canvas commands as before.
- `tests/level-colours.spec.js`: pick both colours, reload, see them in the editor and a run, then
  reset to the original look, in chromium and webkit.
