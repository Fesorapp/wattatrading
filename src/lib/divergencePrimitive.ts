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
  DivergenceConfig,
  DivergenceEngineResult,
  DivergenceOscId,
  DivergenceSignal,
} from "@/lib/divergenceEngine";

export interface DivergenceLayerData {
  result: DivergenceEngineResult;
  config: DivergenceConfig;
}

export interface DivergencePrimitiveState extends DivergenceLayerData {
  times: Time[];
  /** Highs and lows used to place pill badges cleanly away from wicks. */
  highs: number[];
  lows: number[];
  selectedId: string | null;
  hoveredId: string | null;
  isDark: boolean;
}

export interface DivergenceHit {
  signal: DivergenceSignal;
  screenX: number;
  screenY: number;
}

interface HitBadge {
  signal: DivergenceSignal;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

interface HitSegment {
  signal: DivergenceSignal;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const FONT_STACK = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO_STACK = '"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace';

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

const RGBA_CACHE = new Map<string, string>();

function hexAlpha(hex: string, alpha: number): string {
  const key = `${hex}|${alpha}`;
  const cached = RGBA_CACHE.get(key);
  if (cached) return cached;
  const clean = /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.slice(1) : "3B82F6";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const out = `rgba(${r},${g},${b},${alpha})`;
  if (RGBA_CACHE.size < 256) RGBA_CACHE.set(key, out);
  return out;
}

/** Recorta un segmento (x1,y1)-(x2,y2) al rango horizontal [minX, maxX] para evitar teselado infinito con zoom extremo. */
function clipSegmentX(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  maxX: number,
): [number, number, number, number] | null {
  if ((x1 < minX && x2 < minX) || (x1 > maxX && x2 > maxX)) return null;
  const dx = x2 - x1;
  if (Math.abs(dx) < 1e-6) return [x1, y1, x2, y2];
  let cx1 = x1;
  let cy1 = y1;
  let cx2 = x2;
  let cy2 = y2;
  const slope = (y2 - y1) / dx;
  if (cx1 < minX) {
    cy1 += (minX - cx1) * slope;
    cx1 = minX;
  } else if (cx1 > maxX) {
    cy1 += (maxX - cx1) * slope;
    cx1 = maxX;
  }
  if (cx2 < minX) {
    cy2 += (minX - cx2) * slope;
    cx2 = minX;
  } else if (cx2 > maxX) {
    cy2 += (maxX - cx2) * slope;
    cx2 = maxX;
  }
  return [cx1, cy1, cx2, cy2];
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function signalColor(sig: DivergenceSignal, cfg: DivergenceConfig): string {
  if (sig.state === "invalidated") return "#64748B";
  if (sig.type === "hidden") {
    return sig.direction === "bullish" ? cfg.hiddenBullColor : cfg.hiddenBearColor;
  }
  return sig.direction === "bullish" ? cfg.bullColor : cfg.bearColor;
}

/**
 * Primitiva de canvas de Lightweight Charts que dibuja divergencias confirmadas,
 * gatilladas y EN FORMACIÓN sobre el precio, además de niveles tácticos (CHoCH,
 * Stop, TP1) para la señal seleccionada o destacada. Expone `hitTest(x, y)` para
 * abrir el popup interactivo de "¿Por qué?" y "¿Cómo?".
 */
export class DivergencePrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: (() => void) | null = null;
  private state: DivergencePrimitiveState;
  private readonly renderer: IPrimitivePaneRenderer;
  private readonly views: readonly IPrimitivePaneView[];
  private hitBadges: HitBadge[] = [];
  private hitSegments: HitSegment[] = [];
  private textWidthCache = new Map<string, number>();

  constructor(state: DivergencePrimitiveState) {
    this.state = state;
    this.renderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    const view: IPrimitivePaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "top",
      renderer: () => this.renderer,
    };
    this.views = [view];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
    this.hitBadges = [];
    this.hitSegments = [];
  }

