import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type {
  LiquidationClusterLabel,
  LiquidationProfileRow,
  LiquidationSweepMark,
} from "@/lib/liquidationHeatmap";

/**
 * Datos que el indicador entrega a la primitiva para pintar el mapa de calor:
 * celdas ya coloreadas (una columna por vela), perfil vivo, etiquetas y barridos.
 */
export interface HeatmapLayerData {
  startBar: number;
  cols: number;
  rows: number;
  rowLow: number;
  rowHeight: number;
  /** RGBA por celda (fila 0 de la imagen = precio más alto). */
  pixels: Uint8ClampedArray;
  profile: LiquidationProfileRow[];
  profileBars: number;
  labels: LiquidationClusterLabel[];
  sweeps: LiquidationSweepMark[];
  legend: {
    colors: string[];
    minText: string;
    maxText: string;
    modeLabel: string;
    aboveText?: string;
    belowText?: string;
  } | null;
  /** Mínimo y máximo por columna para colocar las burbujas de barrido. */
  lows: number[];
  highs: number[];
  showMap: boolean;
  showProfile: boolean;
  showLabels: boolean;
  showSweeps: boolean;
}

export interface HeatmapPrimitiveState extends HeatmapLayerData {
  times: Time[];
  upColor: string;
  downColor: string;
}

const FONT_STACK = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Mapa de calor de liquidez detrás de las velas: imagen de celdas (precio × tiempo),
 * perfil de niveles abiertos a la derecha, etiquetas de clúster, burbujas de barrido
 * y leyenda de intensidad.
 */
