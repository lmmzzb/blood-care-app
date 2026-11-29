import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { FlagBadge } from '@/components/FlagBadge';
import { formatIndicatorValue } from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import type { TrendPoint } from '@/types/domain';

interface BloodTrendChartProps {
  indicatorCode: string;
  indicatorName: string;
  points: TrendPoint[];
}

export function BloodTrendChart({
  indicatorCode,
  indicatorName,
  points,
}: BloodTrendChartProps) {
  const palette = useAppPalette();
  const [chartWidth, setChartWidth] = useState(320);
  const [selectedIndex, setSelectedIndex] = useState<number>(Math.max(0, points.length - 1));

  useEffect(() => {
    setSelectedIndex(Math.max(0, points.length - 1));
  }, [indicatorCode, points.length]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 120) setChartWidth(w);
  };

  if (points.length === 0) {
    return (
      <View
        onLayout={handleLayout}
        style={[styles.emptyCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <Text style={[styles.emptyTitle, { color: palette.text }]}>暂无「{indicatorName}」记录</Text>
        <Text style={[styles.emptySub, { color: palette.textMuted }]}>
          导入或录入血常规报告后，将在此自动生成随时间变化的趋势曲线。
        </Text>
      </View>
    );
  }

  const height = 230;
  const padLeft = 46;
  const padRight = 22;
  const padTop = 22;
  const padBottom = 38;
  const plotW = Math.max(140, chartWidth - padLeft - padRight);
  const plotH = height - padTop - padBottom;

  const latestRefLow = points[points.length - 1]?.refLow;
  const latestRefHigh = points[points.length - 1]?.refHigh;

  const numericValues = points.map((p) => p.value);
  if (latestRefLow !== null && latestRefLow !== undefined) numericValues.push(latestRefLow);
  if (latestRefHigh !== null && latestRefHigh !== undefined) numericValues.push(latestRefHigh);

  const rawMin = Math.min(...numericValues);
  const rawMax = Math.max(...numericValues);
  const span = rawMax - rawMin || Math.max(1, rawMax * 0.2);
  const minVal = Math.max(0, rawMin - span * 0.16);
  const maxVal = rawMax + span * 0.16;
  const effectiveSpan = maxVal - minVal || 1;

  const getX = (idx: number) => {
    if (points.length === 1) return padLeft + plotW / 2;
    return padLeft + (idx / (points.length - 1)) * plotW;
  };

  const getY = (val: number) => {
    const ratio = (val - minVal) / effectiveSpan;
    return padTop + plotH - ratio * plotH;
  };

  const coords = points.map((p, i) => ({
    x: getX(i),
    y: getY(p.value),
    point: p,
  }));

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [minVal, minVal + effectiveSpan / 2, maxVal];
  const hasRefBand =
    latestRefLow !== null &&
    latestRefLow !== undefined &&
    latestRefHigh !== null &&
    latestRefHigh !== undefined &&
    latestRefHigh > latestRefLow;

  const refTopY = hasRefBand ? getY(latestRefHigh!) : 0;
  const refBottomY = hasRefBand ? getY(latestRefLow!) : 0;
  const selected = points[Math.min(selectedIndex, points.length - 1)];

  return (
    <View
      onLayout={handleLayout}
      style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.title, { color: palette.text }]}>{indicatorName} 趋势</Text>
          {hasRefBand && (
            <Text style={[styles.refSubtitle, { color: palette.textSecondary }]}>
              参考区间：{latestRefLow} ~ {latestRefHigh} {selected.unit}
            </Text>
          )}
        </View>
        <View style={styles.legendRow}>
          <View style={[styles.legendBox, { backgroundColor: 'rgba(16, 185, 129, 0.22)' }]} />
          <Text style={[styles.legendText, { color: palette.textSecondary }]}>正常区间</Text>
        </View>
      </View>

      <View style={{ position: 'relative', width: chartWidth, height }}>
        <Svg width={chartWidth} height={height}>
        <Defs>
          <LinearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={palette.primary} stopOpacity="0.22" />
            <Stop offset="1" stopColor={palette.primary} stopOpacity="0.01" />
          </LinearGradient>
        </Defs>

        {/* Horizontal grid + Y ticks */}
        {yTicks.map((tick, idx) => {
          const y = getY(tick);
          return (
            <G key={idx}>
              <Line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotW}
                y2={y}
                stroke={palette.border}
                strokeWidth={1}
                strokeDasharray="3,3"
              />
              <SvgText
                x={padLeft - 6}
                y={y + 4}
                fontSize={10}
                fill={palette.textMuted}
                textAnchor="end">
                {formatIndicatorValue(tick, indicatorCode)}
              </SvgText>
            </G>
          );
        })}

        {/* Normal reference band */}
        {hasRefBand && (
          <G>
            <Rect
              x={padLeft}
              y={refTopY}
              width={plotW}
              height={Math.max(2, refBottomY - refTopY)}
              fill="rgba(16, 185, 129, 0.13)"
            />
            <Line
              x1={padLeft}
              y1={refTopY}
              x2={padLeft + plotW}
              y2={refTopY}
              stroke="#10B981"
              strokeWidth={1}
              strokeDasharray="4,4"
              opacity={0.65}
            />
            <Line
              x1={padLeft}
              y1={refBottomY}
              x2={padLeft + plotW}
              y2={refBottomY}
              stroke="#10B981"
              strokeWidth={1}
              strokeDasharray="4,4"
              opacity={0.65}
            />
          </G>
        )}

        {/* Area & line */}
        {areaPath ? <Path d={areaPath} fill="url(#trendAreaGrad)" /> : null}
        {points.length > 1 && (
          <Path d={linePath} fill="none" stroke={palette.primary} strokeWidth={2.5} />
        )}

        {/* Points & X-axis labels */}
        {coords.map((c, idx) => {
          const isSelected = idx === Math.min(selectedIndex, points.length - 1);
          const dotColor =
            c.point.flag === 'high'
              ? palette.high
              : c.point.flag === 'low'
                ? palette.low
                : palette.primary;

          const showXLabel =
            points.length <= 5 ||
            idx === 0 ||
            idx === points.length - 1 ||
            idx === Math.floor(points.length / 2);

          return (
            <G key={`${c.point.reportId}_${idx}`}>
              {isSelected && (
                <Circle
                  cx={c.x}
                  cy={c.y}
                  r={10}
                  fill={dotColor}
                  opacity={0.18}
                />
              )}
              <Circle
                cx={c.x}
                cy={c.y}
                r={isSelected ? 6 : 4.5}
                fill={dotColor}
                stroke={palette.card}
                strokeWidth={2}
              />
              {showXLabel && (
                <SvgText
                  x={c.x}
                  y={height - 12}
                  fontSize={10}
                  fill={isSelected ? palette.text : palette.textMuted}
                  fontWeight={isSelected ? '700' : '400'}
                  textAnchor="middle">
                  {c.point.reportDate.slice(5)}
                </SvgText>
              )}
            </G>
          );
        })}
        </Svg>
        {coords.map((c, idx) => (
          <Pressable
            key={`hit_${c.point.reportId}_${idx}`}
            onPress={() => setSelectedIndex(idx)}
            accessibilityLabel={`查看 ${c.point.reportDate} 数据点`}
            style={{
              position: 'absolute',
              left: c.x - 18,
              top: c.y - 18,
              width: 36,
              height: 36,
              borderRadius: 18,
            }}
          />
        ))}
      </View>

      {/* Selected point details bar */}
      {selected && (
        <View
          style={[
            styles.selectedBar,
            { backgroundColor: palette.cardAlt, borderColor: palette.border },
          ]}>
          <View style={styles.selectedLeft}>
            <Text style={[styles.selectedDate, { color: palette.textSecondary }]}>
              {selected.reportDate} · {selected.hospitalName}
            </Text>
            <Text style={[styles.selectedValue, { color: palette.text }]}>
              {formatIndicatorValue(selected.value, indicatorCode)}{' '}
              <Text style={[styles.selectedUnit, { color: palette.textSecondary }]}>
                {selected.unit}
              </Text>
            </Text>
          </View>
          <FlagBadge flag={selected.flag} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingTop: 16,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  refSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  legendBox: {
    width: 12,
    height: 12,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: '#10B981',
  },
  legendText: {
    fontSize: 11,
  },
  selectedBar: {
    marginHorizontal: 14,
    marginTop: 6,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  selectedLeft: {
    flex: 1,
    gap: 2,
  },
  selectedDate: {
    fontSize: 12,
  },
  selectedValue: {
    fontSize: 18,
    fontWeight: '700',
  },
  selectedUnit: {
    fontSize: 13,
    fontWeight: '400',
  },
});