  updateState(patch: Partial<DivergencePrimitiveState>): void {
    this.state = { ...this.state, ...patch };
    this.requestUpdate?.();
  }

  updateAllViews(): void {
    // Las coordenadas se recalculan dinámicamente al redibujar.
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** Detecta qué divergencia fue clicada o señalada en coordenadas del canvas. */
  hitTestDivergence(x: number, y: number): DivergenceHit | null {
    // Primero comprobar las etiquetas pill (prioridad máxima).
    for (let i = this.hitBadges.length - 1; i >= 0; i -= 1) {
      const b = this.hitBadges[i];
      if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4) {
        return { signal: b.signal, screenX: b.cx, screenY: b.cy };
      }
    }
    // Luego comprobar las líneas de divergencia con tolerancia de 10 px.
    let best: DivergenceHit | null = null;
    let bestDist = 10;
    for (let i = this.hitSegments.length - 1; i >= 0; i -= 1) {
      const seg = this.hitSegments[i];
      const d = distToSegment(x, y, seg.x1, seg.y1, seg.x2, seg.y2);
      if (d < bestDist) {
        bestDist = d;
        best = { signal: seg.signal, screenX: x, screenY: y };
      }
    }
    return best;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const state = this.state;
    const { times, highs, lows, config, result, selectedId, hoveredId, isDark } = state;
    const timeScale = chart.timeScale();

    this.hitBadges = [];
    this.hitSegments = [];

    if (result.signals.length === 0) return;

    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      // Detectar si la escala de precio está invertida para colocar las pills fuera de las velas.
      let inverted = false;
      try {
        inverted = Boolean(chart.priceScale("right").options().invertScale);
      } catch {
        inverted = false;
      }

      const measureCached = (
        ctx: CanvasRenderingContext2D,
        fontKey: string,
        text: string,
      ): number => {
        const k = `${fontKey}|${text}`;
        const hit = this.textWidthCache.get(k);
        if (hit != null) return hit;
        const w = ctx.measureText(text).width;
        if (this.textWidthCache.size > 512) this.textWidthCache.clear();
        this.textWidthCache.set(k, w);
        return w;
      };

      // Ordenar para que las señales seleccionadas, hovered o en formación queden encima.
      const ordered = [...result.signals].sort((a, b) => {
        const prio = (s: DivergenceSignal) =>
          s.id === selectedId
            ? 4
            : s.id === hoveredId
              ? 3
              : s.state === "forming"
                ? 2
                : s.state === "triggered"
                  ? 1
                  : 0;
        return prio(a) - prio(b) || a.p2Index - b.p2Index;
      });

      const placedBadges: Array<{ x: number; y: number; w: number; h: number }> = [];
      const pendingBadges: Array<{
        sig: DivergenceSignal;
        x2: number;
        y2: number;
        color: string;
        isSelected: boolean;
        isHovered: boolean;
        isForming: boolean;
        isTriggered: boolean;
      }> = [];

      // Pasada 1: niveles tácticos, líneas de divergencia y puntos ancla.
      for (const sig of ordered) {
        const t1 = times[sig.p1Index];
        const t2 = times[sig.p2Index];
        if (t1 == null || t2 == null) continue;
        const x1 = timeScale.timeToCoordinate(t1);
        const x2 = timeScale.timeToCoordinate(t2);
        const y1 = series.priceToCoordinate(sig.p1Price);
        const y2 = series.priceToCoordinate(sig.p2Price);
        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
        // Descartar señales completamente fuera de pantalla (con margen).
        if (Math.max(x1, x2) < -60 || Math.min(x1, x2) > mediaSize.width + 60) continue;

        const isSelected = sig.id === selectedId;
        const isHovered = sig.id === hoveredId;
        const isForming = sig.state === "forming";
        const isTriggered = sig.state === "triggered";
        const isInvalid = sig.state === "invalidated";
        const color = signalColor(sig, config);

        // 1. Niveles tácticos (CHoCH, Stop, TP1) para la señal seleccionada o hovered.
        if (config.showLevels && (isSelected || isHovered) && !isInvalid) {
          const rightEdge = Math.min(mediaSize.width - 8, Math.max(x2 + 96, mediaSize.width * 0.88));
          const triggerStart =
            timeScale.timeToCoordinate(times[sig.levels.triggerBar] ?? t2) ?? x1;
          const levels: Array<{
            price: number;
            label: string;
            stroke: string;
            startX: number;
            dash: number[];
          }> = [
            {
              price: sig.levels.triggerPrice,
              label: `${sig.levels.triggerLabel}`,
              stroke: "#F59E0B",
              startX: Math.min(x2, triggerStart),
              dash: [4, 3],
            },
            {
              price: sig.levels.stopPrice,
              label: "Stop / Inval.",
              stroke: "#F43F5E",
              startX: x2 - 14,
              dash: [2, 3],
            },
            {
              price: sig.levels.tp1Price,
              label: `TP1 (1:${sig.levels.rr1})`,
              stroke: "#10B981",
              startX: x2,
              dash: [3, 4],
            },
          ];
          context.save();
          context.font = `500 9.5px ${FONT_STACK}`;
          context.textBaseline = "middle";
          for (const lv of levels) {
            const ly = series.priceToCoordinate(lv.price);
            if (ly == null || ly < 6 || ly > mediaSize.height - 6) continue;
            const startX = Math.max(8, Math.min(rightEdge - 24, lv.startX));
            context.beginPath();
            context.setLineDash(lv.dash);
            context.strokeStyle = hexAlpha(lv.stroke, isSelected ? 0.85 : 0.65);
            context.lineWidth = isSelected ? 1.25 : 1;
            context.moveTo(startX, ly);
            context.lineTo(rightEdge, ly);
            context.stroke();
            context.setLineDash([]);
            // Etiqueta compacta en el extremo derecho de la micro-línea.
            const tw = measureCached(context, "lv", lv.label);
            const pillW = tw + 8;
            const pillH = 14;
            const px = Math.min(mediaSize.width - pillW - 4, rightEdge - pillW);
            const py = ly - pillH / 2;
            context.fillStyle = isDark ? "rgba(11,15,25,0.88)" : "rgba(255,255,255,0.92)";
            roundRect(context, px, py, pillW, pillH, 4);
            context.fill();
            context.strokeStyle = hexAlpha(lv.stroke, 0.55);
            context.lineWidth = 0.8;
            context.stroke();
            context.fillStyle = lv.stroke;
            context.fillText(lv.label, px + 4, ly + 0.5);
          }
          context.restore();
        }

        // 2. Línea principal de divergencia (recortada al viewport para zoom extremo).
        const clipped = clipSegmentX(x1, y1, x2, y2, -24, mediaSize.width + 24);
        context.save();
        if (clipped) {
          const [cx1, cy1, cx2, cy2] = clipped;
          if (isSelected || isHovered || isForming) {
            context.beginPath();
            context.moveTo(cx1, cy1);
            context.lineTo(cx2, cy2);
            context.strokeStyle = hexAlpha(color, isSelected ? 0.34 : isHovered ? 0.28 : 0.22);
            context.lineWidth = isSelected ? 7 : 5.5;
            context.lineCap = "round";
            context.stroke();
          }

          context.beginPath();
          context.moveTo(cx1, cy1);
          context.lineTo(cx2, cy2);
          context.strokeStyle = isInvalid
            ? hexAlpha(color, 0.45)
            : isForming
              ? hexAlpha(color, 0.92)
              : color;
          context.lineWidth = isSelected || isTriggered ? 2.4 : isForming ? 2 : 1.75;
          context.lineCap = "round";
          if (isForming) context.setLineDash([6, 4]);
          else if (isInvalid) context.setLineDash([3, 3]);
          else if (sig.type === "hidden") context.setLineDash([8, 3]);
          else context.setLineDash([]);
          context.stroke();
          context.setLineDash([]);

          // Guardar segmento recortado para hit-testing.
          this.hitSegments.push({ signal: sig, x1: cx1, y1: cy1, x2: cx2, y2: cy2 });
        }

        // 3. Puntos ancla en p1 y p2.
        context.beginPath();
        context.arc(x1, y1, isSelected ? 4 : 3, 0, Math.PI * 2);
        context.fillStyle = color;
        context.fill();

        if (isForming) {
          // Anillo externo translúcido para distinguir señales vivas en formación.
          context.beginPath();
          context.arc(x2, y2, 7.5, 0, Math.PI * 2);
          context.strokeStyle = hexAlpha(color, 0.45);
          context.lineWidth = 1.4;
          context.stroke();
        }
        context.beginPath();
        context.arc(x2, y2, isSelected ? 4.5 : 3.5, 0, Math.PI * 2);
        context.fillStyle = isDark ? "#0B0F19" : "#FFFFFF";
        context.fill();
        context.strokeStyle = color;
        context.lineWidth = 2;
        context.stroke();
        context.restore();

        // 4. Encolar etiqueta pill para la Pasada 2 (siempre por encima de todas las líneas).
        if (config.showLabels) {
          pendingBadges.push({
            sig,
            x2,
            y2,
            color,
            isSelected,
            isHovered,
            isForming,
            isTriggered,
          });
        }
      }

      // Pasada 2: etiquetas pill (evita que cualquier línea cruce por encima de un texto).
      for (const item of pendingBadges) {
        const { sig, x2, y2, color, isSelected, isHovered, isForming, isTriggered } = item;
        const wickPrice =
          sig.direction === "bullish"
            ? (lows[sig.p2Index] ?? sig.p2Price)
            : (highs[sig.p2Index] ?? sig.p2Price);
        const wickY = series.priceToCoordinate(wickPrice) ?? y2;
        const badgeText = isTriggered ? `✓ ${sig.badge}` : sig.badge;
        const extraSfp = config.showSfp && sig.sfpSweep ? " · SFP" : "";
        const label = `${badgeText}${extraSfp}`;

        context.save();
        context.font = `600 9.5px ${MONO_STACK}`;
        const tw = measureCached(context, "pill", label);
        const w = Math.ceil(tw + 12);
        const h = 17;
        let bx = Math.round(x2 - w / 2);
        bx = Math.max(4, Math.min(mediaSize.width - w - 4, bx));
        // En escala invertida el mínimo está arriba y el máximo abajo: invertir signo vertical.
        const placeBelow = sig.direction === "bullish" ? !inverted : inverted;
        let by = placeBelow
          ? Math.round(wickY + 10)
          : Math.round(wickY - 10 - h);

        // Evitar colisiones verticales con otras etiquetas ya colocadas.
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const overlaps = placedBadges.some(
            (o) => bx < o.x + o.w + 3 && bx + w + 3 > o.x && by < o.y + o.h + 2 && by + h + 2 > o.y,
          );
          if (!overlaps) break;
          by += placeBelow ? h + 3 : -(h + 3);
        }
        by = Math.max(6, Math.min(mediaSize.height - h - 6, by));

        const bgAlpha = isSelected || isHovered ? 0.96 : isForming ? 0.9 : 0.86;
        context.fillStyle = isDark
          ? `rgba(12,17,29,${bgAlpha})`
          : `rgba(255,255,255,${bgAlpha})`;
        roundRect(context, bx, by, w, h, 5);
        context.fill();

        context.strokeStyle = isSelected
          ? color
          : isForming
            ? hexAlpha(color, 0.85)
            : hexAlpha(color, 0.55);
        context.lineWidth = isSelected ? 1.5 : 1;
        if (isForming && !isSelected) context.setLineDash([3, 2]);
        context.stroke();
        context.setLineDash([]);

        // Pequeña barra de color a la izquierda de la pill.
        context.fillStyle = color;
        roundRect(context, bx + 1.5, by + 3, 2.5, h - 6, 1.25);
        context.fill();

        context.fillStyle = isSelected || isHovered ? color : isDark ? "#F1F5F9" : "#0F172A";
        context.textBaseline = "middle";
        context.textAlign = "left";
        context.fillText(label, bx + 7, by + h / 2 + 0.5);
        context.restore();

        placedBadges.push({ x: bx, y: by, w, h });
        this.hitBadges.push({
          signal: sig,
          x: bx,
          y: by,
          w,
          h,
          cx: bx + w / 2,
          cy: by + h / 2,
        });
      }
    });
  }
}

