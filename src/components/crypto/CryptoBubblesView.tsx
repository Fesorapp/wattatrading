import * as React from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bitcoin,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  ExternalLink,
  Grid2x2,
  List,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import { WindowControls } from "@/components/TitleBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CRYPTO_TIMEFRAMES,
  coinLogoUrl,
  cryptoChange,
  cryptoToneColor,
  fetchCryptoSnapshot,
  formatCryptoPercent,
  formatCryptoPrice,
  formatCryptoUsd,
  layoutHeatTiles,
  packBubbles,
  type CryptoCoin,
  type CryptoMetaItem,
  type CryptoSnapshot,
  type CryptoTimeframeId,
} from "@/lib/cryptoHeatmap";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 100;
const FAVS_KEY = "wata:crypto-bubbles:favs:v2";
const LEGACY_FAVS_KEY = "wata:crypto-bubbles:favs:v1";

type VizMode = "bubbles" | "list" | "heatmap";
type TopMode = "top" | "favorites";
type Movement = "all" | "up" | "down";

const VIZ_OPTIONS: Array<{ id: VizMode; label: string; icon: typeof CircleDot }> = [
  { id: "bubbles", label: "Burbujas", icon: CircleDot },
  { id: "list", label: "Lista", icon: List },
  { id: "heatmap", label: "Mapa de calor", icon: Grid2x2 },
];

function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVS_KEY) ?? localStorage.getItem(LEGACY_FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.replace(/-USD$/i, "").trim().toUpperCase())
      .filter(Boolean);
    return [...new Set(cleaned)];
  } catch {
    return [];
  }
}

function saveFavorites(list: string[]): void {
  try {
    localStorage.setItem(FAVS_KEY, JSON.stringify(list));
  } catch {
    // Sin almacenamiento local: los favoritos viven solo en esta sesión.
  }
}

function coinWeight(coin: CryptoCoin): number {
  if (coin.mcap != null && coin.mcap > 0) return coin.mcap;
  if (coin.vol != null && coin.vol > 0) return coin.vol;
  return 2e9 / Math.max(coin.rank, 1);
}

function perfColor(perf: number | null): string {
  if (perf == null || perf === 0) return "var(--muted, #8A93A8)";
  return perf > 0 ? "var(--up, #22C55E)" : "var(--down, #EF4444)";
}

function perfStrength(perf: number | null): number {
  if (perf == null) return 0;
  return Math.min(Math.abs(perf) / 20, 1);
}

