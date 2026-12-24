import type {
  AppearanceSettings,
  ColorSchemeId,
  DensityId,
  RadiusId,
  ThemeId,
} from "@/lib/types";

export interface ThemeOption {
  id: ThemeId;
  label: string;
  description: string;
  /** Muestras de color: [fondo, panel, texto, acento]. */
  swatches: [string, string, string, string];
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "cyber",
    label: "Cyberpunk",
    description: "Verde neón sobre azul noche. El aspecto original de la terminal.",
    swatches: ["#0a0b0f", "#171a22", "#edf0f5", "#22c55e"],
  },
  {
    id: "midnight",
    label: "Medianoche",
    description: "Negro puro para pantallas OLED, con el máximo contraste.",
    swatches: ["#000000", "#101013", "#f4f4f5", "#22c55e"],
  },
  {
    id: "light",
    label: "Claro",
    description: "Fondo luminoso y sombras suaves para oficina o luz de día.",
    swatches: ["#f3f5f9", "#ffffff", "#0f172a", "#0e7490"],
  },
  {
    id: "gold",
    label: "Dorado",
    description: "Oscuro cálido con acentos oro y ámbar.",
    swatches: ["#0c0a07", "#1a1610", "#f5efe2", "#d4a64a"],
  },
  {
    id: "abyss",
    label: "Abisal",
    description: "Azul petróleo profundo con paneles de vidrio, verde menta y rosa empolvado.",
    swatches: ["#0b2233", "#1a4055", "#eaf4f8", "#72e3bf"],
  },
];

export const COLOR_SCHEME_OPTIONS: Array<{
  id: ColorSchemeId;
  label: string;
  description: string;
  up: string;
  down: string;
}> = [
  {
    id: "classic",
    label: "Clásico",
    description: "Verde para subidas y rojo para bajadas.",
    up: "#22c55e",
    down: "#ef4444",
  },
  {
    id: "colorblind",
    label: "Accesible",
    description: "Azul para subidas y naranja para bajadas; apto para daltonismo.",
    up: "#3b82f6",
    down: "#f97316",
  },
  {
    id: "mono",
    label: "Monocromo",
    description: "Sin color: claro y gris para las variaciones.",
    up: "#e2e8f0",
    down: "#7c8698",
  },
];

export const DENSITY_OPTIONS: Array<{
  id: DensityId;
  label: string;
  description: string;
}> = [
  {
    id: "compact",
    label: "Compacta",
    description: "Más contenido en pantalla, con controles y textos más ajustados.",
  },
  {
    id: "normal",
    label: "Normal",
    description: "Escala estándar de la interfaz.",
  },
  {
    id: "spacious",
    label: "Amplia",
    description: "Textos y controles más grandes, pensada para pantallas grandes.",
  },
];

export const RADIUS_OPTIONS: Array<{
  id: RadiusId;
  label: string;
  description: string;
}> = [
  {
    id: "sharp",
    label: "Rectos",
    description: "Esquinas mínimas, aspecto técnico.",
  },
  {
    id: "soft",
    label: "Suaves",
    description: "Redondeo moderado, el equilibrio por defecto.",
  },
  {
    id: "round",
    label: "Redondeados",
    description: "Esquinas muy redondeadas, un aspecto más orgánico.",
  },
];

/** Escribe la apariencia elegida como atributos data-* en <html>. */
export function applyAppearanceToDocument(appearance: AppearanceSettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", appearance.theme);
  root.setAttribute("data-scheme", appearance.colorScheme);
  root.setAttribute("data-density", appearance.density);
  root.setAttribute("data-radius", appearance.radius);
  root.setAttribute("data-glow", appearance.glow ? "on" : "off");
}
