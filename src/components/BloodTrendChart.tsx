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
import { findNearestEventForDate, parseValidDateUtc } from '@/db/database';
import type { HealthEvent, TrendPoint } from '@/types/domain';

export interface TrendMilestone {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  kind: 'event' | 'medication';
}

interface BloodTrendChartProps {
  indicatorCode: string;
  indicatorName: string;
  points: TrendPoint[];
  milestones?: TrendMilestone[];
  events?: HealthEvent[];
}

export function BloodTrendChart({
  indicatorCode,
  indicatorName,
  points,
  milestones = [],
  events = [],
}: BloodTrendChartProps) {
  const palette = useAppPalette();
  const [chartWidth, setChartWidth] = useState(320);
  const [selectedIndex, setSelectedIndex] = useState<number>(Math.max(0, points.length - 1));
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIndex(Math.max(0, points.length - 1));
    setSelectedMilestoneId(null);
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

  const height = 236;
  const padLeft = 46;
  const padRight = 22;
  const padTop = 28;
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
  const selectedEventRelation = selected ? findNearestEventForDate(selected.reportDate, events) : null;

  // Map milestone dates onto the chart X-axis using piecewise-linear interpolation between report points
  const pointUtcs = points.map((p) => parseValidDateUtc(p.reportDate));
  const firstUtc = pointUtcs[0];
  const lastUtc = pointUtcs[pointUtcs.length - 1];

  const rawPlotted: Array<{ milestone: TrendMilestone; x: number; isPriorEdge: boolean }> = [];
  let closestPrior: { milestone: TrendMilestone; utc: number } | null = null;
  const priorMilestones: TrendMilestone[] = [];

  for (const m of milestones) {
    const mUtc = parseValidDateUtc(m.date);
    if (mUtc === null || firstUtc === null || lastUtc === null) continue;

    if (mUtc < firstUtc) {
      priorMilestones.push(m);
      if (!closestPrior || mUtc > closestPrior.utc) {
        closestPrior = { milestone: m, utc: mUtc };
      }
      continue;
    }
    if (mUtc > lastUtc) continue;

    let mx = getX(0);
    if (points.length >= 2) {
      for (let i = 0; i < points.length - 1; i++) {
        const a = pointUtcs[i];
        const b = pointUtcs[i + 1];
        if (a !== null && b !== null && mUtc >= a && mUtc <= b) {
          const ratio = b > a ? (mUtc - a) / (b - a) : 0;
          mx = getX(i) + ratio * (getX(i + 1) - getX(i));
          break;
        }
      }
    }
    rawPlotted.push({ milestone: m, x: mx, isPriorEdge: false });
  }

  if (closestPrior && rawPlotted.every((pm) => pm.x > padLeft + 16)) {
    const samePriorDate = priorMilestones.filter((m) => m.date === closestPrior!.milestone.date);
    for (const pm of samePriorDate) {
      rawPlotted.unshift({
        milestone: pm,
        x: padLeft + 4,
        isPriorEdge: true,
      });
    }
  }

  // Group milestones sharing the same/nearby X coordinate so labels never overlap and taps show all of them
  rawPlotted.sort((a, b) => a.x - b.x);
  const groupedMilestones: Array<{
    groupId: string;
    x: number;
    isPriorEdge: boolean;
    items: TrendMilestone[];
  }> = [];

  for (const entry of rawPlotted) {
    const existing = groupedMilestones.find((g) => Math.abs(g.x - entry.x) < 18);
    if (existing) {
      if (!existing.items.some((item) => item.id === entry.milestone.id)) {
        existing.items.push(entry.milestone);
        existing.groupId = existing.items.map((item) => item.id).join('|');
      }
    } else {
      groupedMilestones.push({
        groupId: entry.milestone.id,
        x: entry.x,
        isPriorEdge: entry.isPriorEdge,
        items: [entry.milestone],
      });
    }
  }

  const activeGroup =
    groupedMilestones.find((g) => g.groupId === selectedMilestoneId) ?? null;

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

        {/* Event & medication milestone vertical markers (grouped by X position) */}
        {groupedMilestones.map((group, gIdx) => {
          const hasEvent = group.items.some((m) => m.kind === 'event');
          const allMedication = group.items.every((m) => m.kind === 'medication');
          const mColor = hasEvent ? '#7C3AED' : palette.info;
          const isActive = selectedMilestoneId === group.groupId;

          let shortLabel = '';
          if (group.items.length === 1) {
            const t = group.items[0].title;
            shortLabel = t.length > 5 ? `${t.slice(0, 5)}…` : t;
          } else if (allMedication) {
            shortLabel = `${group.items.length}项用药`;
          } else if (group.items.every((m) => m.kind === 'event')) {
            shortLabel = `${group.items.length}个事件`;
          } else {
            shortLabel = `${group.items.length}个节点`;
          }

          const nearLeft = group.x < padLeft + 38;
          const nearRight = group.x > padLeft + plotW - 38;
          const textAnchor = nearLeft ? 'start' : nearRight ? 'end' : 'middle';
          const textX = nearLeft
            ? Math.max(padLeft + 2, group.x - 4)
            : nearRight
              ? Math.min(padLeft + plotW - 2, group.x + 4)
              : group.x;
          const prevGroup = gIdx > 0 ? groupedMilestones[gIdx - 1] : null;
          const labelY = prevGroup && group.x - prevGroup.x < 68 && gIdx % 2 === 1 ? padTop - 17 : padTop - 7;

          return (
            <G key={group.groupId}>
              <Line
                x1={group.x}
                y1={padTop + 6}
                x2={group.x}
                y2={padTop + plotH}
                stroke={mColor}
                strokeWidth={isActive ? 2 : 1.2}
                strokeDasharray="3,3"
                opacity={isActive ? 0.95 : 0.7}
              />
              <Circle
                cx={group.x}
                cy={padTop + 5}
                r={group.items.length > 1 ? 7 : isActive ? 5 : 4}
                fill={mColor}
                stroke={palette.card}
                strokeWidth={1.5}
              />
              {group.items.length > 1 && (
                <SvgText
                  x={group.x}
                  y={padTop + 8}
                  fontSize={8}
                  fontWeight="800"
                  fill="#FFFFFF"
                  textAnchor="middle">
                  {group.items.length}
                </SvgText>
              )}
              <SvgText
                x={textX}
                y={labelY}
                fontSize={9}
                fontWeight={isActive ? '700' : '600'}
                fill={mColor}
                textAnchor={textAnchor}>
                {group.isPriorEdge ? `←${shortLabel}` : shortLabel}
              </SvgText>
            </G>
          );
        })}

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
        {groupedMilestones.map((group) => (
          <Pressable
            key={`mhit_${group.groupId}`}
            onPress={() =>
              setSelectedMilestoneId((prev) => (prev === group.groupId ? null : group.groupId))
            }
            accessibilityLabel={`查看节点 ${group.items.map((m) => m.title).join('、')}`}
            style={{
              position: 'absolute',
              left: group.x - 18,
              top: 0,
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
            {selectedEventRelation ? (
              <Text style={[styles.selectedRelation, { color: '#7C3AED' }]}>
                {selectedEventRelation.label}
              </Text>
            ) : null}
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

      {/* Selected milestone details bar (renders all items at this date) */}
      {activeGroup && (
        <View
          style={[
            styles.milestoneBar,
            {
              backgroundColor: activeGroup.items.some((m) => m.kind === 'event')
                ? 'rgba(124, 58, 237, 0.08)'
                : palette.infoSoft,
              borderColor: activeGroup.items.some((m) => m.kind === 'event')
                ? '#7C3AED'
                : palette.info,
              gap: 4,
            },
          ]}>
          {activeGroup.items.map((item) => (
            <Text
              key={item.id}
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: item.kind === 'event' ? '#7C3AED' : palette.info,
              }}>
              {item.kind === 'event' ? '事件节点' : '开始用药'} · {item.date} · {item.title}
            </Text>
          ))}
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
  selectedRelation: {
    fontSize: 11,
    fontWeight: '600',
  },
  selectedValue: {
    fontSize: 18,
    fontWeight: '700',
  },
  selectedUnit: {
    fontSize: 13,
    fontWeight: '400',
  },
  milestoneBar: {
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
});
