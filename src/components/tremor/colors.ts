// Adaptado de Tremor Raw (Apache-2.0) — https://tremor.so
// Paleta mapeada a los tokens de Wattatrading (verde/rojo/ámbar de la terminal).

export type ColorUtility = "bg" | "stroke" | "fill" | "text";

export const chartColors = {
  up: { bg: "bg-up", stroke: "stroke-up", fill: "fill-up", text: "text-up" },
  down: {
    bg: "bg-down",
    stroke: "stroke-down",
    fill: "fill-down",
    text: "text-down",
  },
  brand: {
    bg: "bg-brand",
    stroke: "stroke-brand",
    fill: "fill-brand",
    text: "text-brand",
  },
  amber: {
    bg: "bg-warn",
    stroke: "stroke-warn",
    fill: "fill-warn",
    text: "text-warn",
  },
  blue: {
    bg: "bg-[#60A5FA]",
    stroke: "stroke-[#60A5FA]",
    fill: "fill-[#60A5FA]",
    text: "text-[#60A5FA]",
  },
} as const satisfies Record<string, Record<ColorUtility, string>>;

export type ChartColorKey = keyof typeof chartColors;

export const chartColorKeys: ChartColorKey[] = ["up", "down", "brand", "amber", "blue"];

export const constructCategoryColors = (
  categories: string[],
  colors: ChartColorKey[],
): Map<string, ChartColorKey> => {
  const categoryColors = new Map<string, ChartColorKey>();
  categories.forEach((category, index) => {
    categoryColors.set(category, colors[index % colors.length]);
  });
  return categoryColors;
};

export const getColorClassName = (
  color: ChartColorKey,
  type: ColorUtility,
): string => {
  return chartColors[color]?.[type] ?? "text-muted";
};

export const getYAxisDomain = (
  autoMinValue: boolean,
  minValue: number | undefined,
  maxValue: number | undefined,
): Array<number | string> => {
  const minDomain = autoMinValue ? "auto" : (minValue ?? 0);
  const maxDomain = maxValue ?? "auto";
  return [minDomain, maxDomain];
};