/* ------------------------------------------------------------------ */
/* Primitiva del sub-panel de momentum (líneas sobre el oscilador)     */
/* ------------------------------------------------------------------ */

export interface DivergenceOscPrimitiveState {
  times: Time[];
  oscId: DivergenceOscId;
  result: DivergenceEngineResult;
  config: DivergenceConfig;
  selectedId: string | null;
  hoveredId: string | null;
  isDark: boolean;
}

class DivergenceOscPaneView implements IPrimitivePaneView {
  private readonly rendererImpl: DivergenceOscPaneRenderer;

  constructor(owner: DivergenceOscPrimitive) {
    this.rendererImpl = new DivergenceOscPaneRenderer(owner);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return "top";
  }

  renderer(): IPrimitivePaneRenderer {
    return this.rendererImpl;
  }
}

export class DivergenceOscPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private state: DivergenceOscPrimitiveState;
  private readonly paneView: DivergenceOscPaneView;

  constructor(initial: DivergenceOscPrimitiveState) {
    this.state = initial;
    this.paneView = new DivergenceOscPaneView(this);
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.paneView];
  }

  setState(next: Partial<DivergenceOscPrimitiveState>): void {
    this.state = { ...this.state, ...next };
    this.requestUpdate?.();
  }

  getState(): DivergenceOscPrimitiveState {
    return this.state;
  }

  getChart(): IChartApi | null {
    return this.chart;
  }

  getSeries(): ISeriesApi<SeriesType, Time> | null {
    return this.series;
  }
}