export class HeatmapPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private readonly state: HeatmapPrimitiveState;
  private readonly renderer: IPrimitivePaneRenderer;
  private readonly views: readonly IPrimitivePaneView[];
  private heatCanvas: HTMLCanvasElement | null = null;

  constructor(state: HeatmapPrimitiveState) {
    this.state = state;
    this.renderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    const view: IPrimitivePaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "bottom",
      renderer: () => this.renderer,
    };
    this.views = [view];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.heatCanvas = null;
  }

  updateAllViews(): void {
    // Las coordenadas y el lienzo se resuelven en cada dibujado.
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  private getHeatCanvas(): HTMLCanvasElement | null {
    if (this.heatCanvas) return this.heatCanvas;
    const { cols, rows, pixels } = this.state;
    if (cols <= 0 || rows <= 0 || pixels.length !== cols * rows * 4) return null;
    const canvas = document.createElement("canvas");
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const image = new ImageData(new Uint8ClampedArray(pixels), cols, rows);
    ctx.putImageData(image, 0, 0);
    this.heatCanvas = canvas;
    return canvas;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const state = this.state;
    const { times, startBar, cols, rows, rowLow, rowHeight } = state;
    if (cols <= 0 || rows <= 0) return;
    const lastIndex = startBar + cols - 1;
    if (lastIndex >= times.length) return;
    const timeScale = chart.timeScale();
    const xFirst = timeScale.timeToCoordinate(times[startBar]);
    const xLast = timeScale.timeToCoordinate(times[lastIndex]);
    if (xFirst == null || xLast == null) return;
    let spacing = cols > 1 ? (xLast - xFirst) / (cols - 1) : 8;
    if (!Number.isFinite(spacing) || spacing <= 0) {
      const neighborIndex = lastIndex + 1 < times.length ? lastIndex + 1 : lastIndex - 1;
      const xNeighbor = timeScale.timeToCoordinate(times[neighborIndex]);
      spacing = xNeighbor != null ? Math.abs(xNeighbor - xLast) : 8;
    }
    spacing = clamp(spacing, 1, 48);
    const rightEdge = xLast + spacing / 2;
    const heatTop = series.priceToCoordinate(rowLow + rows * rowHeight);
    const heatBottom = series.priceToCoordinate(rowLow);
    const profileBase = rightEdge + 6;
    const sweepRadius = (ratio: number) => clamp(3 + ratio * 1.6, 3.5, 11);

    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      // El perfil usa solo el margen libre a la derecha de la última vela.
      const profileMaxWidth = clamp(
        spacing * Math.max(1, state.profileBars),
        8,
        Math.max(8, Math.min(180, mediaSize.width - 6 - profileBase)),
      );
      // 1. Mapa de celdas (imagen escalada al área precio × tiempo).
      if (state.showMap && heatTop != null && heatBottom != null) {
        const heat = this.getHeatCanvas();
        if (heat && heatBottom > heatTop) {
          const x = xFirst - spacing * 0.5;
          const w = spacing * cols;
          const previousSmoothing = context.imageSmoothingEnabled;
          // Celdas nítidas: el suavizado de filas, si está activo, ya se aplica en los datos.
          context.imageSmoothingEnabled = false;
          context.drawImage(heat, x, heatTop, w, heatBottom - heatTop);
          context.imageSmoothingEnabled = previousSmoothing;
        }
      }

      // 2. Perfil vivo de niveles abiertos a la derecha de la última vela.
      if (state.showProfile && state.profile.length > 0) {
        for (const item of state.profile) {
          const yTop = series.priceToCoordinate(rowLow + (item.row + 1) * rowHeight);
          const yBottom = series.priceToCoordinate(rowLow + item.row * rowHeight);
          if (yTop == null || yBottom == null) continue;
          const height = Math.max(1, yBottom - yTop);
          const width = Math.max(1.5, item.ratio * profileMaxWidth);
          context.fillStyle = item.color;
          context.fillRect(profileBase, yTop, width, height);
        }
        // Línea guía tenue del borde del perfil.
        context.fillStyle = "rgba(255,255,255,0.08)";
        context.fillRect(profileBase - 2, 0, 1, mediaSize.height);
      }

      // 3. Burbujas de barrido (liquidaciones atravesadas por la mecha).
      if (state.showSweeps && state.sweeps.length > 0) {
        for (const sweep of state.sweeps) {
          const index = startBar + sweep.col;
          if (index >= times.length) continue;
          const x = timeScale.timeToCoordinate(times[index]);
          const low = state.lows[sweep.col];
          const high = state.highs[sweep.col];
          if (x == null || low == null || high == null) continue;
          const anchorPrice = sweep.side === "long" ? low : high;
          const anchorY = series.priceToCoordinate(anchorPrice);
          if (anchorY == null) continue;
          const y = sweep.side === "long" ? anchorY + 15 : anchorY - 15;
          const radius = sweepRadius(sweep.ratio);
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.fillStyle = sweep.side === "long" ? state.downColor : state.upColor;
          context.globalAlpha = 0.85;
          context.fill();
          context.globalAlpha = 1;
          context.lineWidth = 1.5;
          context.strokeStyle = "rgba(10,11,15,0.85)";
          context.stroke();
          if (sweep.ratio >= 4) {
            context.beginPath();
            context.arc(x, y, radius + 2.5, 0, Math.PI * 2);
            context.lineWidth = 1;
            context.strokeStyle = sweep.side === "long" ? state.downColor : state.upColor;
            context.globalAlpha = 0.55;
            context.stroke();
            context.globalAlpha = 1;
          }
        }
      }

      // 4. Leyenda (esquina inferior izquierda): modo, intensidad, totales
      // arriba/abajo y mayores clústeres abiertos, con texto legible.
      const labelRows = state.showLabels ? state.labels : [];
      if (state.showMap && (state.legend || labelRows.length > 0)) {
        const legend = state.legend;
        const hasTotals = Boolean(legend && legend.aboveText && legend.belowText);
        const padX = 12;
        const boxW = Math.min(292, Math.max(180, mediaSize.width - 24));
        const headH = legend ? 70 : 6;
        const rowH = 18;
        const totalsGap = 6;
        const totalsH = hasTotals ? rowH * 2 : 0;
        const labelsH = labelRows.length > 0 ? rowH * labelRows.length + 6 : 0;
        const boxH = headH + totalsH + totalsGap + labelsH + 8;
        const x = 12;
        const y = Math.max(8, mediaSize.height - boxH - 12);
        const barX = x + padX;
        const barW = boxW - padX * 2;
        context.fillStyle = "rgba(10,11,15,0.84)";
        roundRect(context, x, y, boxW, boxH, 10);
        context.fill();
        context.strokeStyle = "rgba(255,255,255,0.1)";
        context.lineWidth = 1;
        roundRect(context, x + 0.5, y + 0.5, boxW - 1, boxH - 1, 10);
        context.stroke();
        if (legend) {
          context.textBaseline = "middle";
          context.font = `600 12px ${FONT_STACK}`;
          context.fillStyle = "#E5E7EB";
          context.fillText("Liquidez estimada", barX, y + 17);
          context.font = `500 10.5px ${FONT_STACK}`;
          context.fillStyle = "#94A3B8";
          context.fillText(legend.modeLabel, barX, y + 33);
          const barY = y + 43;
          const barH = 10;
          const step = barW / legend.colors.length;
          context.save();
          roundRect(context, barX, barY, barW, barH, 3);
          context.clip();
          for (let i = 0; i < legend.colors.length; i += 1) {
            context.fillStyle = legend.colors[i];
            context.fillRect(barX + i * step, barY, step + 0.5, barH);
          }
          context.restore();
          context.font = `500 10.5px ${FONT_STACK}`;
          context.fillStyle = "#94A3B8";
          context.textBaseline = "alphabetic";
          context.fillText(legend.minText, barX, y + 65);
          const maxW = context.measureText(legend.maxText).width;
          context.fillText(legend.maxText, barX + barW - maxW, y + 65);
        }
        let cursorY = y + headH;
        if (legend && hasTotals) {
          const rows: Array<{ color: string; label: string; value: string }> = [
            { color: state.upColor, label: "Cortos arriba", value: legend.aboveText ?? "" },
            { color: state.downColor, label: "Largos abajo", value: legend.belowText ?? "" },
          ];
          rows.forEach((row, index) => {
            const rowY = cursorY + index * rowH + rowH / 2;
            context.beginPath();
            context.arc(barX + 4, rowY, 3.5, 0, Math.PI * 2);
            context.fillStyle = row.color;
            context.fill();
            context.textBaseline = "middle";
            context.font = `500 11.5px ${FONT_STACK}`;
            context.fillStyle = "#CBD5E1";
            context.fillText(row.label, barX + 14, rowY + 0.5);
            context.font = `600 11.5px ${FONT_STACK}`;
            context.fillStyle = "#F3F4F6";
            const valueW = context.measureText(row.value).width;
            context.fillText(row.value, barX + barW - valueW, rowY + 0.5);
          });
          cursorY += totalsH + totalsGap;
          if (labelRows.length > 0) {
            context.fillStyle = "rgba(255,255,255,0.07)";
            context.fillRect(barX, cursorY - 3, barW, 1);
          }
        }
        labelRows.forEach((label, index) => {
          const rowY = cursorY + index * rowH + rowH / 2;
          context.beginPath();
          context.arc(barX + 4, rowY, 3.5, 0, Math.PI * 2);
          context.fillStyle = label.side === "short" ? state.upColor : state.downColor;
          context.fill();
          context.textBaseline = "middle";
          context.font = `500 11px ${FONT_STACK}`;
          context.fillStyle = "#94A3B8";
          const name = `${label.side === "short" ? "Cortos" : "Largos"} `;
          context.fillText(name, barX + 14, rowY + 0.5);
          const nameW = context.measureText(name).width;
          context.font = `600 11.5px ${FONT_STACK}`;
          context.fillStyle = "#E5E7EB";
          context.fillText(label.text, barX + 14 + nameW, rowY + 0.5);
        });
      }
    });
  }
}
