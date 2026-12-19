// Tremor Spark Chart [v1.0.0] adaptado a los tokens de Wattatrading — https://tremor.so
/* eslint-disable @typescript-eslint/no-explicit-any */

import * as React from "react";
import {
  Area,
  AreaChart as RechartsAreaChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import {
  constructCategoryColors,
  getColorClassName,
  getYAxisDomain,
  chartColorKeys,
  type ChartColorKey,
} from "./colors";
import { cn } from "@/lib/utils";

export interface SparkAreaChartProps
  extends React.HTMLAttributes<HTMLDivElement> {
  data: Record<string, any>[];
  categories: string[];
  index: string;
  colors?: ChartColorKey[];
  autoMinValue?: boolean;
  minValue?: number;
  maxValue?: number;
  connectNulls?: boolean;
  fill?: "gradient" | "solid" | "none";
}

const SparkAreaChart = React.forwardRef<HTMLDivElement, SparkAreaChartProps>(
  (props, forwardedRef) => {
    const {
      data = [],
      categories = [],
      index,
      colors = chartColorKeys,
      autoMinValue = false,
      minValue,
      maxValue,
      connectNulls = false,
      className,
      fill = "gradient",
      ...other
    } = props;

    const categoryColors = constructCategoryColors(categories, colors);
    const yAxisDomain = getYAxisDomain(autoMinValue, minValue, maxValue);
    const areaId = React.useId();

    const getFillContent = (fillType: SparkAreaChartProps["fill"]) => {
      switch (fillType) {
        case "none":
          return <stop stopColor="currentColor" stopOpacity={0} />;
        case "solid":
          return <stop stopColor="currentColor" stopOpacity={0.28} />;
        case "gradient":
        default:
          return (
            <>
              <stop offset="5%" stopColor="currentColor" stopOpacity={0.38} />
              <stop offset="95%" stopColor="currentColor" stopOpacity={0} />
            </>
          );
      }
    };

    return (
      <div
        ref={forwardedRef}
        className={cn("h-12 w-28", className)}
        tremor-id="tremor-raw"
        {...other}
      >
        <ResponsiveContainer width="100%" height="100%">
          <RechartsAreaChart
            data={data}
            margin={{ bottom: 1, left: 1, right: 1, top: 1 }}
          >
            <XAxis hide dataKey={index} />
            <YAxis hide domain={yAxisDomain as any} />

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
                      {getFillContent(fill)}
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
                    strokeOpacity={1}
                    name={category}
                    type="linear"
                    dataKey={category}
                    stroke=""
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    isAnimationActive={false}
                    connectNulls={connectNulls}
                    fill={`url(#${categoryId})`}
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

SparkAreaChart.displayName = "SparkAreaChart";

export { SparkAreaChart };
