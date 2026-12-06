export type { PlanIssues, PlanKind, Rect, ScreenPoint, Selection } from './types';
export {
  DEFAULT_SCALE,
  MAX_SCALE,
  MIN_SCALE,
  fitBounds,
  panBy,
  planToScreen,
  screenToPlan,
  zoomAt,
  type View,
} from './view';
export {
  snapBayCorner,
  snapPoint,
  snapScalar,
  type SnapGuide,
  type SnapOptions,
  type SnapResult,
} from './snap';
export { itemFootprint, junctionPolygons, roomLabel, wallOutline } from './shapes';
export { paintOpening } from './openings';
export { itemFrame, itemSymbolPaths } from './items';
export {
  dimensionLabel,
  manualDimensionShape,
  wallsShowingDimensions,
  type ManualDimensionShape,
} from './dimensions';
export { dimensionChains, type ChainRow, type ChainSide } from './chains';
export { scaleBarStep } from './decorations';
export { hitTest, type HitScene, type HitTarget, type OpeningEditHits } from './hit';
export { pickAnchor } from './anchor';
export type { StairLabels } from './stairs';
export {
  H3xPlan,
  type H3xPlanOptions,
  type LengthEditRequest,
  type OpeningDistanceRequest,
  type OpeningEditRequest,
  type TextEditRequest,
  type RoofDetached,
  type RoofEdgeRequest,
  type SegmentLengthRequest,
} from './H3xPlan';
export type { PlanPointerEvent, Tool, ToolContext } from './tools/Tool';
export { SelectEditTool, type SelectEditToolOptions } from './tools/SelectEditTool';
export { MeasureTool, type Measurement, type MeasureToolOptions } from './tools/MeasureTool';
export { DrawWallTool, type DrawWallToolOptions, type WallReference } from './tools/DrawWallTool';
export { DrawSiteTool } from './tools/DrawSiteTool';
export { ColumnTool, type ColumnToolOptions } from './tools/ColumnTool';
export { AxisTool, nextAxisNumber } from './tools/AxisTool';
export { DimensionTool, endFromSnap } from './tools/DimensionTool';
export { LevelMarkTool, type LevelMarkToolOptions } from './tools/LevelMarkTool';
export { TextTool, type TextToolOptions } from './tools/TextTool';
export {
  CalibrateImageTool,
  type CalibrateImageToolOptions,
  type ImageMeasure,
} from './tools/CalibrateImageTool';
export { RoofTool, type RoofToolOptions } from './tools/RoofTool';
export { StairTool, type StairToolOptions } from './tools/StairTool';
export { OpeningTool, type OpeningToolOptions } from './tools/OpeningTool';
export { ItemTool, type ItemToolOptions } from './tools/ItemTool';
export {
  exportPlanSvg,
  type ExportOptions,
  type ExportResult,
  type TitleBlock,
  type TitleLabels,
} from './export/svg';
export {
  contentBounds,
  paperSize,
  pngSize,
  sheetLayout,
  type Paper,
  type PaperName,
} from './export/sheet';
export { exportPlanPng, printPlan } from './export/output';
export { inlineSvgAssets } from './export/assets';
export { exportElevationSvg, type ElevationExportOptions } from './export/elevation';
