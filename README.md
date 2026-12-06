# h3x.js

h3x is a TypeScript library for describing house floor plans and saving them as XML. The scene
is stored as XML, and each object type has its own element with matching attributes.

This release ships `h3x/core` (the package root `h3x` re-exports it):

- an editable document model (`H3xDocument`) with undo / redo and drag coalescing,
- commands for layout (nodes and walls), openings, items, finishes and room names,
- validators for layout and placement (collision, containment, wall ranges),
- room detection and room geometry helpers,
- XML read / write in the `<h3x version="1" unit="m">` format,
- small 2D geometry helpers (oriented boxes).

Two optional subpaths build on it: `h3x/three` (a three.js 3D view) and `h3x/plan` (an SVG 2D
plan editor). Both render the same `H3xDocument`, so an edit in one shows up in the other.

Units are meters, plan coordinates are `(x, y)`, and item `rotation` is in radians,
counter-clockwise, with `0` meaning the front faces +y. Core has no dependency on three.js or Vue.

## Install

```sh
pnpm add h3x   # or npm install h3x
```

```ts
import { H3xDocument } from 'h3x/core'; // or from 'h3x'
```

**XML loading needs a DOM.** `H3xDocument.fromXML` / `projectFromXML` use the global
`DOMParser`. Browsers provide it (along with `XMLSerializer`); in Node, install a DOM such as
jsdom and expose its `DOMParser` (and `XMLSerializer`, if your own code uses it) as globals,
for example with the vitest `jsdom` environment. `toXML` / `projectToXML` build the string
themselves and need neither, and everything else works without a DOM.

## Quick example

```ts
import { H3xDocument, moveNode, roomArea } from 'h3x/core';

const xml = `<h3x version="1" unit="m">
  <floor id="f1" level="0" elevation="0" wallHeight="3.2">
    <node id="n1" x="0" y="0"/><node id="n2" x="4" y="0"/>
    <node id="n3" x="4" y="3"/><node id="n4" x="0" y="3"/>
    <wall id="w1" a="n1" b="n2" thickness="0.2" height="3.2"/>
    <wall id="w2" a="n2" b="n3" thickness="0.2" height="3.2"/>
    <wall id="w3" a="n3" b="n4" thickness="0.2" height="3.2"/>
    <wall id="w4" a="n4" b="n1" thickness="0.2" height="3.2"/>
    <room id="r1" walls="w1 w2 w3 w4" name="Living room"/>
  </floor>
</h3x>`;

const doc = H3xDocument.fromXML(xml);
doc.execute(moveNode('n3', { x: 5, y: 3 }));
doc.execute(moveNode('n2', { x: 5, y: 0 }));
console.log(roomArea(doc.floor, doc.floor.rooms.r1!, 'center')); // 15
console.log(doc.toXML());
doc.undo(); // every command is undoable
```

This example is run by the test suite (`tests/core/public-api.test.ts`); keep both in sync.

## API overview

### Document

- `H3xDocument.create({ name?, presets? })`, `H3xDocument.fromXML(xml, { presets? })`,
  `H3xDocument.fromProject(project, { presets? })` (deep-cloned; throws `H3xValidationError`
  with `no-floor` or `bad-reference`).
- `doc.project`, `doc.floor` (live, read-only), `doc.toXML({ pretty? })`.
- `doc.execute(cmd, { coalesceKey?, restart? })` throws `H3xValidationError` on rejection;
  `doc.tryExecute(cmd, opts)` returns `{ ok: true } | { ok: false, issues }`;
  `doc.preview(cmd)` returns the issues without changing anything.
- `doc.undo()`, `doc.redo()`, `doc.canUndo`, `doc.canRedo`. Commands with the same
  `coalesceKey` merge into one undo step until `doc.endCoalesce()`;
  `doc.cancelCoalesce(key)` instead reverts that open group with no undo or redo trace (returns
  `false` if it is closed or netted out). Commands that change nothing add no undo step and emit
  no event. For a drag, add `restart: true`: each command then runs on the state from before
  the open group and replaces it, so the result depends on where the pointer is, not on the path
  it took (pass a relative command such as `moveWall` the total travel; a rejected step keeps the
  last good one).
- `doc.on('change', fn)` receives `{ reason, changes }` (`reason`:
  `'execute' | 'undo' | 'redo' | 'load' | 'cancel'`). `EntityChange` is a discriminated union
  on `kind` (`'node' | 'wall' | 'opening' | 'room' | 'item'`), so `before` / `after` narrow to
  the entity type (`null` = absent).
- `doc.addValidator(fn)`, `doc.validateLayout()`, `doc.validatePlacements()`.
- **Floors.** A file may hold several `<floor>` elements (basements, ground, upper floors),
  normalised on load (see [docs/xml-format.md](docs/xml-format.md)). `doc.activeFloorId`,
  `doc.setActiveFloor(id)` (throws `unknown-floor`), `doc.floorById(id)`, `doc.floorBelow(id)` and
  `doc.floorAbove(id)`; `doc.floor` is the active floor, and commands, `validateLayout()` and the
  plan work on it. `doc.on('activefloor', fn)` fires when it changes, also when the active floor
  is removed (after the `'change'` event). `EntityChange` has a `floorId`, and a `'floor'` kind
  for floor properties (height, slab thickness, elevation, level).
- Floor commands: `addFloor({ position: 'above' | 'below', wallHeight?, slabThickness? })`,
  `removeFloor(id)` (the ground floor is protected: `floor-protected`),
  `setFloorHeight(id, h)`, `setSlabThickness(id, t)`, `setGroundElevation(e)`
  (`invalid-floor-dimension` for bad numbers). `doc.validateLayout()` also warns with
  `column-unsupported` for a column with none below it.

Item and opening sizes come from a `PresetResolver` (`(presetId) => PresetInfo | undefined`)
passed as `presets`. The document also resolves the built-in opening presets
(`OPENING_PRESETS`: `door-single-01`, `door-double-01`, `door-double-unequal-01`,
`door-sliding-01`, `door-folding-01`, `door-rolling-01`, `opening-01`, `window-01`,
`window-casement-01`, `window-sliding-01`, `window-awning-01`) after the host's own;
`createPresetResolver(host?)` builds the same lookup. An opening preset's `PresetInfo.opening`
gives its initial type, hinge, swing, leaves and split, and `presetOpening(info, base, sill?)`
the opening it makes.

### Commands

- Layout: `moveNode(nodeId, to)`, `moveWall(wallId, delta)` (projected on the wall normal),
  `setWallLength(wallId, length, { anchor? })` (`anchor: 'a'` default keeps node `a` fixed and
  moves node `b`; `'b'` keeps node `b` fixed and moves node `a`). Openings and wall items stay
  where they are relative to the end that stays, whichever end that is, and are re-fitted into
  range on a resized wall. These do not re-sync rooms.
- Groups: `transformObjects(set, transform)` moves (`{ kind: 'translate', delta }`), turns
  (`{ kind: 'rotate', center, angle }`) or mirrors (`{ kind: 'mirror', a, b }`, across the line
  a–b) an `ObjectSet` (`{ walls?, nodes?, rooms?, columns?, stairs?, items?, roofs? }`, ids of the
  active floor) as one undo step. The nodes of its walls (and rooms) move and walls attached to
  them stretch; openings and wall items ride their walls. A mirror flips door swings, wall item
  sides and stair hands and keeps rooms and roofs counter-clockwise; follow roofs follow their
  rooms. An invalid result rejects the whole transform. `removeObjects(set)` deletes a set in one
  step (ids already gone are skipped). `sequence(label, steps)` runs commands one after another
  as one change list.