class DivergenceOscPaneRenderer implements IPrimitivePaneRenderer {
  private readonly owner: DivergenceOscPrimitive;

  constructor(owner: DivergenceOscPrimitive) {
    this.owner = owner;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const chart = this.owner.getChart();
    const series = this.owner.getSeries();
    if (!chart || !series) return;

    const state = this.owner.getState();
    const { times, oscId, result, config, selectedId, hoveredId, isDark } = state;
    if (times.length === 0 || result.signals.length === 0) return;

    const timeScale = chart.timeScale();
    const xOfIndex = (idx: number): number | null => {
      const t = times[idx];
      if (t == null) return null;
      return timeScale.timeToCoordinate(t);
    };
    const yOfValue = (value: number): number | null => series.priceToCoordinate(value);

    const signalColor = (sig: DivergenceSignal): string => {
      if (sig.type === "hidden") {
        return sig.direction === "bullish" ? config.hiddenBullColor : config.hiddenBearColor;
      }
      return sig.direction === "bullish" ? config.bullColor : config.bearColor;
    };

    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const minX = -24;
      const maxX = mediaSize.width + 24;

      const labelQueue: Array<{
        sig: DivergenceSignal;
        x2: number;
        y2: number;
        color: string;
        isSelected: boolean;
        isHovered: boolean;
      }> = [];

      // Pasada 1: líneas de divergencia y nodos sobre la curva del oscilador.
      for (const sig of result.signals) {
        if (sig.state === "invalidated" && !config.showInvalidated) continue;
        const ev = sig.oscillators.find((e) => e.id === oscId);
        if (!ev) continue;

        const x1 = xOfIndex(ev.p1OscIndex);
        const x2 = xOfIndex(ev.p2OscIndex);
        const y1 = yOfValue(ev.p1Value);
        const y2 = yOfValue(ev.p2Value);
        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

        const clipped = clipSegmentX(x1, y1, x2, y2, minX, maxX);
        if (!clipped) continue;
        const [cx1, cy1, cx2, cy2] = clipped;

        const isSelected = selectedId === sig.id;
        const isHovered = hoveredId === sig.id;
        const isForming = sig.state === "forming";
        const isInvalid = sig.state === "invalidated";
        const color = signalColor(sig);
        const alpha = isInvalid ? 0.32 : isSelected || isHovered ? 1 : isForming ? 0.9 : 0.85;
        const lw = isSelected || isHovered ? 2.6 : isForming ? 1.9 : 1.8;

        context.save();
        if (isSelected || isHovered) {
          context.beginPath();
          context.moveTo(cx1, cy1);
          context.lineTo(cx2, cy2);
          context.strokeStyle = hexAlpha(color, 0.25);
          context.lineWidth = lw + 4;
          context.lineCap = "round";
          context.stroke();
        }
        context.beginPath();
        context.moveTo(cx1, cy1);
        context.lineTo(cx2, cy2);
        context.strokeStyle = hexAlpha(color, alpha);
        context.lineWidth = lw;
        context.lineCap = "round";
        if (isForming) {
          context.setLineDash([5, 4]);
        } else if (isInvalid) {
          context.setLineDash([2, 3]);
        }
        context.stroke();
        context.setLineDash([]);

        // Nodos p1 / p2 sobre la curva del momentum.
        for (const [px, py, isEnd] of [
          [x1, y1, false],
          [x2, y2, true],
        ] as const) {
          if (px < minX || px > maxX) continue;
          const r = isEnd ? (isSelected || isHovered ? 4 : 3.2) : 2.3;
          context.beginPath();
          context.arc(px, py, r, 0, Math.PI * 2);
          context.fillStyle = isForming && isEnd ? (isDark ? "#0C111D" : "#FFFFFF") : color;
          context.fill();
          if (isForming && isEnd) {
            context.lineWidth = 1.6;
            context.strokeStyle = color;
            context.stroke();
          }
        }
        context.restore();

        if (isSelected || isHovered || isForming) {
          labelQueue.push({ sig, x2, y2, color, isSelected, isHovered });
        }
      }

      // Pasada 2: micro-etiquetas sincronizadas (solo hover / seleccionada / formando).
      for (const { sig, x2, y2, color, isSelected, isHovered } of labelQueue) {
        if (x2 < 4 || x2 > mediaSize.width - 4) continue;
        const typeShort =
          sig.type === "regular" ? "REG" : sig.type === "hidden" ? "OCU" : "EXA";
        const arrow = sig.direction === "bullish" ? "↑" : "↓";
        const text = `${sig.state === "forming" ? "…" : ""}${typeShort}${arrow}`;

        context.save();
        context.font = `700 9.5px ${FONT_STACK}`;
        const tw = context.measureText(text).width;
        const w = Math.ceil(tw + 9);
        const h = 14;
        const bx = Math.max(3, Math.min(mediaSize.width - w - 3, Math.round(x2 - w / 2)));
        const placeBelow = sig.direction === "bullish";
        const by = Math.max(
          3,
          Math.min(mediaSize.height - h - 3, Math.round(placeBelow ? y2 + 6 : y2 - h - 6)),
        );

        context.fillStyle = isDark ? "rgba(12,17,29,0.9)" : "rgba(255,255,255,0.92)";
        roundRect(context, bx, by, w, h, 4);
        context.fill();
        context.strokeStyle = isSelected || isHovered ? color : hexAlpha(color, 0.7);
        context.lineWidth = 1;
        context.stroke();

        context.fillStyle = color;
        context.textBaseline = "middle";
        context.textAlign = "center";
        context.fillText(text, bx + w / 2, by + h / 2 + 0.5);
        context.restore();
      }
    });
  }
}
