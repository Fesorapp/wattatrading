// Tremor AreaChart [v1.0.0] adaptado a los tokens de Wattatrading — https://tremor.so
/* eslint-disable @typescript-eslint/no-explicit-any */

import * as React from "react";
import {
  Area,
  AreaChart as RechartsAreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  chartColorKeys,
  constructCategoryColors,
  getColorClassName,
  getYAxisDomain,
  type ChartColorKey,
} from "./colors";
import { cn } from "@/lib/utils";

export interface TremorAreaChartProps
  extends React.HTMLAttributes<HTMLDivElement> {
  data: Record<string, any>[];
  index: string;
  categories: string[];
  colors?: ChartColorKey[];
  valueFormatter?: (value: number) => string;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showGridLines?: boolean;
  yAxisWidth?: number;
  showTooltip?: boolean;
  autoMinValue?: boolean;
  minValue?: number;
  maxValue?: number;
  tickGap?: number;
  fill?: "gradient" | "solid" | "none";
}

function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  valueFormatter: (value: number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-[10px] border border-line-strong bg-panel-3 px-3 py-2 text-[11px] shadow-[0_14px_36px_-14px_rgba(0,0,0,0.9)]">
      <p className="mb-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-dim">
        {label}
      </p>
      {payload.map((item, index) => {
        const value = typeof item.value === "number" ? item.value : Number(item.value);
        return (
          <p
            key={`${item.dataKey}-${index}`}
            className="num whitespace-nowrap text-[12px] font-medium text-fg"
          >
            {valueFormatter(value)}
          </p>
        );
      })}
    </div>
  );
}

const AreaChart = React.forwardRef<HTMLDivElement, TremorAreaChartProps>(
  (props, ref) => {
    const {
      data = [],
      index,
      categories = [],
      colors = chartColorKeys,
      valueFormatter = (value: number) => value.toString(),
      showXAxis = true,
      showYAxis = true,
      showGridLines = true,
      yAxisWidth = 52,
      showTooltip = true,
      autoMinValue = false,
      minValue,
      maxValue,
      tickGap = 18,
      fill = "gradient",
      className,
      ...other
    } = props;

    const categoryColors = constructCategoryColors(categories, colors);
    const yAxisDomain = getYAxisDomain(autoMinValue, minValue, maxValue);
    const areaId = React.useId();

    const getFillContent = () => {
      switch (fill) {
        case "none":
          return <stop stopColor="currentColor" stopOpacity={0} />;
        case "solid":
          return <stop stopColor="currentColor" stopOpacity={0.25} />;
        case "gradient":
        default:
          return (
            <>
              <stop offset="5%" stopColor="currentColor" stopOpacity={0.32} />
              <stop offset="95%" stopColor="currentColor" stopOpacity={0} />
            </>
          );
      }
    };

    return (
      <div
        ref={ref}
        className={cn("h-56 w-full", className)}
        tremor-id="tremor-raw"
        {...other}
      >
        <ResponsiveContainer width="100%" height="100%">
          <RechartsAreaChart
            data={data}
            margin={{ bottom: showXAxis ? 4 : 0, left: 0, right: 0, top: 6 }}
          >
            {showGridLines ? (
              <CartesianGrid
                vertical={false}
                stroke="rgba(255,255,255,0.055)"
                strokeWidth={1}
              />
            ) : null}
            <XAxis
              hide={!showXAxis}
              dataKey={index}
              tickLine={false}
              axisLine={false}
              minTickGap={tickGap}
              tick={{ fontSize: 10, fill: "#5B6376", fontFamily: "Geist Mono Variable" }}
              tickMargin={8}
            />
            <YAxis
              width={yAxisWidth}
              hide={!showYAxis}
              axisLine={false}
              tickLine={false}
              type="number"
              domain={yAxisDomain as any}
              tick={{ fontSize: 10, fill: "#5B6376", fontFamily: "Geist Mono Variable" }}
              tickFormatter={(value: number) => valueFormatter(value)}
            />
            <Tooltip
              wrapperStyle={{ outline: "none" }}
              isAnimationActive={false}
              cursor={{ stroke: "rgba(255,255,255,0.16)", strokeWidth: 1 }}
              content={({ active, payload, label }: any) => (
                <ChartTooltip
                  active={active}
                  payload={payload}
                  label={String(label ?? "")}
                  valueFormatter={valueFormatter}
                />
              )}
            />
            {categories.map((category) => {
              const categoryId = `${areaId}-${category.replace(/[^a-zA-Z0-9]/g, "")}`;
              return (
                <React.Fragment key={category}>
                  <defs>
                    <linearGradient
                      className={cn(
                        getColorClassName(
                          categoryColors.get(category) as ChartColorKey,
                          "text",
                        ),
                      )}
                      id={categoryId}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      {getFillContent()}
                    </linearGradient>
                  </defs>
                  <Area
                    className={cn(
                      getColorClassName(
                        categoryColors.get(category) as ChartColorKey,
                        "stroke",
                      ),
                    )}
                    dot={false}
                    activeDot={{
                      r: 3.5,
                      strokeWidth: 0,
                      fill: "#EDF0F5",
                    }}
                    name={category}
                    type="linear"
                    dataKey={category}
                    stroke=""
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    isAnimationActive={false}
                    fill={showTooltip ? `url(#${categoryId})` : `url(#${categoryId})`}
                  />
                </React.Fragment>
              );
            })}
          </RechartsAreaChart>
        </ResponsiveContainer>
      </div>
    );
  },
);

AreaChart.displayName = "AreaChart";

export { AreaChart };