- Clipboard: `copyObjects(floor, set)` returns a `Clipboard` (plain, JSON-safe data): walls with
  their nodes, openings and wall items, rooms whose walls were all copied (name and finish),
  columns, stairs, floor / ceiling items and independent roofs (follow roofs are not copied).
  `pasteObjects(clip, transform?)` pastes it on the active floor with fresh ids (`created` names
  them), moved / turned / mirrored by `transform` (default: where it was copied); the walls it
  encloses become rooms named like the copied ones. Pasted walls do not join walls already there,
  and an overlap rejects the paste. `arrayObjects(set, count, delta)` makes `count` copies, the
  k-th k × `delta` away. `clipboardCenter(clip)` and `clipboardIsEmpty(clip)` help placing it.
- Locking and aligning: `setLocked(set, locked)` locks or unlocks walls (a room id: its walls),
  openings, items, columns, stairs and roofs (`locked: true`, saved as `locked="true"`). A locked
  object rejects every edit but unlocking (`object-locked`), and so do the nodes of a locked wall;
  a pasted copy is not locked. `alignObjects(set, edge)` lines up the columns, stairs, floor /
  ceiling items and independent roofs of the set on `'left' | 'right' | 'top' | 'bottom' |
'centerX' | 'centerY'` of their common bounding box (walls are left alone).
- Structure: `addWall({ from, to, thickness, height? })` draws a wall; each end is
  `{ node: id }` or `{ at: { x, y } }`. An `at` end within `GEOM_TOL` of a node reuses it, one on
  a wall splits that wall (T-junction); the new wall is cut at every node it passes through and
  every wall it crosses (that wall is split too); ends already joined by a wall are a no-op. After execute, `createdId` is the
  wall touching `from` (the existing one on a no-op) and `endNodeId` the node at `to`.
  Rejections: `invalid-thickness` (thickness, or height when given, not a finite number above
  0), `wall-too-short`, `walls-overlap` (collinear overlap with a wall), `split-too-short` (a
  crossing too close to a wall end), `split-cuts-opening` (the wall would reach into a door or
  window).
  `splitWall(wallId, at)` (`at` projected onto the wall; the original id keeps the
  half from node `a`; `createdId` is the new node), `removeWall(wallId)` (also deletes its
  openings, wall items and nodes left without walls), `removeNode(nodeId)` (degree 2 merges the
  two walls into one straight wall, keeping the first wall id; otherwise deletes the node and
  its walls), `mergeNodes(keep, drop)` (re-attaches the walls of `drop` to `keep`; walls that
  would loop are deleted; of duplicate walls the one with more openings + wall items survives,
  then the smaller id), `dropNode(nodeId, { node } | { wall, at })` (moves a node onto a node or
  a wall point, T-junction, in one step; onto itself or its own wall is `invalid-target`),
  `pushPullWall(wallId, distance)` (moves a wall along its left normal, `+` = left of `a -> b`;
  per end a free end moves, a single neighbour along the normal slides, otherwise a connector wall
  copying thickness / height makes a square bump-out or recess; a connector below
  `MIN_WALL_LENGTH` is `wall-too-short`; `|distance| < GEOM_TOL` changes nothing).
  Openings / wall items are re-based, stay in place when an end moves, and are clamped into range
  on a wall that got shorter; a split never moves an opening (`split-cuts-opening`). Each is one
  undo step and re-syncs rooms (rooms keep their id and name where they overlap most) and the
  follow roofs over them. Rejections:
  `split-too-short`, `split-cuts-opening`, `merge-drops-opening`, `push-pull-cuts-opening`,
  `invalid-target`.
- Openings: an `Opening` has a `type` (`door-swing`, `door-double`, `door-sliding`,
  `door-folding`, `door-rolling`, `opening`, `window-casement`, `window-sliding`,
  `window-awning`, `window-fixed`), a `hinge` (`'a' | 'b'`, the wall end nearer the hinge), a
  `swing` (`'left' | 'right'` of the wall `a -> b`) and optional `leaves` and `split`; see
  [docs/xml-format.md](docs/xml-format.md) for which applies to which type. `openingParams(o)`
  lists the parameters that shape `o` (an editor disables the other inputs), `openingLeaves(o)`
  the leaf count, `nextOrientation(o)` the next hinge / swing in a cycle (null when none
  applies) and `mirrorOrientation(o)` the same opening seen from the other wall direction.
  Commands:
  - `addOpening({ wall, preset, offset, ...fields })`: the preset gives size, sill, type, leaves
    and split; any field passed overrides it.
  - `updateOpening(id, patch)` changes any field but the id, `wall` included (`moveOpening` is
    the same command). A new `type` drops a stored `leaves` the type cannot take, back to the
    type's default, unless the patch sets `leaves` too.
  - `resizeOpening(id, { end, width })` moves the jamb at `end` and keeps the other.
  - `setOpeningDistance(id, { end, distance, from })` moves the opening so the clear distance
    from the jamb at `end` is `distance`: to the wall face or next opening (`from: 'face'`), or
    to the end node (`'axis'`); the width stays.
  - `applyOpeningPreset(id, preset)`: same id, wall and centre, size and type from the preset.
  - `removeOpening(id)`.

  Values an opening may not hold are `invalid-opening` (`validateOpeningValues(o)`,
  `validateOpeningParams(o)`; also in `fromProject`, a parse error in XML).
  `normalizeOpening(raw)` fills an older opening (no type, maybe `flip`).

- Items: `addItem(newItem)` (floor, wall or ceiling mount), `moveItem(id, patch)`,
  `removeItem(id)`. `addOpening` / `addItem` expose `createdId`.
- Columns and site: `addColumn({ x, y, shape, width, depth?, rotation?, height? })` (exposes
  `createdId`), `moveColumn(id, patch)`, `removeColumn(id)`; columns do not touch rooms; sizes
  not above 0 or above the limit, or a `height` not above 0, are `column-size`.
  `setSite(points | null)` sets the ground outline (stored counter-clockwise; fewer than 3 points
  or a non-finite coordinate is `site-invalid`; `null` clears).
- Finishes and names: `setWallFinish(wallId, side, finish)`, `setRoomFinish(roomId, finish)`,
  `renameRoom(roomId, name)`.

### Stairs

A floor holds `stairs`: a bay (`x`, `y`, `width`, `depth`, `rotation`) plus `type`
(`'straight' | 'L' | 'U' | 'spiral'`), `turn` (`'landing' | 'winder'`), `hand` and `flightWidth`.
A stair links its floor to the floor above; the slab and room floors above get an opening.

- Commands: `addStair({ x, y, width, depth, type?, turn?, hand?, flightWidth?, rotation? })`
  (`createdId`; defaults `type: 'U'`, `turn: 'landing'`, `hand: 'right'`, `flightWidth: 0.9`,
  `rotation: 0`), `updateStair(id, patch)` and `removeStair(id)`. A non-finite position or
  rotation, an unknown type / turn / hand, a non-positive size (`flightWidth` too, for every
  type) or a flight wider than the bay (wider than half the bay for U) by more than
  `FLIGHT_WIDTH_TOL` (1e-4 m, so 4-decimal XML reloads) is `invalid-stair`; `fromProject` and
  `fromXML` reject such a stair too. `updateStair` ignores patch keys whose value is `undefined`.
