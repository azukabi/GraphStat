import { SuperPlot } from './SuperPlot';
import type { DataTable, Graph } from '../model/types';
import { ColumnGraph, type Bracket, type GraphEvents } from './ColumnGraph';
import { XYGraph, type FitCurve } from './XYGraph';
import { GroupedGraph } from './GroupedGraph';
import { SurvivalGraph } from './SurvivalGraph';
import { PartsGraph } from './PartsGraph';
import { BubbleGraph } from './BubbleGraph';
import { ScatterMatrix } from './ScatterMatrix';
import { PanelsGraph } from './PanelsGraph';
import { WaterfallGraph } from './WaterfallGraph';
import { EstimationGraph } from './EstimationGraph';
import { ForestGraph } from './ForestGraph';
import { HeatMap } from './GroupedGraph';
import { UpSetGraph, VennGraph } from './SetsGraph';
import { RidgeGraph } from './RidgeGraph';
import { RadarGraph, SlopeGraph } from './SlopeRadar';
import { DumbbellGraph, LollipopGraph } from './DumbbellGraph';
import { MosaicGraph, TreemapGraph, WaffleGraph } from './PartsExtra';
import { FlowGraph } from './FlowGraph';
import { Scatter3D, TernaryGraph } from './Ternary3D';
import { ContourGraph, StackedArea, SurfacePlot } from './SurfaceGraph';

/** Draws a graph with the renderer that fits its table. */
export function AnyGraph({ graph, table, events, brackets, fits }: { graph: Graph; table: DataTable; events?: GraphEvents; brackets?: Bracket[]; fits?: FitCurve[] }) {
  if (graph.type === 'panels' && table.kind === 'multivar') return <PanelsGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'scatterMatrix' && table.kind === 'multivar') return <ScatterMatrix graph={graph} table={table} events={events} />;
  if (graph.type === 'bubble' && table.kind === 'multivar') return <BubbleGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'venn' && table.kind === 'multivar') return <VennGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'upset' && table.kind === 'multivar') return <UpSetGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'ridgeline' && (table.kind === 'column' || table.kind === 'multivar') && table.yFormat === 'raw') return <RidgeGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'contour' && table.kind === 'multivar') return <ContourGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'surface' && table.kind === 'multivar') return <SurfacePlot graph={graph} table={table} events={events} />;
  if (graph.type === 'ternary' && table.kind === 'multivar') return <TernaryGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'scatter3d' && table.kind === 'multivar') return <Scatter3D graph={graph} table={table} events={events} />;
  if (graph.type === 'stackedArea' && table.kind === 'xy') return <StackedArea graph={graph} table={table} events={events} />;
  if (graph.type === 'mosaic' && (table.kind === 'contingency' || table.kind === 'grouped')) return <MosaicGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'treemap') return <TreemapGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'waffle') return <WaffleGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'flow' && table.kind === 'multivar') return <FlowGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'dumbbell' && (table.kind === 'column' || table.kind === 'multivar')) return <DumbbellGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'lollipop' && (table.kind === 'column' || table.kind === 'multivar')) return <LollipopGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'slope' && (table.kind === 'column' || table.kind === 'multivar')) return <SlopeGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'radar' && (table.kind === 'grouped' || table.kind === 'multivar')) return <RadarGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'superplot' && table.kind === 'multivar') return <SuperPlot graph={graph} table={table} events={events} />;
  if (graph.type === 'forest' && table.kind === 'multivar') return <ForestGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'heatmap' && table.kind === 'multivar') {
    // Text columns (categories) have no values to colour.
    const ids = graph.dataSetIds.filter((id) => !table.dataSets.find((d) => d.id === id)?.text?.some((t) => t));
    return <HeatMap graph={{ ...graph, dataSetIds: ids }} table={table} events={events} />;
  }
  if (graph.type === 'estimationMulti' && table.kind === 'column') return <EstimationGraph graph={graph} table={table} events={events} />;
  if (graph.type === 'waterfall' && table.kind === 'column') return <WaterfallGraph graph={graph} table={table} events={events} />;
  if (table.kind === 'parts') return <PartsGraph graph={graph} table={table} events={events} />;
  if (table.kind === 'survival') return <SurvivalGraph graph={graph} table={table} events={events} />;
  if (table.kind === 'grouped' || table.kind === 'contingency') return <GroupedGraph graph={graph} table={table} events={events} brackets={brackets} />;
  if (table.kind === 'xy') return <XYGraph graph={graph} table={table} events={events} fits={fits} />;
  return <ColumnGraph graph={graph} table={table} events={events} brackets={brackets} />;
}
