export * from './constants';
export * from './types';
export * from './ids';
export * from './errors';

export { H3xDocument } from './document/H3xDocument';
export type {
  ActiveFloorEvent,
  ChangeEvent,
  Command,
  CommandContext,
  EntityChange,
  ExecuteOptions,
  Validator,
} from './document/H3xDocument';

export { moveNode, moveWall, setWallLength } from './commands/layout';
export { removeObjects, sequence, transformObjects } from './commands/transform';
export type { ObjectSet, Transform } from './commands/transform';
export {
  arrayObjects,
  clipboardCenter,
  clipboardIsEmpty,
  copyObjects,
  pasteObjects,
} from './commands/clipboard';
export type { Clipboard } from './commands/clipboard';
export { lockValidator, setLocked } from './commands/lock';
export { alignObjects } from './commands/align';
export type { AlignEdge } from './commands/align';
export {
  addWall,
  splitWall,
  removeWall,
  removeNode,
  mergeNodes,
  dropNode,
  pushPullWall,
} from './commands/structure';
export type { NewWall, WallEnd } from './topology/ops';
export {
  addOpening,
  updateOpening,
  moveOpening,
  resizeOpening,
  setOpeningDistance,
  applyOpeningPreset,
  removeOpening,
} from './commands/openings';
export { addItem, moveItem, resizeItem, removeItem } from './commands/objects';
export { addAsset, removeAsset, removePreset, setPreset } from './commands/assets';
export { ASSET_MIMES, ASSET_PREFIX, assetIdOf, resolveAssetUrl } from './assets/resolve';
export { embedAssets } from './assets/embed';
export { itemBox, itemSolids, type ItemBox, type ItemRole, type ItemSolid } from './items/solids';
export type { NewItem } from './commands/objects';
export {
  openingParams,
  openingLeaves,
  validateOpeningParams,
  validateOpeningValues,
  mirrorOrientation,
  nextOrientation,
} from './openings/params';
export { openingGeometry, openingHit, pieceOutline } from './openings/geometry';
export type { OpeningGeometry, OpeningPiece, SweepArea } from './openings/geometry';
export { openingClearances } from './openings/clearance';
export type { OpeningClearances } from './openings/clearance';
export { normalizeOpening } from './openings/normalize';
export { OPENING_PRESETS, createPresetResolver, presetOpening } from './openings/presets';
export { ITEM_PRESETS, ITEM_SYMBOLS } from './items/presets';
export { addColumn, moveColumn, removeColumn, setSite } from './commands/columns';
export {
  addAxis,
  axisLetter,
  createAxisGrid,
  moveAxis,
  removeAxis,
  renameAxis,
  validateAxisLabel,
} from './commands/axes';
export type { AxisGridOptions } from './commands/axes';
export {
  MIN_DIMENSION_LENGTH,
  addDimension,
  removeDimension,
  setDimensionOffset,
} from './commands/dimensions';
export { axisCrossing, followDimensions, followEnd } from './dimensions/follow';
export {
  DEFAULT_TEXT_SIZE,
  addLevelMark,
  addText,
  levelLabel,
  levelValue,
  removeLevelMark,
  removeText,
  setNorth,
  updateLevelMark,
  updateText,
} from './commands/annotations';
export {
  DEFAULT_IMAGE_OPACITY,
  addImage,
  calibrateImage,
  removeImage,
  updateImage,
  type ImageInput,
} from './commands/images';
export { addStair, updateStair, removeStair, validateStairParams } from './commands/stairs';
export {
  addRoof,
  updateRoof,
  setRoofParams,
  setRoofEdge,
  detachRoof,
  fitRoofToWalls,
  removeRoof,
  applyRoofPreset,
  validateRoofParams,
} from './commands/roofs';
export type { NewRoof, RoofPatch } from './commands/roofs';
export { ROOF_PRESETS, presetEdges, presetWallEdges } from './roofs/presets';
export type { RoofPresetId, RoofPreset } from './roofs/presets';
export { parseRoofEdge, formatRoofEdge } from './roofs/edges';
export { roofGeometry, roofFaceArea, gableProfile } from './roofs/geometry';
export type { Vec3, RoofFace, RoofBody, RoofGeometry, RoofLineKind } from './roofs/geometry';
export { layoutStair, stairBay, stairOutline, stairParams } from './stairs/layout';
export type { StairLayout, StairParam, StairPiece } from './stairs/layout';
export * from './stairs/constants';
export { setWallFinish, setRoomFinish, renameRoom } from './commands/finishes';
export {
  addFloor,
  removeFloor,
  setFloorHeight,
  setSlabThickness,
  setGroundElevation,
} from './commands/floors';

export { floorOutline } from './floors/outline';
export { floorQuantities, projectQuantities } from './quantities';
export type {
  FloorQuantities,
  ItemQuantity,
  OpeningQuantity,
  ProjectQuantities,
  QuantityTotals,
  RoofQuantity,
  RoomQuantity,
  SlabQuantity,
  WallFace,
  WallQuantity,
} from './quantities';
export { estimate } from './estimate';
export type { Estimate, EstimateLine, OpeningPrices, PriceKey, PriceTable } from './estimate';
export type { OutlineRing } from './floors/outline';

export { validateLayout } from './validate/layout';
export { validateStairs, stairRise } from './validate/stairs';
export { validateRoofs } from './validate/roofs';
export { validatePlacements, checkItem, checkOpening } from './validate/placement';
export { WARNING_CODES, isWarningIssue } from './validate/swing';
export { resolvePlacement } from './placement';
export type {
  OpeningSubject,
  Placement,
  PlacementGuide,
  PlacementRequest,
  PlacementSubject,
} from './placement';
export { detectRooms, roomPolygon, roomShape, roomArea } from './rooms/detect';
export type { DetectedRoom } from './rooms/detect';
export { polygonOverlapArea } from './geometry/clip';
export { projectToXML } from './xml/serialize';
export { projectFromXML } from './xml/parse';
export { obbCorners, wallOBB } from './geometry/obb';
export {
  WALL_ITEM_DEPTH,
  circleOverlapArea,
  columnPolygon,
  columnShape,
  convexOverlap,
  itemFootprint,
  openingSpan,
  wallOutline,
  wallOutlines,
} from './shapes';
export type { WallCorners } from './walls/joins';
export type { OBB } from './geometry/obb';
export { elevation } from './views/elevation';
export type { Elevation, ElevationLevel, ElevationOptions } from './views/elevation';
export { viewFrame } from './views/frame';
export type { ElevationView, Facing, ViewFrame } from './views/frame';
export type { ElevationKind } from './views/faces';
export type { ElevationFace } from './views/order';