- Parameters by type: `stairParams(type)` lists the parameters that shape a stair of that type
  (`straight`: `hand`, `flightWidth`; `L` / `U`: `turn`, `hand`, `flightWidth`; `spiral`: `hand`),
  so an editor can disable the other inputs.
- Layout: `layoutStair(stair, rise)` returns risers, riser height, tread depth, step and landing
  polygons, the walking line, `opening` (the outline) and `bay`, or `{ ok: false }` when the
  flights do not fit; `stairRise` and `stairBay` are helpers. `stairOutline(stair, rise)` is the
  stair's one exact outline: the tight rectangle around its steps and landings (the diameter
  square for a spiral; the bay when the layout is not ok). The plan draws, selects, hit-tests and
  snaps it, `stair-overlaps-wall` checks it and it is the slab opening on the floor above. Warnings `stair-does-not-fit`, `stair-no-floor-above` and
  `stair-overlaps-wall` come from `validateLayout()`.
- 3D: `scene.getStairMesh(id, floorId?)` (`h3xKind: 'stair'`); a handrail is part of the stair.
- Plan: `new StairTool({ type, turn, hand, flightWidth })` drags a bay and adds an axis-aligned
  stair (rotation 0; rotate it afterwards with `updateStair`). Bay corners snap to wall-face
  vertices with `snapBayCorner(p, floor, opts)` (grid only when `align` is off);
  `SelectEditTool` selects, drags (outline corners snap to wall faces), nudges and deletes stairs;
  the frame drawn around a stair is its outline (class `h3x-plan-stair-outline`); the `stairLabels` option (default
  `{ up: 'UP', down: 'DN' }`) sets the walking-line labels.

### Irregular lots and roofs

Lots do not have to be rectangles. Slab outlines, wall joins and roof outlines use a miter limit
(4 times the offset), so an acute corner is bevelled instead of growing a spike;
`floorOutline(floor, roomIds?)` returns the outer wall faces of the union of rooms, with
courtyards as hole rings. A wall can be low (a
parapet): give it a `height` below the storey height; it still bounds rooms.

A floor holds `roofs`. A roof is either **follow** (`follow: true`, outline from the walls of
`rooms`, tracking wall edits) or **independent** (`points`, optional `holes`, one `edges` spec
per outline edge). Each edge is `{ kind: 'gable' }` or
`{ kind: 'slope', pitch, breakHeight?, upperPitch? }` (degrees; a break height gives a two-pitch
mansard / gambrel slope). Lengths are meters, pitch is in degrees. The roof underside bears on the
wall tops (`floor.elevation + wallHeight + base`); `overhang` (default 0.5) extends the eaves and
`gableOverhang` (default 0.3) the rakes. `kind: 'flat'` gives a slab with an optional `parapet`.
`material` is `tile`, `metal`, `concrete`, `glass` or `polycarbonate`; `supports: 'posts'` adds
steel posts under a light roof. See [docs/xml-format.md](docs/xml-format.md) for every field.

- Presets: `ROOF_PRESETS` (`thai`, `japanese`, `metal`, `traditional`, `gable`, `hip`, `shed`,
  `mansard`, `gambrel`, `flat`, `glass-frame`, `poly-frame`) give initial values only; every value
  stays editable. `presetEdges(id, ring)` and `presetWallEdges(id, ring)` return the edge specs a
  preset gives to an outline.