function useElementSize<T extends HTMLElement>(): [
  React.RefObject<T | null>,
  { width: number; height: number },
] {
  const ref = React.useRef<T | null>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setSize((current) =>
        current.width === next.width && current.height === next.height ? current : next,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

function CoinLogo({
  coin,
  size,
  className,
}: {
  coin: CryptoCoin;
  size: number;
  className?: string;
}): React.ReactElement {
  const [failed, setFailed] = React.useState(false);
  if (failed) {
    const hue = (coin.id * 47) % 360;
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
          className,
        )}
        style={{
          width: size,
          height: size,
          fontSize: Math.max(8, size * 0.42),
          background: `linear-gradient(145deg, hsl(${hue} 55% 42%), hsl(${(hue + 50) % 360} 60% 24%))`,
        }}
      >
        {coin.symbol.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={coinLogoUrl(coin.id)}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-full object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Burbujas                                                            */
/* ------------------------------------------------------------------ */

interface BubbleNode {
  key: string;
  r: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

interface BubbleDrag {
  node: BubbleNode;
  pointerId: number;
  offsetX: number;
  offsetY: number;
  startX: number;
  startY: number;
  moved: boolean;
  lastX: number;
  lastY: number;
  lastAt: number;
}

function BubbleCloud({
  coins,
  timeframe,
  favorites,
  selectedId,
  onSelect,
  onToggleFavorite,
}: {
  coins: CryptoCoin[];
  timeframe: CryptoTimeframeId;
  favorites: Set<string>;
  selectedId: number | null;
  onSelect: (coin: CryptoCoin) => void;
  onToggleFavorite: (symbol: string) => void;
}): React.ReactElement {
  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const layout = React.useMemo(() => {
    const packed = packBubbles(
      coins.map((coin) => ({ key: String(coin.id), weight: coinWeight(coin) })),
      size.width,
      size.height,
    );
    if (packed.length <= 1 || size.width <= 0 || size.height <= 0) return packed;
    // Estira la nube al rectángulo completo del lienzo (sin deformar los
    // círculos) para aprovechar también las esquinas.
    const centerX = size.width / 2;
    const centerY = size.height / 2;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const bubble of packed) {
      minX = Math.min(minX, bubble.x);
      maxX = Math.max(maxX, bubble.x);
      minY = Math.min(minY, bubble.y);
      maxY = Math.max(maxY, bubble.y);
    }
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const scaleX = (size.width - 16) / spanX;
    const scaleY = (size.height - 16) / spanY;
    return packed.map((bubble) => ({
      ...bubble,
      x: Math.min(Math.max(centerX + (bubble.x - centerX) * scaleX, bubble.r + 4), Math.max(bubble.r + 4, size.width - bubble.r - 4)),
      y: Math.min(Math.max(centerY + (bubble.y - centerY) * scaleY, bubble.r + 4), Math.max(bubble.r + 4, size.height - bubble.r - 4)),
    }));
  }, [coins, size.width, size.height]);
  // Cambiar de periodo no debe reiniciar la física: solo cambia la identidad
  // de las monedas visibles o el tamaño del lienzo.
  const layoutSignature = React.useMemo(
    () => `${size.width}x${size.height}:${coins.map((coin) => coin.id).join(",")}`,
    [coins, size.width, size.height],
  );
  const layoutRef = React.useRef(layout);
  React.useLayoutEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  const nodesRef = React.useRef<BubbleNode[]>([]);
  const sizeRef = React.useRef(size);
  const elementsRef = React.useRef(new Map<string, HTMLDivElement>());
  const pointerRef = React.useRef({ x: 0, y: 0, active: false });
  const dragRef = React.useRef<BubbleDrag | null>(null);
  const suppressClickRef = React.useRef(false);

  const clampNode = React.useCallback((node: BubbleNode) => {
    const margin = 4;
    node.x = Math.min(Math.max(node.x, node.r + margin), Math.max(node.r + margin, size.width - node.r - margin));
    node.y = Math.min(Math.max(node.y, node.r + margin), Math.max(node.r + margin, size.height - node.r - margin));
  }, [size.width, size.height]);

  React.useLayoutEffect(() => {
    sizeRef.current = size;
    const currentLayout = layoutRef.current;
    const existing = new Map(nodesRef.current.map((node) => [node.key, node]));
    const nodes = currentLayout.map((bubble) => {
      const previous = existing.get(bubble.key);
      if (previous) {
        previous.r = bubble.r;
        if (!dragRef.current || dragRef.current.node !== previous) {
          previous.x = bubble.x;
          previous.y = bubble.y;
        }
        return previous;
      }
      const horizontal = bubble.x - size.width / 2;
      const vertical = bubble.y - size.height / 2;
      const outward = Math.hypot(horizontal, vertical) || 1;
      const jitter = Math.random() * Math.PI * 2;
      const speed = (14 + Math.random() * 22) * Math.min(1.2, 56 / (bubble.r + 14));
      return {
        key: bubble.key,
        r: bubble.r,
        x: bubble.x,
        y: bubble.y,
        vx: (horizontal / outward) * speed + Math.cos(jitter) * 5,
        vy: (vertical / outward) * speed + Math.sin(jitter) * 5,
        phase: Math.random() * Math.PI * 2,
      };
    });
    for (const node of nodes) clampNode(node);
    nodesRef.current = nodes;
    for (const node of nodes) {
      const element = elementsRef.current.get(node.key);
      if (element) {
        element.style.transform = `translate3d(${(node.x - node.r).toFixed(2)}px, ${(node.y - node.r).toFixed(2)}px, 0)`;
      }
    }
  }, [layoutSignature, clampNode, size]);

  React.useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const element = containerRef.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      pointerRef.current = { x, y, active: true };
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const now = performance.now();
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 5) {
        drag.moved = true;
        suppressClickRef.current = true;
      }
      if (drag.moved) {
        const elapsed = Math.max(0.008, (now - drag.lastAt) / 1000);
        const targetX = x - drag.offsetX;
        const targetY = y - drag.offsetY;
        drag.node.vx = Math.max(-900, Math.min(900, (targetX - drag.lastX) / elapsed));
        drag.node.vy = Math.max(-900, Math.min(900, (targetY - drag.lastY) / elapsed));
        drag.lastX = targetX;
        drag.lastY = targetY;
        drag.lastAt = now;
      }
    };
    const endDrag = (pointerId?: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (pointerId !== undefined && drag.pointerId !== pointerId) return;
      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      dragRef.current = null;
    };
    const onPointerUp = (event: PointerEvent) => endDrag(event.pointerId);
    const onWindowBlur = () => endDrag();
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("blur", onWindowBlur);
      pointerRef.current.active = false;
    };
  }, [containerRef]);

  React.useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const tick = (now: number) => {
      const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000));
      last = now;
      const nodes = nodesRef.current;
      const { width, height } = sizeRef.current;
      if (nodes.length > 0 && width > 0 && height > 0) {
        const pointer = pointerRef.current;
        const drag = dragRef.current;
        const time = now / 1000;

        for (const node of nodes) {
          const isDragged = drag?.moved && drag.node === node;
          if (isDragged) continue;

          if (drag?.moved && drag.node !== node) {
            const dx = node.x - drag.node.x;
            const dy = node.y - drag.node.y;
            const minDist = node.r + drag.node.r + 6;
            const distSq = dx * dx + dy * dy;
            if (distSq > 0.01 && distSq < minDist * minDist) {
              const dist = Math.sqrt(distSq);
              const push = (minDist - dist) * 0.4;
              node.vx += (dx / dist) * push * 28;
              node.vy += (dy / dist) * push * 28;
            }
          }

          // Deriva suave para que el enjambre nunca quede quieto.
          const drift = prefersReduced ? 0.15 : 1;
          node.vx += Math.sin(time * 0.55 + node.phase) * 13 * drift * dt;
          node.vy += Math.cos(time * 0.47 + node.phase * 1.7) * 13 * drift * dt;

          if (pointer.active && !drag?.moved) {
            const dx = node.x - pointer.x;
            const dy = node.y - pointer.y;
            const reach = node.r + 92;
            const distSq = dx * dx + dy * dy;
            if (distSq > 0.01 && distSq < reach * reach) {
              const dist = Math.sqrt(distSq);
              const force = 1 - dist / reach;
              const push = force * force * (prefersReduced ? 260 : 980);
              node.vx += (dx / dist) * push * dt;
              node.vy += (dy / dist) * push * dt;
            }
          }

          const damping = Math.pow(0.9, dt * 8);
          node.vx *= damping;
          node.vy *= damping;
          const speedSq = node.vx * node.vx + node.vy * node.vy;
          const maxSpeed = 760;
          if (speedSq > maxSpeed * maxSpeed) {
            const scale = maxSpeed / Math.sqrt(speedSq);
            node.vx *= scale;
            node.vy *= scale;
          }
          node.x += node.vx * dt;
          node.y += node.vy * dt;
        }

        if (drag?.moved) {
          const node = drag.node;
          const targetX = Math.min(Math.max(pointer.x - drag.offsetX, node.r + 4), width - node.r - 4);
          const targetY = Math.min(Math.max(pointer.y - drag.offsetY, node.r + 4), height - node.r - 4);
          const follow = Math.min(1, dt * 26);
          node.x += (targetX - node.x) * follow;
          node.y += (targetY - node.y) * follow;
          node.vx *= 0.75;
          node.vy *= 0.75;
        }

        // Colisiones elásticas suaves: dos pasadas para compactar sin solapes.
        for (let pass = 0; pass < 2; pass += 1) {
          for (let i = 0; i < nodes.length; i += 1) {
            const a = nodes[i];
            for (let j = i + 1; j < nodes.length; j += 1) {
              const b = nodes[j];
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const minDist = a.r + b.r + 2;
              const distSq = dx * dx + dy * dy;
              if (distSq >= minDist * minDist) continue;
              const dist = Math.sqrt(distSq);
              let nx: number;
              let ny: number;
              if (dist < 0.001) {
                const angle = (i * 1.7 + j * 2.3) % (Math.PI * 2);
                nx = Math.cos(angle);
                ny = Math.sin(angle);
              } else {
                nx = dx / dist;
                ny = dy / dist;
              }
              const aDragged = drag?.moved && drag.node === a;
              const bDragged = drag?.moved && drag.node === b;
              const shareA = aDragged ? 0 : bDragged ? 1 : 0.5;
              const shareB = 1 - shareA;
              const overlap = minDist - dist;
              if (!aDragged) {
                a.x -= nx * overlap * shareA;
                a.y -= ny * overlap * shareA;
              }
              if (!bDragged) {
                b.x += nx * overlap * shareB;
                b.y += ny * overlap * shareB;
              }
              // Intercambio leve de velocidad para un rebote orgánico.
              const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
              if (relative < 0 && !aDragged && !bDragged) {
                const impulse = relative * 0.35;
                a.vx += nx * impulse;
                a.vy += ny * impulse;
                b.vx -= nx * impulse;
                b.vy -= ny * impulse;
              }
            }
          }
        }

        for (const node of nodes) {
          const margin = 4;
          const minX = node.r + margin;
          const maxX = width - node.r - margin;
          const minY = node.r + margin;
          const maxY = height - node.r - margin;
          let bounced = false;
          if (node.x < minX) {
            node.x = minX;
            node.vx = Math.abs(node.vx) * 0.72 + 2;
            bounced = true;
          } else if (node.x > maxX) {
            node.x = maxX;
            node.vx = -Math.abs(node.vx) * 0.72 - 2;
            bounced = true;
          }
          if (node.y < minY) {
            node.y = minY;
            node.vy = Math.abs(node.vy) * 0.72 + 2;
            bounced = true;
          } else if (node.y > maxY) {
            node.y = maxY;
            node.vy = -Math.abs(node.vy) * 0.72 - 2;
            bounced = true;
          }
          if (bounced) {
            node.vx += (Math.random() - 0.5) * 6;
            node.vy += (Math.random() - 0.5) * 6;
          }
          const element = elementsRef.current.get(node.key);
          if (element) {
            element.style.transform = `translate3d(${(node.x - node.r).toFixed(2)}px, ${(node.y - node.r).toFixed(2)}px, 0)`;
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const layoutByKey = React.useMemo(
    () => new Map(layout.map((bubble) => [bubble.key, bubble])),
    [layout],
  );

  return (
    <div
      ref={containerRef}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      className="relative h-full w-full touch-none overflow-hidden select-none"
      role="group"
      aria-label="Mapa de burbujas interactivo de criptomonedas"
    >
      {coins.map((coin) => {
        const key = String(coin.id);
        const bubble = layoutByKey.get(key);
        if (!bubble) return null;
        const perf = cryptoChange(coin, timeframe);
        const tone = perfColor(perf);
        const strength = perfStrength(perf);
        const diameter = bubble.r * 2;
        const radius = bubble.r;
        const fav = favorites.has(coin.symbol);
        const selected = selectedId === coin.id;
        const showText = radius >= 19;
        const compact = radius < 34;
        const logoSize = Math.max(11, Math.min(radius * 0.7, 46));
        const fillCenter = Math.round(20 + strength * 22);
        const fillEdge = Math.round(9 + strength * 12);
        const borderAlpha = Math.round(42 + strength * 42);
        return (
          <div
            key={coin.id}
            ref={(element) => {
              if (element) elementsRef.current.set(key, element);
              else elementsRef.current.delete(key);
            }}
            className={cn(
              "absolute left-0 top-0 will-change-transform",
              selected ? "z-20" : "z-0",
            )}
            style={{
              width: diameter,
              height: diameter,
              transform: `translate3d(${(bubble.x - radius).toFixed(2)}px, ${(bubble.y - radius).toFixed(2)}px, 0)`,
            }}
          >
            <button
              type="button"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                const node = nodesRef.current.find((item) => item.key === key);
                const container = containerRef.current;
                if (!node || !container) return;
                const rect = container.getBoundingClientRect();
                const px = event.clientX - rect.left;
                const py = event.clientY - rect.top;
                pointerRef.current = { x: px, y: py, active: true };
                dragRef.current = {
                  node,
                  pointerId: event.pointerId,
                  offsetX: px - node.x,
                  offsetY: py - node.y,
                  startX: px,
                  startY: py,
                  moved: false,
                  lastX: node.x,
                  lastY: node.y,
                  lastAt: performance.now(),
                };
                suppressClickRef.current = false;
                try {
                  event.currentTarget.setPointerCapture(event.pointerId);
                } catch {
                  // Puntero sintético o ya liberado.
                }
              }}
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                onSelect(coin);
              }}
              title={`${coin.name} (${coin.symbol}) · ${formatCryptoPrice(coin.price)} · ${formatCryptoPercent(perf)} · Arrastra para mover`}
              aria-label={`${coin.name}: ${formatCryptoPercent(perf)} en ${timeframe}`}
              className="group flex h-full w-full cursor-grab touch-none flex-col items-center justify-center gap-0.5 rounded-full text-center transition-transform duration-150 hover:scale-[1.05] active:cursor-grabbing active:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              style={{
                padding: compact ? 4 : 8,
                background: `radial-gradient(circle at 50% 30%, color-mix(in srgb, ${tone} ${fillCenter}%, #10121A) 0%, color-mix(in srgb, ${tone} ${fillEdge}%, #07080C) 70%, #05060A 100%)`,
                boxShadow: selected
                  ? `inset 0 0 0 2px rgba(255,255,255,0.85), 0 0 26px -4px color-mix(in srgb, ${tone} 70%, transparent)`
                  : `inset 0 0 0 ${radius >= 40 ? 2 : 1.5}px color-mix(in srgb, ${tone} ${borderAlpha}%, transparent), inset 0 1px 0 rgba(255,255,255,0.12), 0 12px 28px -16px #000`,
              }}
            >
              {radius >= 10 ? (
                <CoinLogo
                  coin={coin}
                  size={logoSize}
                  className="pointer-events-none shadow-[0_2px_8px_rgba(0,0,0,0.5)]"
                />
              ) : null}
              {showText ? (
                <span
                  className="num pointer-events-none max-w-full truncate font-semibold uppercase leading-tight tracking-tight text-fg"
                  style={{ fontSize: compact ? 8.5 : radius >= 48 ? 13 : 10.5 }}
                >
                  {coin.symbol}
                </span>
              ) : null}
              {showText ? (
                <span
                  className="num pointer-events-none max-w-full truncate font-semibold leading-tight"
                  style={{ color: tone, fontSize: compact ? 8 : radius >= 48 ? 12.5 : 10 }}
                >
                  {formatCryptoPercent(perf)}
                </span>
              ) : null}
            </button>
            {radius >= 30 ? (
              <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleFavorite(coin.symbol);
                }}
                title={fav ? "Quitar de favoritos" : "Añadir a favoritos"}
                aria-label={fav ? `Quitar ${coin.name} de favoritos` : `Añadir ${coin.name} a favoritos`}
                aria-pressed={fav}
                style={{
                  left: radius * 1.707 - 9.5,
                  top: radius * 0.293 - 9.5,
                }}
                className={cn(
                  "absolute inline-flex h-[19px] w-[19px] items-center justify-center rounded-full border backdrop-blur-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
                  fav
                    ? "border-amber-300/60 bg-[#14130D] text-amber-300"
                    : "border-white/15 bg-black/55 text-white/55 hover:text-white",
                )}
              >
                <Star className={cn("h-[9px] w-[9px]", fav && "fill-current")} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lista                                                               */
/* ------------------------------------------------------------------ */

function CoinList({
  coins,
  timeframe,
  favorites,
  selectedId,
  onSelect,
  onToggleFavorite,
}: {
  coins: CryptoCoin[];
  timeframe: CryptoTimeframeId;
  favorites: Set<string>;
  selectedId: number | null;
  onSelect: (coin: CryptoCoin) => void;
  onToggleFavorite: (symbol: string) => void;
}): React.ReactElement {
  const tf = CRYPTO_TIMEFRAMES.find((item) => item.id === timeframe) ?? CRYPTO_TIMEFRAMES[3];
  const extraColumns = (
    [
      { id: "h24", label: "24h" },
      { id: "d7", label: "7d" },
      { id: "d30", label: "30d" },
    ] as const
  ).filter((column) => column.id !== timeframe);
  const cell = "px-2.5 py-1.5 text-right num";
  return (
    <div className="h-full w-full overflow-auto">
      <table className="w-full min-w-[760px] border-collapse text-[11.5px]">
        <thead className="sticky top-0 z-10 bg-[#0A0C11] text-[9.5px] font-semibold uppercase tracking-[0.1em] text-dim shadow-[inset_0_-1px_0_var(--line)]">
          <tr>
            <th className="w-10 px-2.5 py-2 text-left">#</th>
            <th className="px-2.5 py-2 text-left">Activo</th>
            <th className={cell}>Precio</th>
            <th className={cn(cell, "text-brand")}>{tf.label}</th>
            {extraColumns.map((column) => (
              <th key={column.id} className={cell}>
                {column.label}
              </th>
            ))}
            <th className={cell}>Cap.</th>
            <th className={cell}>Vol.</th>
            <th className="w-9 px-2.5 py-2" />
          </tr>
        </thead>
        <tbody>
          {coins.map((coin) => {
            const perf = cryptoChange(coin, timeframe);
            const fav = favorites.has(coin.symbol);
            const selected = selectedId === coin.id;
            return (
              <tr
                key={coin.id}
                tabIndex={0}
                onClick={() => onSelect(coin)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(coin);
                  }
                }}
                className={cn(
                  "cursor-pointer border-b border-line/50 transition-colors duration-150 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/30",
                  selected && "bg-brand/[0.08]",
                )}
              >
                <td className="num px-2.5 py-1.5 text-left text-dim">{coin.rank}</td>
                <td className="px-2.5 py-1.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <CoinLogo coin={coin} size={22} />
                    <span className="min-w-0">
                      <span className="block truncate text-[12px] font-semibold text-fg">
                        {coin.name}
                      </span>
                      <span className="num block text-[9.5px] uppercase tracking-wide text-dim">
                        {coin.symbol}
                        {coin.stable ? " · stablecoin" : ""}
                      </span>
                    </span>
                  </span>
                </td>
                <td className={cn(cell, "text-fg")}>{formatCryptoPrice(coin.price)}</td>
                <td className={cn(cell, "font-semibold")} style={{ color: perfColor(perf) }}>
                  {formatCryptoPercent(perf)}
                </td>
                {extraColumns.map((column) => {
                  const value = cryptoChange(coin, column.id);
                  return (
                    <td key={column.id} className={cell} style={{ color: perfColor(value) }}>
                      {formatCryptoPercent(value)}
                    </td>
                  );
                })}
                <td className={cn(cell, "text-muted")}>{formatCryptoUsd(coin.mcap)}</td>
                <td className={cn(cell, "text-muted")}>{formatCryptoUsd(coin.vol)}</td>
                <td className="px-2.5 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleFavorite(coin.symbol);
                    }}
                    aria-label={fav ? `Quitar ${coin.name} de favoritos` : `Añadir ${coin.name} a favoritos`}
                    aria-pressed={fav}
                    title={fav ? "Quitar de favoritos" : "Añadir a favoritos"}
                    className={cn(
                      "inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30",
                      fav ? "text-amber-300" : "text-dim hover:text-fg",
                    )}
                  >
                    <Star className={cn("h-3 w-3", fav && "fill-current")} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="h-10" aria-hidden="true" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mapa de calor                                                       */
/* ------------------------------------------------------------------ */

function HeatMap({
  coins,
  timeframe,
  selectedId,
  onSelect,
}: {
  coins: CryptoCoin[];
  timeframe: CryptoTimeframeId;
  selectedId: number | null;
  onSelect: (coin: CryptoCoin) => void;
}): React.ReactElement {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const byKey = React.useMemo(() => new Map(coins.map((coin) => [String(coin.id), coin])), [coins]);
  const tiles = React.useMemo(
    () =>
      layoutHeatTiles(
        // Raíz de la capitalización: BTC sigue dominando pero el resto de
        // monedas conserva rectángulos legibles.
        coins.map((coin) => ({ key: String(coin.id), weight: Math.sqrt(coinWeight(coin)) })),
        0,
        0,
        size.width,
        size.height,
      ),
    [coins, size.width, size.height],
  );

  return (
    <div ref={ref} className="relative h-full w-full overflow-hidden" aria-label="Mapa de calor cripto">
      {tiles.map((tile) => {
        const coin = byKey.get(tile.key);
        if (!coin) return null;
        const perf = cryptoChange(coin, timeframe);
        const tone = perfColor(perf);
        const strength = perfStrength(perf);
        const fill = perf == null || perf === 0 ? 8 : Math.round(24 + strength * 34);
        const border = perf == null || perf === 0 ? 20 : Math.round(45 + strength * 40);
        const showText = tile.w >= 46 && tile.h >= 30;
        const showPrice = tile.w >= 96 && tile.h >= 58;
        const big = tile.w >= 140 && tile.h >= 82;
        return (
          <button
            key={coin.id}
            type="button"
            onClick={() => onSelect(coin)}
            title={`${coin.name} (${coin.symbol}) · ${formatCryptoPercent(perf)}`}
            aria-label={`${coin.name}: ${formatCryptoPercent(perf)} en ${timeframe}`}
            className={cn(
              "absolute p-[1px] text-left transition-transform duration-150 hover:z-10 hover:scale-[1.015] focus-visible:z-10 focus-visible:outline-none",
              selectedId === coin.id && "z-10",
            )}
            style={{ left: tile.x, top: tile.y, width: tile.w, height: tile.h }}
          >
            <span
              className={cn(
                "flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[3px] px-1 text-center",
                selectedId === coin.id && "ring-2 ring-white/80",
              )}
              style={{
                backgroundColor: `color-mix(in srgb, ${tone} ${fill}%, #0B0D12)`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tone} ${border}%, transparent)`,
              }}
            >
              {showText ? (
                <>
                  {big ? <CoinLogo coin={coin} size={24} className="mb-1" /> : null}
                  <span
                    className={cn(
                      "num max-w-full truncate font-semibold uppercase leading-tight text-fg",
                      big ? "text-[13px]" : "text-[10px]",
                    )}
                  >
                    {coin.symbol}
                  </span>
                  <span
                    className={cn(
                      "num max-w-full truncate font-semibold leading-tight",
                      big ? "text-[12px]" : "text-[9.5px]",
                    )}
                    style={{ color: perf == null || perf === 0 ? "var(--muted)" : "#FFFFFF" }}
                  >
                    {formatCryptoPercent(perf)}
                  </span>
                  {showPrice ? (
                    <span className="num max-w-full truncate text-[9px] text-white/65">
                      {formatCryptoPrice(coin.price)}
                    </span>
                  ) : null}
                </>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Detalle de moneda                                                   */
/* ------------------------------------------------------------------ */

function CoinDetail({
  coin,
  meta,
  favorites,
  onToggleFavorite,
  onClose,
  onOpenChart,
}: {
  coin: CryptoCoin;
  meta: CryptoSnapshot["meta"];
  favorites: Set<string>;
  onToggleFavorite: (symbol: string) => void;
  onClose: () => void;
  onOpenChart?: (symbol: string) => void;
}): React.ReactElement {
  const fav = favorites.has(coin.symbol);
  const categoryMap = new Map(meta.categories.map((item) => [item.id, item.title]));
  const ecosystems = coin.eco.map((id) => meta.ecosystems.find((item) => item.id === id)).filter(Boolean);
  const exchanges = coin.ex
    .map((id) => meta.exchanges.find((item) => item.id === id))
    .filter((item): item is CryptoMetaItem => Boolean(item));
  const chartable = /^[A-Za-z0-9]{1,14}$/.test(coin.symbol);
  const cells: Array<{ label: string; value: CryptoTimeframeId }> = [
    { label: "15m", value: "m15" },
    { label: "1h", value: "h1" },
    { label: "4h", value: "h4" },
    { label: "24h", value: "h24" },
    { label: "7d", value: "d7" },
    { label: "30d", value: "d30" },
    { label: "1a", value: "y1" },
  ];
  return (
    <div
      className="absolute bottom-3 left-3 z-40 flex max-h-[min(76%,520px)] w-[calc(100%-24px)] max-w-[350px] flex-col overflow-hidden rounded-[14px] border border-line-strong bg-[#0D0F15]/96 shadow-[0_24px_70px_-18px_rgba(0,0,0,0.95)] backdrop-blur-md"
      role="dialog"
      aria-label={`Detalle de ${coin.name}`}
    >
      <header className="flex items-start gap-2.5 border-b border-line px-3.5 py-3">
        <CoinLogo coin={coin} size={36} className="mt-0.5 shadow-[0_4px_14px_rgba(0,0,0,0.5)]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-[13.5px] font-semibold leading-tight text-fg">{coin.name}</h3>
            <span className="num shrink-0 rounded-full border border-line bg-panel-2 px-1.5 py-px text-[9.5px] uppercase text-muted">
              {coin.symbol}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-dim">
            Rank #{coin.rank}
            {coin.stable ? " · stablecoin" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onToggleFavorite(coin.symbol)}
          title={fav ? "Quitar de favoritos" : "Añadir a favoritos"}
          aria-label={fav ? `Quitar ${coin.name} de favoritos` : `Añadir ${coin.name} a favoritos`}
          aria-pressed={fav}
          className={cn(
            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
            fav
              ? "border-amber-300/50 bg-amber-300/10 text-amber-300"
              : "border-line bg-panel-2 text-muted hover:text-fg",
          )}
        >
          <Star className={cn("h-3.5 w-3.5", fav && "fill-current")} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar detalle"
          aria-label="Cerrar detalle"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-line bg-panel-2 text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="num text-[20px] font-semibold leading-none tracking-tight text-fg">
            {formatCryptoPrice(coin.price)}
          </span>
          <span
            className="num text-[13px] font-semibold"
            style={{ color: perfColor(cryptoChange(coin, "h24")) }}
          >
            {formatCryptoPercent(cryptoChange(coin, "h24"))} 24h
          </span>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {cells.map((cell) => {
            const value = cryptoChange(coin, cell.value);
            return (
              <div
                key={cell.value}
                className="rounded-[8px] border border-line bg-panel-2/70 px-2 py-1.5"
              >
                <span className="block text-[9px] font-semibold uppercase tracking-[0.08em] text-dim">
                  {cell.label}
                </span>
                <span
                  className="num mt-0.5 block text-[11px] font-semibold"
                  style={{ color: cryptoToneColor(value) }}
                >
                  {formatCryptoPercent(value)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <div className="rounded-[8px] border border-line bg-panel-2/70 px-2 py-1.5">
            <span className="block text-[9px] font-semibold uppercase tracking-[0.08em] text-dim">
              Capitalización
            </span>
            <span className="num mt-0.5 block text-[11.5px] font-semibold text-fg">
              {formatCryptoUsd(coin.mcap)}
            </span>
          </div>
          <div className="rounded-[8px] border border-line bg-panel-2/70 px-2 py-1.5">
            <span className="block text-[9px] font-semibold uppercase tracking-[0.08em] text-dim">
              Volumen 24h
            </span>
            <span className="num mt-0.5 block text-[11.5px] font-semibold text-fg">
              {formatCryptoUsd(coin.vol)}
            </span>
          </div>
        </div>
        {coin.cat.length > 0 || ecosystems.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {coin.cat.map((id) => (
              <span
                key={`cat-${id}`}
                className="rounded-full border border-brand/30 bg-brand/10 px-2 py-0.5 text-[9.5px] font-medium text-brand"
              >
                {categoryMap.get(id) ?? `Categoría ${id}`}
              </span>
            ))}
            {ecosystems.map((item) =>
              item ? (
                <span
                  key={`eco-${item.id}`}
                  className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[9.5px] text-muted"
                >
                  {item.title}
                </span>
              ) : null,
            )}
          </div>
        ) : null}
        {exchanges.length > 0 ? (
          <div className="mt-3">
            <span className="block text-[9px] font-semibold uppercase tracking-[0.1em] text-dim">
              Exchanges
            </span>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {exchanges.map((exchange) => (
                <span
                  key={exchange.id}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-line bg-panel-2 px-2 py-1 text-[10px] text-muted"
                  title={exchange.title}
                >
                  {exchange.iconUrl ? (
                    <img
                      src={exchange.iconUrl}
                      alt=""
                      loading="lazy"
                      className="h-3.5 w-3.5 rounded-[3px] object-cover"
                    />
                  ) : null}
                  {exchange.title}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {onOpenChart ? (
        <footer className="shrink-0 border-t border-line px-3.5 py-2.5">
          <Button
            type="button"
            size="sm"
            disabled={!chartable}
            onClick={() => onOpenChart(`${coin.symbol.toUpperCase()}-USD`)}
            title={chartable ? `Abrir ${coin.symbol}-USD en Gráficos` : "Símbolo no disponible en Gráficos"}
            className="w-full gap-1.5"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Abrir en Gráficos
          </Button>
        </footer>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vista completa                                                      */
/* ------------------------------------------------------------------ */

function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div>
      <span className="mb-1.5 block text-[10px] font-medium text-dim">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={cn(
        "rounded-full border px-2.5 py-1 text-[10.5px] font-medium leading-4 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
        active
          ? "border-brand/45 bg-brand/15 text-brand"
          : "border-line bg-panel-2 text-muted hover:border-line-strong hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

export interface CryptoBubblesViewProps {
  onClose: () => void;
  onOpenChart?: (symbol: string) => void;
  /** Muestra los controles de ventana (minimizar, maximizar, cerrar) en escritorio. */
  desktop?: boolean;
}

/** Sección «Crypto Burbujas»: burbujas, lista y mapa de calor con filtros de mercado. */
export function CryptoBubblesView({
  onClose,
  onOpenChart,
  desktop = false,
}: CryptoBubblesViewProps): React.ReactElement {
  const [snapshot, setSnapshot] = React.useState<CryptoSnapshot | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadToken, setReloadToken] = React.useState(0);
  const [updatedAt, setUpdatedAt] = React.useState<number | null>(null);

  const [topMode, setTopMode] = React.useState<TopMode>("top");
  const [viz, setViz] = React.useState<VizMode>("bubbles");
  const [timeframe, setTimeframe] = React.useState<CryptoTimeframeId>("h24");
  const [movement, setMovement] = React.useState<Movement>("all");
  const [exchangeId, setExchangeId] = React.useState<number | null>(null);
  const [categoryId, setCategoryId] = React.useState<number | null>(null);
  const [ecosystemId, setEcosystemId] = React.useState<number | null>(null);
  const [query, setQuery] = React.useState("");
  const [showStable, setShowStable] = React.useState(false);
  const [page, setPage] = React.useState(0);
  const [favorites, setFavorites] = React.useState<string[]>(loadFavorites);
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await fetchCryptoSnapshot({ force: reloadToken > 0 });
        if (!active) return;
        setSnapshot(next);
        setUpdatedAt(Date.now());
        setError(null);
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [reloadToken]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selectedId !== null) {
        setSelectedId(null);
      } else if (filtersOpen) {
        setFiltersOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtersOpen, onClose, selectedId]);

  const favoriteSet = React.useMemo(() => new Set(favorites), [favorites]);
  const toggleFavorite = React.useCallback((symbol: string) => {
    setFavorites((current) => {
      const next = current.includes(symbol)
        ? current.filter((item) => item !== symbol)
        : [...current, symbol];
      saveFavorites(next);
      return next;
    });
  }, []);

  const coins = snapshot?.coins ?? [];
  const meta = snapshot?.meta;

  const filtered = React.useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("es-ES");
    return coins.filter((coin) => {
      if (topMode === "favorites" && !favoriteSet.has(coin.symbol)) return false;
      if (!showStable && coin.stable) return false;
      if (normalized) {
        const haystack = `${coin.symbol} ${coin.name}`.toLocaleLowerCase("es-ES");
        if (!haystack.includes(normalized)) return false;
      }
      if (movement !== "all") {
        const perf = cryptoChange(coin, timeframe);
        if (movement === "up" && !(perf != null && perf > 0)) return false;
        if (movement === "down" && !(perf != null && perf < 0)) return false;
      }
      if (exchangeId != null && !coin.ex.includes(exchangeId)) return false;
      if (categoryId != null && !coin.cat.includes(categoryId)) return false;
      if (ecosystemId != null && !coin.eco.includes(ecosystemId)) return false;
      return true;
    });
  }, [
    coins,
    topMode,
    favoriteSet,
    showStable,
    query,
    movement,
    timeframe,
    exchangeId,
    categoryId,
    ecosystemId,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageStart = safePage * PAGE_SIZE;
  const pageCoins = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const pageEnd = pageStart + pageCoins.length;
  const selectedCoin = React.useMemo(
    () => (selectedId == null ? null : coins.find((coin) => coin.id === selectedId) ?? null),
    [coins, selectedId],
  );

  const resetFilters = React.useCallback(() => {
    setMovement("all");
    setExchangeId(null);
    setCategoryId(null);
    setEcosystemId(null);
    setQuery("");
    setShowStable(false);
    setPage(0);
  }, []);

  const activeFilterCount =
    (movement !== "all" ? 1 : 0) +
    (exchangeId != null ? 1 : 0) +
    (categoryId != null ? 1 : 0) +
    (ecosystemId != null ? 1 : 0) +
    (showStable ? 1 : 0) +
    (query.trim() ? 1 : 0);

  const updatedLabel = updatedAt
    ? new Date(updatedAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[#06070B] text-fg"
      role="dialog"
      aria-modal="true"
      aria-label="Crypto Burbujas"
    >
      <header
        data-tauri-drag-region
        className="flex shrink-0 select-none flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-line bg-[#0B0D12]/95 px-3 py-2"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onClose}
            title="Volver a la app"
            aria-label="Volver a la app"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-brand/35 bg-brand/10 text-brand">
            <Bitcoin className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[13.5px] font-semibold leading-tight tracking-tight text-fg">
              Crypto Burbujas
            </h1>
            <p className="hidden truncate text-[9.5px] text-dim sm:block">
              CryptoHeatmap · CoinMarketCap
              {updatedLabel ? ` · ${updatedLabel}` : ""}
              {snapshot ? ` · ${snapshot.coins.length} monedas` : ""}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setRefreshing(true);
              setReloadToken((token) => token + 1);
            }}
            disabled={loading || refreshing}
            title="Actualizar datos"
            aria-label="Actualizar datos"
            className="h-8 gap-1.5 px-2.5 max-sm:px-2"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", (loading || refreshing) && "animate-spin")} aria-hidden="true" />
            <span className="max-sm:hidden">Actualizar</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-pressed={filtersOpen}
            className="relative h-8 gap-1.5 px-2.5 lg:hidden"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Filtros
            {activeFilterCount > 0 ? (
              <span className="num rounded-full bg-brand/20 px-1.5 text-[9.5px] text-brand">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
          {desktop ? (
            <WindowControls
              desktop={desktop}
              variant="inline"
              className="ml-1 border-l border-line/70 pl-2"
            />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              title="Cerrar Crypto Burbujas"
              aria-label="Cerrar Crypto Burbujas"
              className="h-8 w-8"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <section className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[radial-gradient(circle_at_50%_40%,rgba(34,197,94,0.05),transparent_60%)]">
          {loading && !snapshot ? (
            <div className="flex h-full flex-col items-center justify-center gap-3" aria-busy="true">
              <div className="flex items-center gap-2.5">
                {[64, 44, 80, 36, 56, 48, 72, 40].map((size, index) => (
                  <div
                    key={index}
                    className="animate-pulse rounded-full border border-line bg-white/[0.04]"
                    style={{ width: size, height: size }}
                  />
                ))}
              </div>
              <p className="text-[12px] text-muted">Cargando mercado cripto…</p>
            </div>
          ) : error && !snapshot ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
              <AlertTriangle className="h-6 w-6 text-down" aria-hidden="true" />
              <p className="text-[13px] font-medium text-fg">No se pudo cargar Crypto Burbujas</p>
              <p className="max-w-[360px] text-[11px] leading-relaxed text-muted [overflow-wrap:anywhere]">
                {error}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setLoading(true);
                  setReloadToken((token) => token + 1);
                }}
                className="mt-1 gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reintentar
              </Button>
            </div>
          ) : pageCoins.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
              <Bitcoin className="h-6 w-6 text-dim" aria-hidden="true" />
              <p className="text-[12.5px] text-muted">
                {topMode === "favorites" && favorites.length === 0
                  ? "Aún no tienes cripto favoritas"
                  : "Sin resultados con estos filtros"}
              </p>
              <p className="max-w-[320px] text-[10.5px] leading-relaxed text-dim">
                {topMode === "favorites" && favorites.length === 0
                  ? "Pulsa la estrella de una burbuja, de la lista o del detalle para añadirla."
                  : "Prueba con otro término, cambia de periodo o limpia los filtros."}
              </p>
              {topMode === "favorites" && favorites.length === 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setTopMode("top")}
                  className="mt-1"
                >
                  Ver Top
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    resetFilters();
                    if (topMode !== "top") setTopMode("top");
                  }}
                  className="mt-1"
                >
                  Limpiar filtros
                </Button>
              )}
            </div>
          ) : (
            <div className="absolute inset-0">
              {viz === "bubbles" ? (
                <BubbleCloud
                  coins={pageCoins}
                  timeframe={timeframe}
                  favorites={favoriteSet}
                  selectedId={selectedId}
                  onSelect={(coin) => setSelectedId(coin.id)}
                  onToggleFavorite={toggleFavorite}
                />
              ) : viz === "list" ? (
                <CoinList
                  coins={pageCoins}
                  timeframe={timeframe}
                  favorites={favoriteSet}
                  selectedId={selectedId}
                  onSelect={(coin) => setSelectedId(coin.id)}
                  onToggleFavorite={toggleFavorite}
                />
              ) : (
                <HeatMap
                  coins={pageCoins}
                  timeframe={timeframe}
                  selectedId={selectedId}
                  onSelect={(coin) => setSelectedId(coin.id)}
                />
              )}
            </div>
          )}

          {!loading && snapshot && pageCoins.length > 0 ? (
            <div className="pointer-events-none absolute bottom-2.5 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-line/70 bg-[#080A0E]/80 px-3 py-1 text-[9.5px] text-dim backdrop-blur-sm">
              <span>
                Tamaño = capitalización · Color ={" "}
                {CRYPTO_TIMEFRAMES.find((item) => item.id === timeframe)?.title.toLowerCase()}
              </span>
              <span className="num">
                {topMode === "favorites" ? "Favoritas" : "Top"} · {pageStart + 1}-
                {pageEnd} de {filtered.length}
              </span>
            </div>
          ) : null}
        </section>

        <aside
          className={cn(
            "absolute inset-0 z-30 flex w-full flex-col border-line bg-[#0A0C11] lg:static lg:z-auto lg:flex lg:w-[356px] lg:shrink-0 lg:border-l xl:w-[388px]",
            filtersOpen ? "flex" : "hidden",
          )}
          aria-label="Filtros de Crypto Burbujas"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 lg:hidden">
            <span className="text-[12.5px] font-semibold text-fg">Filtros</span>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              title="Cerrar filtros"
              aria-label="Cerrar filtros"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] border border-line bg-panel-2 text-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
                placeholder="Escribe para buscar…"
                aria-label="Buscar criptomoneda"
                className="h-9 w-full pl-9 pr-8 text-[12px]"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setPage(0);
                  }}
                  title="Limpiar búsqueda"
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-dim hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="mt-4">
              <span className="mb-2 block text-[10.5px] font-medium text-muted">Modo de vista</span>
              <div className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.06] bg-white/[0.035] p-1">
                {(
                  [
                    { id: "top" as const, label: "Top", icon: BarChart3 },
                    { id: "favorites" as const, label: "Favoritos", icon: Star },
                  ] as const
                ).map((item) => {
                  const active = topMode === item.id;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTopMode(item.id);
                        setPage(0);
                      }}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                        active ? "bg-white/[0.14] text-fg" : "text-muted hover:text-fg",
                      )}
                    >
                      <Icon
                        className={cn("h-3 w-3", item.id === "favorites" && active && "fill-current")}
                        aria-hidden="true"
                      />
                      {item.label}
                      {item.id === "favorites" && favorites.length > 0 ? (
                        <span className="num text-[9.5px] text-dim">{favorites.length}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1 rounded-[12px] border border-white/[0.06] bg-white/[0.035] p-1">
                {VIZ_OPTIONS.map((item) => {
                  const active = viz === item.id;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setViz(item.id)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] px-1.5 text-[10.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                        active ? "bg-white/[0.14] text-fg" : "text-muted hover:text-fg",
                      )}
                    >
                      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <span className="mb-2 block text-[10.5px] font-medium text-muted">Cambio de precio</span>
              <div className="grid grid-cols-7 gap-1 rounded-full border border-white/[0.06] bg-white/[0.035] p-1">
                {CRYPTO_TIMEFRAMES.map((item) => {
                  const active = timeframe === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTimeframe(item.id);
                        setPage(0);
                      }}
                      aria-pressed={active}
                      title={item.title}
                      className={cn(
                        "num h-7 rounded-full text-[10.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                        active ? "bg-white/[0.14] text-fg" : "text-muted hover:text-fg",
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 border-t border-line/70 pt-3.5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-fg">Filtros</h2>
                {activeFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-[10px] font-medium text-brand transition-colors hover:text-brand/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                  >
                    Limpiar ({activeFilterCount})
                  </button>
                ) : null}
              </div>
              <div className="flex flex-col gap-3">
                <FilterGroup label="Movimientos">
                  {(
                    [
                      { id: "all" as const, label: "Todas" },
                      { id: "up" as const, label: "Al alza" },
                      { id: "down" as const, label: "A la baja" },
                    ] as const
                  ).map((item) => (
                    <Chip
                      key={item.id}
                      active={movement === item.id}
                      onClick={() => {
                        setMovement(item.id);
                        setPage(0);
                      }}
                    >
                      {item.label}
                    </Chip>
                  ))}
                </FilterGroup>

                {meta && meta.exchanges.length > 0 ? (
                  <FilterGroup label="Exchange">
                    <Chip
                      active={exchangeId == null}
                      onClick={() => {
                        setExchangeId(null);
                        setPage(0);
                      }}
                    >
                      Todas
                    </Chip>
                    {meta.exchanges.map((item) => (
                      <Chip
                        key={item.id}
                        active={exchangeId === item.id}
                        onClick={() => {
                          setExchangeId(exchangeId === item.id ? null : item.id);
                          setPage(0);
                        }}
                      >
                        {item.title}
                      </Chip>
                    ))}
                  </FilterGroup>
                ) : null}

                {meta && meta.categories.length > 0 ? (
                  <FilterGroup label="Categoría">
                    <Chip
                      active={categoryId == null}
                      onClick={() => {
                        setCategoryId(null);
                        setPage(0);
                      }}
                    >
                      Todas
                    </Chip>
                    {meta.categories.map((item) => (
                      <Chip
                        key={item.id}
                        active={categoryId === item.id}
                        onClick={() => {
                          setCategoryId(categoryId === item.id ? null : item.id);
                          setPage(0);
                        }}
                      >
                        {item.title}
                      </Chip>
                    ))}
                  </FilterGroup>
                ) : null}

                {meta && meta.ecosystems.length > 0 ? (
                  <FilterGroup label="Ecosistema">
                    <Chip
                      active={ecosystemId == null}
                      onClick={() => {
                        setEcosystemId(null);
                        setPage(0);
                      }}
                    >
                      Todas
                    </Chip>
                    {meta.ecosystems.map((item) => (
                      <Chip
                        key={item.id}
                        active={ecosystemId === item.id}
                        onClick={() => {
                          setEcosystemId(ecosystemId === item.id ? null : item.id);
                          setPage(0);
                        }}
                      >
                        {item.title}
                      </Chip>
                    ))}
                  </FilterGroup>
                ) : null}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-line/70 pt-3.5">
              <span className="text-[11px] text-muted">Página</span>
              <div className="flex items-center gap-1">
                {totalPages > 1 ? (
                  <button
                    type="button"
                    onClick={() => setPage(Math.max(0, safePage - 1))}
                    disabled={safePage === 0}
                    title="Página anterior"
                    aria-label="Página anterior"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-line bg-panel-2 text-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <span className="num rounded-[7px] bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand">
                  {pageCoins.length === 0 ? "0" : `${pageStart + 1}-${pageEnd}`}
                </span>
                {totalPages > 1 ? (
                  <button
                    type="button"
                    onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))}
                    disabled={safePage >= totalPages - 1}
                    title="Página siguiente"
                    aria-label="Página siguiente"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-line bg-panel-2 text-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                {totalPages > 1 ? (
                  <span className="num ml-1 text-[9.5px] text-dim">de {filtered.length}</span>
                ) : null}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-[11px] text-muted">Mostrar stablecoins</span>
              <button
                type="button"
                role="switch"
                aria-checked={showStable}
                aria-label="Mostrar stablecoins"
                onClick={() => {
                  setShowStable((value) => !value);
                  setPage(0);
                }}
                className={cn(
                  "relative inline-flex h-[19px] w-[34px] shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
                  showStable
                    ? "border-brand/50 bg-brand/80"
                    : "border-line-strong bg-white/[0.08]",
                )}
              >
                <span
                  className={cn(
                    "absolute top-1/2 h-[13px] w-[13px] -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform duration-150",
                    showStable ? "translate-x-[17px]" : "translate-x-[2px]",
                  )}
                />
              </button>
            </div>

            <div className="mt-4 border-t border-line/70 pt-3.5">
              <h2 className="text-[12px] font-semibold text-fg">Apariencia de las burbujas</h2>
              <p className="mt-1 text-[10px] leading-relaxed text-dim">
                El tamaño representa la capitalización; el color, la variación del periodo elegido.
                En la vista de lista o mapa de calor el filtro de favoritos también se aplica.
              </p>
            </div>
          </div>
        </aside>

        {selectedCoin && meta ? (
          <CoinDetail
            key={selectedCoin.id}
            coin={selectedCoin}
            meta={meta}
            favorites={favoriteSet}
            onToggleFavorite={toggleFavorite}
            onClose={() => setSelectedId(null)}
            onOpenChart={onOpenChart}
          />
        ) : null}
      </div>
    </div>
  );
}