- Commands: `addRoof({ preset?, rooms?, points?, ...fields })` (`createdId`; follow mode unless
  `points` are given), `updateRoof(id, patch)` (alias `setRoofParams`; `null` removes an optional
  field such as `supports`; `follow` cannot change there),
  `setRoofEdge(id, { index, hole? } | { wallId }, edge)`, `detachRoof(id)` (turns a follow roof
  independent; extra disjoint outlines become new roofs, listed in the command's `newIds`),
  `fitRoofToWalls(id, rooms?)` and `removeRoof(id)`. Bad input is `invalid-roof`
  (`validateRoofParams`); `fromProject` and `fromXML` reject such a roof too.
- Geometry: `roofGeometry(roof, floor)` returns `{ ok, bodies }` with every face (polygons in 3D),
  the ridge / hip / valley / eave / rake lines, the overhang outline, posts and parapets;
  `roofFaceArea(face)` gives a face's area and `gableProfile(floor, wallId)` the top profile of a
  gable wall. A roof the algorithm cannot build is drawn flat and reported.
- Warnings from `validateLayout()`: `roof-invalid-outline`, `roof-no-walls` and
  `roof-build-failed` (see [docs/validation.md](docs/validation.md)).
- 3D: roofs are built per floor (`h3xKind: 'roof'`, meshes `h3x-roof-<id>`, plus `-frame` bars on
  light roofs and `-posts`); `scene.getRoofMeshes(id, floorId?)` lists them and
  `viewer.setRoofsVisible(visible)` shows or hides all roofs. Gable walls are raised to the roof
  underside.
- Plan: roofs are drawn above the walls (overhang outline dashed, ridge / hip / valley lines,
  downhill arrows with pitch, a light hatch for glass / polycarbonate, posts), hit-tested on their
  real outline, and `plan.setRoofsVisible(visible)` toggles them. `new RoofTool({ preset?, mode?
})` adds a roof: `'follow'` (default) on a click inside a room (`roof-no-room` outside any),
  `'draw'` by clicking a polygon. `SelectEditTool` edits a selected roof: drag a vertex (a follow
  roof detaches first and fires `roofdetached` with `{ roofId, newIds }`), click an edge to fire
  `roofEdgeRequest` with `{ roofId, index, hole?, wallId?, current, at }` (the editor shows its
  own input and runs `setRoofEdge`), drag an independent roof to move it, **Delete** removes it.
  Drawing walls and roofs snaps to site vertices and site edges.

### Validation and issue codes

Validators return `Issue { code, ids, message }`. Layout edits are never blocked by furniture:
issues on items or openings that a layout change causes are flagged by `validatePlacements()`
instead. Only entities touched by a change can block it.

| Code                               | Meaning                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `wall-too-short`                   | wall shorter than `MIN_WALL_LENGTH` (0.3 m)                                                                               |
| `walls-cross`                      | two walls that do not share a node intersect                                                                              |
| `room-degenerate`                  | room outline not simple, flipped, a hole crossing it or overlapping another hole, or net inner area below `MIN_ROOM_AREA` |
| `column-size`                      | column width or depth not above 0 or above 2 m, or height (when set) not above 0                                          |
| `columns-overlap`                  | two columns overlap (reported only)                                                                                       |
| `site-not-simple`                  | site outline self-intersects (reported only)                                                                              |
| `invalid-roof`                     | a roof has a bad kind, material, preset, pitch, size, outline or edge spec                                                |
| `roof-invalid-outline`             | independent roof outline not simple, or a hole outside / crossing (reported only)                                         |
| `roof-no-walls`                    | follow roof whose rooms give no outline (reported only)                                                                   |
| `roof-build-failed`                | roof geometry could not be built; drawn flat (reported only)                                                              |
| `opening-out-of-wall`              | opening does not fit in its wall's usable range                                                                           |
| `opening-overlap`                  | two openings on one wall overlap                                                                                          |
| `opening-too-tall`                 | sill + height above the wall height                                                                                       |
| `opening-hits-column`              | an opening's cut overlaps a column                                                                                        |
| `opening-swing-blocked`            | a leaf cannot move clear of a wall, column, stair or another leaf (a warning, never blocks)                               |
| `invalid-opening`                  | an opening value outside what its type allows (type, hinge, swing, leaves, split, sizes, sill)                            |
| `wall-item-out-of-range`           | wall item outside its wall's usable range or height                                                                       |
| `wall-item-on-opening`             | wall item covers an opening                                                                                               |
| `outside-room`                     | floor / ceiling item not fully inside a room                                                                              |
| `hits-wall`                        | floor item overlaps a wall                                                                                                |
| `hits-item`                        | floor item overlaps another floor item (`layer: 'covering'` presets, like rugs, are exempt)                               |
| `invalid-number`                   | a command produced NaN or Infinity                                                                                        |
| `unknown-preset`, `mount-mismatch` | preset missing or wrong mount for the command                                                                             |
| `not-found`                        | referenced id does not exist                                                                                              |
| `duplicate-id`                     | a create command was run twice                                                                                            |
| `walls-overlap`                    | `addWall` would overlap an existing wall collinearly                                                                      |
| `invalid-thickness`                | `addWall` thickness, or height when given, not a finite number above 0                                                    |
| `invalid-target`                   | `mergeNodes` / `dropNode` onto the node itself or one of its own walls                                                    |
| `site-invalid`                     | `setSite` with fewer than 3 points or a non-finite coordinate                                                             |
| `split-too-short`                  | a split would leave a wall part below `MIN_WALL_LENGTH`                                                                   |
| `push-pull-cuts-opening`           | a slid neighbour wall gets too short for an opening / wall item on it                                                     |
| `split-cuts-opening`               | a new wall or split would reach into an opening, or a wall item cannot fit in its half                                    |
| `invalid-opening`                  | opening width not above 0                                                                                                 |
| `merge-drops-opening`              | removing a node would merge walls into one too short for its openings / wall items                                        |
| `no-floor`, `bad-reference`        | invalid project passed to `fromProject`                                                                                   |
| `room-open`                        | room walls do not form a closed loop (from room geometry helpers)                                                         |
| `non-finite-number`                | `projectToXML` was given a non-finite number                                                                              |

The usable range along a wall is shortened at each end by half the thickness of the thickest
other wall meeting there, so nothing sits inside a corner. An opening's range ends where the
wall's clear length stops (the drawn outline of a meeting wall), and at least
`OPENING_END_MARGIN` from the node; `openingClearances(floor, opening)` (`OpeningClearances`)
gives the clear distance from each jamb to that end or the next opening (`face`) and to the end
node (`axis`). `isWarningIssue(issue)` (codes in `WARNING_CODES`, today `opening-swing-blocked`)
tells a warning from a problem.
Standalone checks: `validateLayout(floor)`, `validatePlacements(floor, presets, above?)`,
`checkOpening(floor, opening)`, `checkItem(floor, item, presets)`. Details in
[docs/validation.md](docs/validation.md).

### Rooms

`detectRooms(floor)` finds the faces of the wall graph as `DetectedRoom { walls, nodes, holes }`
(used when a file has no `<room>` elements). A room is stored as its outer wall loop in
counter-clockwise order plus optional `holes` (wall loops, clockwise) for free-standing wall
boxes inside it, such as a light well. `roomPolygon(floor, room, 'center' | 'inner')` gives the
outer outline, `roomShape(floor, room, kind)` the outline and the hole outlines
(`{ outer, holes }`), and `roomArea(floor, room, kind)` the outer area minus the holes.
`polygonOverlapArea(a, b)` is the area two simple polygons share.

Structural commands re-sync rooms with the faces of the wall graph, keeping identity by overlap:
when a room is split, the bigger part keeps its id, name and finish and the smaller part gets a
new id, an empty name and the same floor finish; when rooms merge, the bigger one is kept and
the others are deleted. This runs over all rooms of the floor, so on the first structural edit
a room loaded from a file that is not a face of the wall graph is replaced: it is re-fitted to
the face it overlaps most, or deleted when it overlaps none.

Follow roofs never grow or shrink because rooms change. When a roofed room is split, the roof's
`rooms` gains the new part. When it merges with a room the roof does not cover, or one of its
walls is removed so that it opens, the roof becomes independent with the shape it had (several
bodies become several roofs), in the same undo step. The same happens when drawing or deleting
walls cuts out or absorbs a space too small to be a room. Moving walls still moves the roof.

### Quantities

`floorQuantities(floor, below?)` measures one floor for estimates, and `projectQuantities(project)`
does every floor in order and adds them up (`totals`).

- **Walls** (`WallQuantity`): `length` node to node, `grossArea` = length × height (one face),
  `openingArea` (only the part of each opening inside the wall), `netArea`, and `volume` from the
  joined outline × height less the openings, so corners are counted once. `faces.left` /
  `faces.right` (`WallFace`, sides of a → b) give each face's `length` along the joined outline,
  areas net of the openings, and `side`: `interior` when it looks into a room, else `exterior`.
- **Rooms** (`RoomQuantity`): `area` of the floor between the walls, holes excluded, and
  `perimeter` of the outlines between the walls (skirting, before doors).
- **Slab** (`SlabQuantity`): the rooms grown to the outer wall faces, as the 3D view draws it;
  `area` leaves out courtyards and the stairs of the floor `below` (`holeArea`), `volume` =
  area × slabThickness.
- **Openings** (`OpeningQuantity`): grouped by type, preset, width and height, with `count` and
  `area`, like a door and window schedule.
- **Items** (`ItemQuantity`): grouped by preset with `count` and `length`, the widths added up:
  running metres of kitchen counters and wall cabinets. Pass `presets` (`doc.presets`) to size
  them: `floorQuantities(floor, below, presets)`, `projectQuantities(project, presets)` (default
  the project's presets, then the built-in ones). `projectQuantities` also adds the rows up in
  `items`.
- **Roofs** (`RoofQuantity`): the true area of every face, overhangs included; vertical gable ends
  are left out.
- **Totals** (`QuantityTotals`): `wallLength`, `wallNetArea`, `wallVolume`, `floorArea`,
  `skirting`, `openingCount`, `openingArea`, `roofArea`, `slabArea`, `slabVolume`,
  `paintInterior`, `paintExterior`, `itemCount`.

`estimate(quantities, prices)` prices a floor or a project at unit prices in any one currency (no
defaults; a key left out is not estimated): `masonry` (wall volume, m³), `plaster` (both paint
areas, m²), `paintInterior`, `paintExterior`, `slab` (slab volume, m³), `flooring` and `ceiling`
(floor area, m²), `skirting` (m), `roof` (m²), and `openings` per set by preset, else by type
(`{ byPreset, byType }`). It returns `lines` (`quantity`, `unit`, `unitPrice`, `cost`; one per
opening group, merged across floors), `total`, and the opening groups left `unpriced`.

```ts
const { lines, total, unpriced } = estimate(projectQuantities(doc.project), {
  masonry: 1_200_000,
  flooring: 350_000,
  openings: { byType: { 'door-swing': 3_500_000 } },
});
```

### Catalog presets and files

Besides the host's `PresetResolver` and the built-in presets, a project can carry its own item
presets (`project.presets`, set with `setPreset` / `removePreset`) and embedded files
(`project.assets`, `addAsset` / `removeAsset`), saved with the project's XML. A preset's
`assets: { symbol?, model?, fit? }` names a top-view SVG symbol (front at the bottom) and a GLB
model, each a URL or `asset:<id>`; `resolveAssetUrl(project, ref)` gives what to load.
Resolution order: host, then project presets, then built-ins.

```ts
doc.execute(addAsset({ id: 'a1', mime: 'image/svg+xml', data: 'data:image/svg+xml;base64,...' }));
doc.execute(
  setPreset({
    id: 'my-sofa',
    mount: 'floor',
    footprint: { w: 2, d: 0.9, h: 0.8 },
    assets: { symbol: 'asset:a1', fit: 'uniform' },
  }),
);
const { embedded, failed } = await embedAssets(doc); // URL files of presets in use -> embedded
```

`embedAssets(doc, { fetch? })` copies every preset an item uses whose files are URLs into the
project, pointing at embedded copies, in one undo step; files that fail stay URLs and are listed.

### Resizable items

A preset with `resize: { min, max }` lets each item set its own width (`item.width`, along the
item's x; along the wall for wall items): `addItem({ ..., width })`, or
`resizeItem(id, { width, anchor? })` keeping the centre (default) or the `'start'` / `'end'` end.
Other widths are rejected (`invalid-item-width`). Built in: `kitchen-counter-01` (0.6–6 m),
`kitchen-wall-cabinet-01` (wall cabinet at 1.5 m, 0.3–6 m) and `wardrobe-01` (0.6–4 m), with a
door front per ~0.6 m module. L- and U-shaped kitchens are pieces placed end to end.

### XML

`projectFromXML(xml)` and `projectToXML(project, { pretty? })` convert between XML and plain
`Project` data. Parse problems throw `H3xParseError` (with `element` / `attribute`), newer
format versions throw `H3xVersionError`. A file without a `<floor>` is rejected. Numbers are
written with at most 4 decimals (`XML_DECIMALS`); characters XML 1.0 forbids are written as
U+FFFD.

### Geometry helpers

`obbCorners(obb)` and `wallOBB(a, b, thickness)` work with oriented boxes (`OBB`).
One plan outline per kind, shared by the plan (drawing, selection, hit-testing) and the
validators (overlap and containment): `wallOutline(corners)` / `wallOutlines(floor)` (the mitred
outline as drawn), `columnShape(column)` / `columnPolygon(column)`, `itemFootprint(item, floor,
presets)`, `openingSpan(opening)` and `stairOutline(stair, rise)`; `convexOverlap(a, b)` and
`circleOverlapArea(a, b)` are the overlap tests (touching is not overlap).
`openingGeometry(floor, opening)` is the one shape of an opening, used by the plan symbol, its
hit area, the 3D parts and the checks: the `cut` through the wall, frame / leaf / glass pieces
closed and open, and the swept areas of its leaves (null without its wall); `openingHit(g, p,
reach)` and `pieceOutline(piece)` work on it. `resolvePlacement(floor, request)` places an
opening near a point, independent of any view: it picks the host wall within `reach`, snaps the
centre (wall ends, middle, other openings' jambs, free gaps, grid; `free` turns snapping off),
clamps it into range, keeps the space a door opened into when it moves to another wall, and
returns `{ wall, offset, hinge, swing, guides, issues }`.
`createId()` makes 10-character nanoid ids.

## h3x/three

`h3x/three` renders an `H3xDocument` with three.js: extruded walls with door and window
cut-outs, mitered corners, floors and an orbit viewer with an axis gizmo. `three` is a peer
dependency, so install it next to h3x (`h3x/core` and the package root do not need it):

```sh
pnpm add h3x three
```

```ts
import { H3xDocument } from 'h3x/core';
import { H3xScene, H3xViewer } from 'h3x/three';

const doc = H3xDocument.fromXML(xml);
const scene = new H3xScene(doc); // meshes follow every document change
const viewer = new H3xViewer(document.getElementById('app')!, scene);
viewer.fitToContent();

viewer.setProjection('orthographic');
viewer.viewFromAxis('y'); // top view
```

- **Coordinates.** Plan `(x, y)` at elevation `e` maps to world `(x, e + v, -y)`, where `v` is the
  height. A plan rotation (CCW seen from above) becomes `object.rotation.y`. A top-down view is
  therefore not mirrored.
- **Finishes and materials.** Walls get one material per side plus trim; floors use the room
  finish. A finish value starting with `#` is used as a literal colour (`#c8a77e`); other ids
  go through the optional `resolveFinish` callback of `H3xScene` / `MaterialLibrary`.
  Defaults: wall `#f2efe9`, floor `#c8b49a`, trim `#e2ddd5`.
- **Render on demand.** There is no animation loop. The viewer renders after document changes,
  camera moves and resizes; call `viewer.requestRender()` after changing anything yourself, and
  `viewer.dispose()` / `scene.dispose()` when done.
- **Floors and view modes.** h3x manages one group per floor (`h3x-floor-<id>`, lowest floor
  first, `userData.h3xFloorId` set) holding its `h3x-walls`, `h3x-floors`, `h3x-joins` and
  `h3x-columns` groups and a slab mesh (`h3xKind: 'slab'`, thickness from `slabThickness`).
  `scene.setViewMode('active' | 'cutaway' | 'all')` shows the active floor only, the active floor
  with the ones below it, or the whole house (default `'all'`); read it with `scene.viewMode`.
  `getWallMesh(id, floorId?)`, `getFloorMesh(id, floorId?)` and `getSlabMesh(floorId?)` default
  to the active floor; `buildSlabGeometry` is exported too.
- **Doors and windows.** Each opening gets frame, leaf and glass meshes (those its type has,
  named `h3x-opening-<id>-<part>`, in the floor's `h3x-openings` group) built from
  `openingGeometry` by `buildOpeningParts(floor, geometry)`, plus an invisible `pick`
  box over the cut that rays still hit. `scene.getOpeningMeshes(id, floorId?)` returns them in
  `OPENING_PARTS` order (`frame`, `leaf`, `glass`, `pick`). Materials: `openingFrame()`,
  `openingLeaf()`, `openingGlass()` (translucent) and `pick()` on `MaterialLibrary`.
- **Furniture and fixtures.** Each item is built from its preset's solids (`itemSolids(item, floor,
presets)` in the core: boxes and cylinders inside the footprint, floor items from the floor,
  wall items from their elevation, ceiling items hanging from the wall height). The floor's
  `h3x-items` group holds one mesh per material role the item uses, named
  `h3x-item-<id>-<role>`; `scene.getItemMeshes(id, floorId?)` returns them in `ITEM_ROLES` order
  (`wood`, `fabric`, `porcelain`, `metal`, `plastic`, `light`). Materials come from
  `MaterialLibrary.item(role)`; the light role glows and casts no shadow. A preset without a
  symbol is drawn as one box of its size.
- **GLB models.** When an item's preset names a model (`assets.model`, a URL or `asset:<id>`),
  the scene loads it once per URL (`new H3xScene(doc, { loadModel? })`, default `loadGlb`), shows
  the procedural meshes meanwhile, then draws a copy fitted to the item's box
  (`h3x-item-<id>-model`; glTF convention: +Y up, front +Z; `fit` stretch or uniform). Its meshes
  carry the item's `userData` and are what `getItemMeshes` returns. A model that fails keeps the
  procedural item and is reported once per preset through `scene.onAssetError(({ preset, ref,
error }) => ...)`. `measureModel(urlOrBytes)` gives `{ w, d, h }` to propose an uploaded
  model's footprint; `fitModel` and `itemBox` (core) are exported too.
- **Editing doors and windows in 3D.** `new H3xViewer(el, scene, { editing: true })` lets the
  pointer select, place and drag openings of the active floor (default off: the pointer only
  orbits). Presses on other floors or on anything else orbit as usual, and the orbit is
  suspended only while an opening or a handle is being dragged. Placement and drags use the
  plan's rules (`resolvePlacement`, validation), so a rejected edit leaves the document unchanged;
  each gesture is one undo step. Esc clears the selection or cancels a drag, Delete removes the
  selected opening.

  ```ts
  const viewer = new H3xViewer(el, scene, { editing: true });
  viewer.on('selectionchange', (sel) => console.log(sel)); // { kind: 'opening', id } | null
  viewer.on('issues', (issues) => showReasons(issues)); // reasons of a rejected edit; [] clears
  viewer.select({ kind: 'opening', id }); // or null; no event if nothing changes
  viewer.setPlacement({ preset: 'door-single-01' }); // a press on a wall places; null to select
  scene.document; // the H3xDocument being edited
  ```

  To share the selection with a plan, forward each side's `selectionchange` to the other after
  comparing ids, so the change is not echoed back.

- **Picking.** Meshes carry
  `userData = { h3xKind: 'wall' | 'room' | 'join' | 'column' | 'slab' | 'opening' | 'item', h3xId,
h3xFloorId }`.
  Ids can repeat across floors, so picking must read `h3xFloorId` as well as `h3xId`; both sit on
  the mesh itself, no parent walk needed. A `join` mesh closes the top of a T or X junction (or the
  slot of a very acute corner); its `h3xId` is the node id. A `slab` mesh's `h3xId` is the floor id.
  Mesh objects keep their identity across document changes: only their geometry and materials are
  swapped, so references from `getWallMesh` / `getFloorMesh` stay valid.
- **Extra objects.** `scene.root` is the extension point: children you add to it (helpers,
  furniture, markers) survive rebuilds. h3x only manages its own `h3x-floor-<id>` groups and
  the site line.
- **Ownership.** One `H3xScene` attaches to one `H3xViewer` (the viewer adds `scene.root` to its
  own three.js scene). `scene.dispose()` disposes the materials it created, but a
  `MaterialLibrary` you pass in through `materials` stays yours to dispose. `dispose()` can be
  called more than once.

Try it with the example page, a 4 x 16 m tube house (`examples/layouts/nha-ong-4x16.h3x`):

```sh
pnpm dev   # http://localhost:5173
```

## h3x/plan

`h3x/plan` draws an `H3xDocument` as an SVG plan you can pan, zoom, select in and edit: drag
nodes and walls, nudge with the keyboard, draw walls, site outlines and columns, and ask for a
typed wall length. It does not need `three`, only a DOM (`h3x/core` and the package root stay
DOM-free).

```ts
import { H3xDocument } from 'h3x/core';
import { H3xScene, H3xViewer } from 'h3x/three';
import { H3xPlan } from 'h3x/plan';

const doc = H3xDocument.fromXML(xml);
const plan = new H3xPlan(document.getElementById('plan')!, doc);
const viewer = new H3xViewer(document.getElementById('view3d')!, new H3xScene(doc));
plan.fitToContent();
viewer.fitToContent();

plan.on('selectionchange', (sel) => console.log(sel)); // { kind: 'wall', id: 'w1' } | null
```

Dragging a wall in the plan edits `doc`, so the 3D view follows, and `doc.undo()` reverts it in
both views.

- **View.** `plan.view` (a copy of `{ cx, cy, scale, width, height }`, `scale` in px per meter),
  `plan.setView({ cx?, cy?, scale? })`, `plan.fitToContent(paddingPx?)`,
  `plan.planToScreen(p)` and `plan.screenToPlan(p)`. Dragging empty space pans, the wheel zooms
  around the cursor, and two fingers pinch and pan. The view follows its container's size. The
  svg sets `touch-action: none` so touch gestures reach the plan instead of scrolling the page.
- **Selection.** `plan.selection` is `{ kind, id } | null` (`kind`: `'node'`, `'wall'`,
  `'room'`, `'opening'`, `'item'`, `'column'` or `'site'`); `plan.select(sel)` sets it (an
  unknown id selects nothing). Clicking selects nodes, walls, columns and the site outline.
  `plan.getElement(kind, id)` returns the entity's `<g>`.
- **Multiple selection.** `plan.selectionSet` lists every selected entity, the primary one
  (`plan.selection`) first. `plan.selectMany(list)`, `plan.toggleSelection(sel)` and
  `plan.selectInRect(a, b, { mode?, add? })` (plan corners; `'inside'` takes the walls, openings,
  columns, stairs, items and visible roofs wholly inside, `'touching'` those with any part in it)
  change it. `plan.transformSelection(transform)` runs `transformObjects` on it (one undo step;
  a rejection is flashed), `plan.selectionCenter()` gives the centre of its bounding box (for
  turning or mirroring in place), and `plan.deleteSelection()` removes all of it
  (`removeObjects`). `selectionchange` fires whenever the set changes, with the primary one.
- **Clipboard.** `plan.copySelection()` copies the selection into `plan.clipboard` (settable, kept
  across floor switches); `plan.paste(at?)` pastes it centred on `at` (the move snaps to the
  grid) or, without `at`, where it was copied (e.g. right above it on another floor) and selects
  the copy; `plan.duplicateSelection(delta?)` pastes a copy 1 m right and up by default without
  touching the clipboard; `plan.arraySelection(count, delta)` runs `arrayObjects`. Each is one
  undo step and a rejection is flashed.
- **Lock and align.** `plan.lockSelection(locked)` runs `setLocked` on the selection (locked
  entities carry the `<prefix>-locked` class and stay selectable); `plan.alignSelection(edge)`
  runs `alignObjects` on a selection of two or more.
- **Events.** `plan.on(type, fn)` returns an unsubscribe function.
  - `selectionchange` receives the new primary `Selection | null`, only when the selection
    (or the multiple selection) changes.
  - `lengthEditRequest` receives `{ wallId, length, anchor, anchorRect }` when the user
    double-clicks a wall's dimension label. `length` is in meters, `anchor` is the end the
    plan suggests keeping fixed, and `anchorRect` is the label's rect in px, so you can place
    an input over it.
  - `segmentLengthRequest` receives `{ from, direction, length }` when a drawing tool starts a
    wall segment (see the tools below).
  - `issues` receives `{ rejected, standing }`. `rejected` holds the issues of the last
    rejected edit (flashed for 600 ms, then cleared with another event). `standing` holds the
    layout and placement issues of the document as it is now.
  - `openingDistanceRequest` receives `{ openingId, end, from: 'face', distance, at }` when the
    user clicks a clear distance of the selected opening (`at`: the label centre in px). Answer
    with `plan.setOpeningDistance(openingId, { end, distance, from? })`, which runs
    `setOpeningDistance` (`from` defaults to `'face'`), returns `{ ok: true }` or
    `{ ok: false, issues }` and flashes a rejection.
  - `openingEditRequest` receives `{ openingId, at }` when the user double-clicks an opening, so
    the editor can show its type and parameter inputs.
- **The library ships no inputs; the editor attaches them.** The plan never creates a text
  field. On `lengthEditRequest` your editor shows its own input, then calls
  `plan.setWallLength(wallId, length, { anchor? })`. That runs `setWallLength` through
  `doc.tryExecute`, returns `{ ok: true } | { ok: false, issues }` and flashes a rejection.
  Without `anchor` the plan picks one with `pickAnchor(floor, wallId)`: the end with more walls
  attached stays, and on a tie node `a` stays. The `anchor` suggested in `lengthEditRequest`
  uses `pickAnchor(floor, wallId, near)` with the double-click point, so there a tie keeps the
  end farther from the double-click. `pickAnchor` is exported. `plan.reportRejected(issues)`
  flashes issues from your own edits.
- **Tools.** `plan.setTool(tool | null)` swaps the active tool (the old one is deactivated
  first); `plan.tool` is the current one. The default is `new SelectEditTool()`; `tool: null`
  leaves a plan that only pans and zooms. A `Tool` implements `activate(ctx)`, `deactivate()`
  and optionally `onPointerDown / Move / Up`, `onDoubleClick` and `onKeyDown`, which receive
  plan and screen coordinates and the hit target. `SelectEditTool` supports:
  - click a node, wall, column or the site outline to select it, click empty space to clear;
  - **Shift** / **Ctrl** + click adds an entity to the selection or removes it; **Shift** + drag
    on empty space draws a selection box (left to right: what is wholly inside, right to left:
    what it touches) added to the selection. A plain drag on empty space still pans;
  - drag any member of a multiple selection to move all of it (snapped to the grid, **Alt** for
    none; one undo step); arrow keys nudge all of it, **Delete** removes all of it;
  - **Ctrl** + **C** copies the selection, **Ctrl** + **V** pastes it centred on the pointer,
    **Ctrl** + **Shift** + **V** pastes it in place, **Ctrl** + **D** duplicates it 1 m away
    (**Cmd** on macOS);
  - drag a node, or a wall (it moves along its normal). A drag snaps to a 5 cm grid and to
    alignment with other nodes (guide lines are drawn); hold **Alt** to disable snapping. The
    whole drag is one undo step;
  - **Esc** during a drag cancels it with no undo or redo trace (`doc.cancelCoalesce`); with no
    drag it clears the selection;
  - arrow keys nudge the selected node or wall by 1 cm, **Shift** + arrow by 10 cm (up is +y);
  - double-click a dimension label to request a length edit;
  - double-click a wall to insert a point (`splitWall`); a node dropped onto a node or wall joins
    it (`mergeNodes` / `dropNode`);
  - **Delete** / **Backspace** removes the selected node (`removeNode`), wall (`removeWall`),
    column (`removeColumn`) or site outline (`setSite(null)`);
  - **Shift** + drag a wall pushes / pulls it (`pushPullWall`), growing a bump-out or recess;
  - drag a column to move it (`moveColumn`);
  - drag an item to move it (`moveItem`): floor and ceiling items follow the snapped pointer,
    wall items slide along their wall within its usable range; an invalid spot leaves it at the
    last valid one. **Space** turns a selected floor / ceiling item by 90°, arrow keys nudge it;
  - drag a door or window along its wall or onto another wall within reach (same snaps as
    `OpeningTool`, **Alt** for none); drag a jamb handle to resize it (the other jamb stays; it
    snaps to the clear-distance end and to a 5 cm width). An invalid spot leaves the opening at
    the last valid one, shows a red ghost and flashes the reason. Each drag is one undo step,
    and dragging back leaves none. Arrow keys nudge it along its wall (1 cm, **Shift** 10 cm),
    **Space** cycles its hinge / swing, a click on a clear-distance label fires
    `openingDistanceRequest`, a double-click fires `openingEditRequest`. An opening standing
    wholly beyond its wall is drawn as a red box so it can still be selected and dragged back.

  Drawing tools, activated with `plan.setTool(...)`:

  - `new DrawWallTool({ thickness?, height? })` (defaults 0.2 m and the floor's wall height):
    click to set the start, every further click commits a wall (`addWall`, one undo step) and
    continues from its end. A click on the chain's start, a node or a wall ends the chain, as do
    double-click and **Enter**; **Esc** drops the preview (committed walls stay); **Backspace**
    undoes the last click; **Alt** disables snapping; **Shift** keeps the segment horizontal or
    vertical (its length on the grid or aligned to a node). `DrawSiteTool` and `RoofTool` take
    **Shift** the same way.
    `reference: 'left' | 'right'` (default `'center'`; `setOptions({ reference })` switches it and
    ends the chain) draws a wall face instead of the centre line: the clicks are the face left /
    right of the drawing direction and the wall stands on the other side. The first wall is
    offset by half the thickness; each further click moves the shared node to where the two
    offset centre lines meet (one undo step), and a click on the first face point closes the
    outline the same way. Face points do not snap onto nodes or walls.

  Drawing snaps (`snapDraw`, reach 8 px), in order: a node; a wall's midpoint; the foot of the
  perpendicular from the segment start onto a wall; the nearest point of a wall centre line; a
  site corner, then edge; a wall's extension line past either end (distance on the grid);
  alignment with nodes; the 45° lock from the segment start; the grid. Midpoint and
  perpendicular are skipped closer than `MIN_WALL_LENGTH` to a wall end. Each result may carry
  `marks` (`midpoint`, `perpendicular`, `extension`, `ray`) that the overlay draws as a small
  glyph and the line it locks onto (classes `<prefix>-snap-mark` and `<prefix>-guide`).
  - `new DrawSiteTool()`: click the vertices of the site outline; a click on the first vertex,
    **Enter** or double-click closes it (`setSite`); **Esc** cancels.
  - `new ColumnTool({ shape?, width?, depth? })` (`'square'` 0.3 m by default): one click places a
    column (`addColumn`) and selects it.
  - `new MeasureTool({ onChange? })`: measures without editing. Each click adds a point (drawing
    snaps; **Shift** ortho, **Alt** none); the preview shows the segment length and the running
    total; a click on the first point closes it and shows the area. `tool.measurement` is
    `{ points, length, area, closed }`. **Backspace** drops the last point, **Esc** starts over.
  - `new OpeningTool({ preset })`: a ghost of the preset follows the pointer onto the nearest wall
    within reach, snapped by `resolvePlacement` (ticks show the snap), red where it cannot go. A
    click places it (`addOpening`, one undo step) and selects it; on an invalid spot or with no
    wall in reach (`placement-no-host`) nothing is added and the reason is flashed. The side of
    the wall the pointer is on is the side it opens to; **Space** cycles hinge / swing, **Alt**
    turns snapping off, **Esc** clears the ghost. `setOptions({ preset })` switches the preset.
  - `new ItemTool({ preset, rotation?, elevation? })`: places furniture and fixtures from an item
    preset (`ITEM_PRESETS` or the host's). Floor and ceiling items follow the snapped pointer and
    **Space** turns them by 90°; wall items stand against the face of the nearest wall in reach,
    on the pointer's side, kept in the wall's usable range, at `elevation` (default the preset's).
    The ghost shows the item's symbol (its preset's SVG file when it has one), red where it would be rejected; a click places it
    (`addItem`, one undo step) and selects it. **Alt** turns snapping off, **Esc** clears the
    ghost; `setOptions({ preset?, rotation?, elevation? })` switches it.

  `DrawWallTool` fires `segmentLengthRequest` (`{ from, direction, length }`) whenever a new
  segment starts. The editor shows its own input, then calls
  `plan.setPendingSegmentLength(length, angle?)`, which commits a wall of exactly that length
  along the preview direction, or at `angle` degrees counter-clockwise from +x, and returns
  `false` when nothing is pending, `length` is not a finite number above 0 or `angle` is not
  finite. The example's input takes `5` or `5<90`.

  Length labels show on the selected wall, on the walls of a selected or dragged node, and,
  with nothing selected, on walls that border fewer than two rooms.

- **Interrupted gestures.** If the document changes under a drag for any reason other than the
  tool's own steps (undo, redo, a load, another editor's command), the drag ends where it is
  and the rest of that press is ignored. Known limitation: an external `doc.endCoalesce()` in
  the middle of a drag cannot be detected, because it emits no event, so the drag's next steps
  start a new undo step.
- **Options.** `new H3xPlan(container, doc, { grid?, snap?: { grid?, align? }, classPrefix?,
presets?, tool?, stairLabels? })`. Defaults: grid shown, `snap` 0.05 m with alignment on,
  prefix `h3x-plan`, `presets` taken from the document, `stairLabels` `{ up: 'UP', down: 'DN' }`.
- **Styling.** The plan injects a stylesheet scoped under the root class (`h3x-plan`, or your
  `classPrefix`); override it with more specific rules. Every entity is a `<g>` with class
  `h3x-plan-<kind>` (`node`, `wall`, `room`, `opening`, `item`, `column`, `site`) and
  attributes `data-h3x-kind` and `data-h3x-id`. Junction fills carry `data-h3x-node` (class `h3x-plan-join`) and dimension
  labels `data-h3x-wall` (class `h3x-plan-dimension`). State classes on entity elements:
  `h3x-plan-selected`, `h3x-plan-invalid` (the entity is in a blocking standing issue),
  `h3x-plan-warning` (only in warnings, `isWarningIssue`; drawn amber) and
  `h3x-plan-rejected` (flashed after a rejected edit). An opening symbol has `-opening-gap`,
  `-opening-lines` (frame and leaves) and `-opening-arc` paths; `paintOpening(geometry)` gives
  their path data. The selected opening shows `h3x-plan-opening-handle` squares at its jambs and
  `h3x-plan-opening-distance` labels (also `-dimension`, with `data-h3x-end`). A placement ghost
  is `h3x-plan-ghost` (plus `-ghost-free` with no wall in reach, `-invalid` when red); snap ticks
  are `h3x-plan-ghost-guide` lines, in `h3x-plan-ghost-guides` when shown without a ghost.
- **Ownership.** One plan per container: it appends its own `<svg>` (`plan.svg`) and removes it
  on `dispose()`, which also drops the document subscription and listeners and can be called
  more than once. It does not dispose the document.

In 3D, columns, the site outline (a line loop on the ground around the house) and floors with
holes (inner light wells) are rendered too. Columns and `<site>` are stored as their own XML
elements; see [docs/xml-format.md](docs/xml-format.md).

The plan shows the active floor, with the floor below drawn faded underneath. Switching the
active floor commits an in-progress drag as it stands (one undo step), resets the current tool
(a wall chain ends, keeping the walls already placed; an unfinished site outline is dropped),
clears the selection and redraws.

The example page shows the plan and the 3D view side by side on one document, with a throwaway
toolbar (select, draw wall, draw site, columns, stair, doors and windows with a preset picker,
clear, sample houses), controls for the selected stair (type, turn, hand, flight width, rotate
90°) and for the selected door or window (type, width, height, sill, hinge, swing, leaves,
split; inputs a type does not use are disabled), demo inputs wired to `lengthEditRequest`,
`segmentLengthRequest` and `openingDistanceRequest`, rejection reasons in the status line, and a
floor bar (floor picker, add above / below,
remove, wall height, slab thickness, ground elevation and view mode). It opens a sample
three-storey townhouse with a basement (`examples/layouts/townhouse-3f.xml`) (`pnpm dev`). A second
sample, a four-storey townhouse on a trapezoid lot (`examples/layouts/townhouse-trapezoid.xml`),
has a terrace with 1.1 m parapets, a stair housing with a metal roof and a glass roof on posts
over part of the terrace; the toolbar has a roof tool with preset and mode pickers and a roofs
visibility toggle.

### Elevations

`elevation(project, view, { presets? })` (core) computes an elevation of the whole model:
`view` is `{ facing: 'north' | 'south' | 'east' | 'west' }` (the facade facing that way, from
`meta.north`) or `{ line: [a, b] }` (the building seen from the left of a plan line). It returns
the visible faces of walls, slabs, columns, roofs, openings (with frame and leaf lines), stairs and
items in draw order (`ElevationFace`: polygon in metres, x to the right, y up), the axes seen
end-on, the floor levels (plus the roof top) and the ground line. Faces below the ground floor
are left out.

`exportElevationSvg(doc, { view, scale, paper, orientation?, title?, titleLabels?, axes?,
levels? })` (plan) draws it on a sheet like `exportPlanSvg`: line widths by distance, the ground
line, level marks and axis bubbles, frame and title block. `exportPlanPng` and `printPlan` take
its result unchanged.

```ts
const sheet = exportElevationSvg(doc, { view: { facing: 'south' }, scale: 100, paper: 'A3' });
```

## Tolerance

All contact, containment and range checks use one tolerance, `GEOM_TOL` = 1e-3 m (1 mm).
Things that touch, sit flush or overlap by up to 1 mm are fine. This is well above the
rounding of 4-decimal XML, so a document that validates keeps validating after save and load.

## Clean-room note

This library is a clean-room implementation. No code from earlier, unrelated projects was
opened, copied, ported or paraphrased; only the general idea of an XML scene with one element
per object type carries over.

## Development

```sh
pnpm install
pnpm test        # run tests once (vitest)
pnpm test:watch  # watch mode
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint
pnpm format      # prettier --write
pnpm build       # vite library build to dist/
pnpm dev         # example page (examples/) with the sample layout
```

## Documentation

- [XML format](docs/xml-format.md): every element and attribute of `.h3x` v1, with an example.
- [Validation](docs/validation.md): issue codes, blocking vs reported-only, the tolerance contract.
- [Roadmap](docs/roadmap.md): milestones.
- [Contributing](CONTRIBUTING.md): setup, rules, how to add commands and validators.
- [Changelog](CHANGELOG.md).

## License

MIT
