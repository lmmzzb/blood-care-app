import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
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
import { evaluateIndicatorAlert, formatIndicatorValue } from '@/constants/cbcIndicators';
import { useAppPalette } from '@/constants/palette';
import { findNearestEventForDate, parseValidDateUtc } from '@/db/database';
import type { HealthEvent, IndicatorAlertRule, TrendPoint } from '@/types/domain';

export type TrendMilestoneKind = 'event' | 'medication' | 'intervention' | 'dose_change' | 'course';

export interface TrendMilestone {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  kind: TrendMilestoneKind;
}

interface BloodTrendChartProps {
  indicatorCode: string;
  indicatorName: string;
  points: TrendPoint[];
  milestones?: TrendMilestone[];
  events?: HealthEvent[];
  alertRule?: IndicatorAlertRule | null;
  compact?: boolean;
  onPressCompact?: () => void;
}

function getMilestoneColor(kind: TrendMilestoneKind, fallbackInfo: string): string {
  if (kind === 'intervention') return '#EA580C';
  if (kind === 'course') return '#E11D48';
  if (kind === 'event') return '#7C3AED';
  if (kind === 'dose_change') return '#0D9488';
  return fallbackInfo;
}

function getMilestoneKindLabel(kind: TrendMilestoneKind): string {
  if (kind === 'intervention') return '输血/升白处置';
  if (kind === 'course') return '疗程方案';
  if (kind === 'event') return '里程碑事件';
  if (kind === 'dose_change') return '药物调量';
  return '开始用药';
}

export function BloodTrendChart({
  indicatorCode,
  indicatorName,
  points,
  milestones = [],
  events = [],
  alertRule = null,
  compact = false,
  onPressCompact,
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
      <Pressable
        disabled={!onPressCompact}
        onPress={onPressCompact}
        onLayout={handleLayout}
        style={[
          styles.emptyCard,
          compact && { padding: 14 },
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}>
        <Text style={[styles.emptyTitle, compact && { fontSize: 14 }, { color: palette.text }]}>
          暂无「{indicatorName}」记录
        </Text>
        {!compact && (
          <Text style={[styles.emptySub, { color: palette.textMuted }]}>
            导入或录入检查报告后，将在此自动生成随时间变化的趋势曲线。
          </Text>
        )}
      </Pressable>
    );
  }

  const height = compact ? 152 : 238;
  const innerWidth = Math.max(140, chartWidth - 2);
  const padLeft = 48;
  const padRight = 26;
  const padTop = compact ? 22 : 28;
  const padBottom = compact ? 28 : 38;
  const plotW = Math.max(140, innerWidth - padLeft - padRight);
  const plotH = height - padTop - padBottom;

  const latestPoint = points[points.length - 1];
  const prevPoint = points.length >= 2 ? points[points.length - 2] : null;
  const latestDelta = prevPoint ? latestPoint.value - prevPoint.value : null;
  const latestRefLow = latestPoint?.refLow;
  const latestRefHigh = latestPoint?.refHigh;

  const pointValues = points.map((p) => p.value);
  const rawDataMin = Math.min(...pointValues);
  const rawDataMax = Math.max(...pointValues);

  const numericValues = [...pointValues];
  if (!compact) {
    if (latestRefLow !== null && latestRefLow !== undefined) numericValues.push(latestRefLow);
    if (latestRefHigh !== null && latestRefHigh !== undefined) numericValues.push(latestRefHigh);
  }
  if (alertRule?.enabled) {
    if (alertRule.minCritical !== null && rawDataMin <= Math.max(alertRule.minCritical * 2.5, alertRule.minCritical + 30)) {
      numericValues.push(alertRule.minCritical);
    }
    if (alertRule.maxCritical !== null && rawDataMax >= alertRule.maxCritical * 0.6) {
      numericValues.push(alertRule.maxCritical);
    }
  }

  const rawMin = Math.min(...numericValues);
  const rawMax = Math.max(...numericValues);
  const span = rawMax - rawMin || Math.max(0.1, rawMax * 0.25);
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

  const yTicks = compact ? [minVal, maxVal] : [minVal, minVal + effectiveSpan / 2, maxVal];
  const hasRefBand =
    latestRefLow !== null &&
    latestRefLow !== undefined &&
    latestRefHigh !== null &&
    latestRefHigh !== undefined &&
    latestRefHigh > latestRefLow;

  const refTopY = hasRefBand ? Math.max(padTop, Math.min(padTop + plotH, getY(latestRefHigh!))) : 0;
  const refBottomY = hasRefBand
    ? Math.max(padTop, Math.min(padTop + plotH, getY(latestRefLow!)))
    : 0;

  const minCritY =
    alertRule?.enabled && alertRule.minCritical !== null ? getY(alertRule.minCritical) : null;
  const maxCritY =
    alertRule?.enabled && alertRule.maxCritical !== null ? getY(alertRule.maxCritical) : null;

  const selected = points[Math.min(selectedIndex, points.length - 1)];
  const selectedEval = selected
    ? evaluateIndicatorAlert(selected.value, selected.refLow, selected.refHigh, alertRule)
    : null;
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

  if (!compact && closestPrior && rawPlotted.every((pm) => pm.x > padLeft + 16)) {
    const samePriorDate = priorMilestones.filter((m) => m.date === closestPrior!.milestone.date);
    for (const pm of samePriorDate) {
      rawPlotted.unshift({
        milestone: pm,
        x: padLeft + 4,
        isPriorEdge: true,
      });
    }
  }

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

  const latestEval = evaluateIndicatorAlert(
    latestPoint.value,
    latestPoint.refLow,
    latestPoint.refHigh,
    alertRule
  );

  return (
    <Pressable
      disabled={!compact || !onPressCompact}
      onPress={onPressCompact}
      onLayout={handleLayout}
      style={[
        styles.card,
        compact && { paddingTop: 11, paddingBottom: 8 },
        {
          backgroundColor: palette.card,
          borderColor: latestEval.isCritical ? '#DC2626' : palette.border,
        },
      ]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, compact && { fontSize: 14 }, { color: palette.text }]}>
            {indicatorName} {compact ? `(${indicatorCode})` : '趋势'}
          </Text>
          {!compact && hasRefBand && (
            <Text style={[styles.refSubtitle, { color: palette.textSecondary }]}>
              参考区间：{latestRefLow} ~ {latestRefHigh} {selected.unit}
            </Text>
          )}
        </View>

        {compact ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text
              style={{
                fontSize: 15,
                fontWeight: '800',
                color: latestEval.isCritical ? '#DC2626' : palette.text,
              }}>
              {formatIndicatorValue(latestPoint.value, indicatorCode)}{' '}
              <Text style={{ fontSize: 10, fontWeight: '500', color: palette.textMuted }}>
                {latestPoint.unit}
              </Text>
            </Text>
            {latestDelta !== null && latestDelta !== 0 && (
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: latestDelta > 0 ? '#059669' : '#D97706',
                }}>
                {latestDelta > 0 ? '+' : ''}
                {formatIndicatorValue(latestDelta, indicatorCode)}
              </Text>
            )}
            <FlagBadge
              flag={latestPoint.flag}
              critical={latestEval.isCritical}
              criticalDirection={latestEval.criticalReason}
              compact
            />
          </View>
        ) : (
          <View style={styles.legendRow}>
            <View style={[styles.legendBox, { backgroundColor: 'rgba(16, 185, 129, 0.22)' }]} />
            <Text style={[styles.legendText, { color: palette.textSecondary }]}>正常带</Text>
            {alertRule?.enabled && (alertRule.minCritical !== null || alertRule.maxCritical !== null) && (
              <>
                <View style={[styles.legendLineRed]} />
                <Text style={[styles.legendText, { color: '#DC2626', fontWeight: '700' }]}>
                  警戒线
                </Text>
              </>
            )}
          </View>
        )}
      </View>

      <View style={{ position: 'relative', width: innerWidth, height }}>
        <Svg width={innerWidth} height={height}>
          <Defs>
            <LinearGradient id={`trendGrad_${indicatorCode}`} x1="0" y1="0" x2="0" y2="1">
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
          {hasRefBand && refBottomY > refTopY && (
            <G>
              <Rect
                x={padLeft}
                y={refTopY}
                width={plotW}
                height={Math.max(2, refBottomY - refTopY)}
                fill="rgba(16, 185, 129, 0.12)"
              />
              <Line
                x1={padLeft}
                y1={refTopY}
                x2={padLeft + plotW}
                y2={refTopY}
                stroke="#10B981"
                strokeWidth={1}
                strokeDasharray="4,4"
                opacity={0.55}
              />
              <Line
                x1={padLeft}
                y1={refBottomY}
                x2={padLeft + plotW}
                y2={refBottomY}
                stroke="#10B981"
                strokeWidth={1}
                strokeDasharray="4,4"
                opacity={0.55}
              />
            </G>
          )}

          {/* Personal Critical Threshold Red Dashed Lines */}
          {minCritY !== null && minCritY >= padTop - 2 && minCritY <= padTop + plotH + 2 && (
            <G>
              <Line
                x1={padLeft}
                y1={minCritY}
                x2={padLeft + plotW}
                y2={minCritY}
                stroke="#DC2626"
                strokeWidth={1.4}
                strokeDasharray="5,3"
              />
              <SvgText
                x={padLeft + plotW - 2}
                y={Math.max(padTop + 9, minCritY - 3)}
                fontSize={9}
                fontWeight="700"
                fill="#DC2626"
                textAnchor="end">
                警戒≤{alertRule?.minCritical}
              </SvgText>
            </G>
          )}
          {maxCritY !== null && maxCritY >= padTop - 2 && maxCritY <= padTop + plotH + 2 && (
            <G>
              <Line
                x1={padLeft}
                y1={maxCritY}
                x2={padLeft + plotW}
                y2={maxCritY}
                stroke="#DC2626"
                strokeWidth={1.4}
                strokeDasharray="5,3"
              />
              <SvgText
                x={padLeft + plotW - 2}
                y={Math.min(padTop + plotH - 3, maxCritY + 10)}
                fontSize={9}
                fontWeight="700"
                fill="#DC2626"
                textAnchor="end">
                警戒≥{alertRule?.maxCritical}
              </SvgText>
            </G>
          )}

          {/* Event / Intervention / Medication / Dose-change vertical markers */}
          {groupedMilestones.map((group, gIdx) => {
            const primaryItem =
              group.items.find((m) => m.kind === 'intervention') ??
              group.items.find((m) => m.kind === 'event') ??
              group.items.find((m) => m.kind === 'dose_change') ??
              group.items[0];
            const mColor = getMilestoneColor(primaryItem.kind, palette.info);
            const isActive = selectedMilestoneId === group.groupId;

            let shortLabel = '';
            if (group.items.length === 1) {
              const t = group.items[0].title;
              shortLabel = t.length > 5 ? `${t.slice(0, 5)}…` : t;
            } else if (group.items.some((m) => m.kind === 'intervention')) {
              shortLabel = `输血/处置(${group.items.length})`;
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
            const labelY =
              prevGroup && group.x - prevGroup.x < 68 && gIdx % 2 === 1
                ? padTop - 15
                : padTop - 6;

            return (
              <G key={group.groupId}>
                <Line
                  x1={group.x}
                  y1={padTop + 5}
                  x2={group.x}
                  y2={padTop + plotH}
                  stroke={mColor}
                  strokeWidth={isActive ? 2 : 1.2}
                  strokeDasharray="3,3"
                  opacity={isActive ? 0.95 : 0.72}
                />
                <Circle
                  cx={group.x}
                  cy={padTop + 4}
                  r={compact ? 3.5 : group.items.length > 1 ? 6.5 : isActive ? 5 : 4}
                  fill={mColor}
                  stroke={palette.card}
                  strokeWidth={1.2}
                />
                {!compact && (
                  <SvgText
                    x={textX}
                    y={labelY}
                    fontSize={9}
                    fontWeight={isActive ? '700' : '600'}
                    fill={mColor}
                    textAnchor={textAnchor}>
                    {group.isPriorEdge ? `←${shortLabel}` : shortLabel}
                  </SvgText>
                )}
              </G>
            );
          })}

          {/* Area & line */}
          {areaPath ? <Path d={areaPath} fill={`url(#trendGrad_${indicatorCode})`} /> : null}
          {points.length > 1 && (
            <Path
              d={linePath}
              fill="none"
              stroke={palette.primary}
              strokeWidth={compact ? 2 : 2.5}
            />
          )}

          {/* Points & X-axis labels */}
          {coords.map((c, idx) => {
            const isSelected = !compact && idx === Math.min(selectedIndex, points.length - 1);
            const ptEval = evaluateIndicatorAlert(
              c.point.value,
              c.point.refLow,
              c.point.refHigh,
              alertRule
            );
            const dotColor = ptEval.isCritical
              ? '#DC2626'
              : c.point.flag === 'high'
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
                  <Circle cx={c.x} cy={c.y} r={10} fill={dotColor} opacity={0.18} />
                )}
                <Circle
                  cx={c.x}
                  cy={c.y}
                  r={compact ? 3.5 : isSelected ? 6 : 4.5}
                  fill={dotColor}
                  stroke={palette.card}
                  strokeWidth={compact ? 1.5 : 2}
                />
                {showXLabel && (
                  <SvgText
                    x={c.x}
                    y={height - (compact ? 8 : 12)}
                    fontSize={compact ? 9 : 10}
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

        {!compact &&
          coords.map((c, idx) => (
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
        {!compact &&
          groupedMilestones.map((group) => (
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

      {/* Selected point details bar (Full chart only) */}
      {!compact && selected && (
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
          <FlagBadge
            flag={selected.flag}
            critical={selectedEval?.isCritical}
            criticalDirection={selectedEval?.criticalReason}
          />
        </View>
      )}

      {/* Selected milestone details bar */}
      {!compact && activeGroup && (
        <View
          style={[
            styles.milestoneBar,
            {
              backgroundColor: palette.cardAlt,
              borderColor: palette.border,
              gap: 4,
            },
          ]}>
          {activeGroup.items.map((item) => (
            <Text
              key={item.id}
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: getMilestoneColor(item.kind, palette.info),
              }}>
              [{getMilestoneKindLabel(item.kind)}] {item.date} · {item.title}
            </Text>
          ))}
        </View>
      )}
    </Pressable>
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
    gap: 8,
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
    flexShrink: 0,
    gap: 5,
    marginTop: 2,
  },
  legendBox: {
    width: 11,
    height: 11,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: '#10B981',
  },
  legendLineRed: {
    width: 12,
    height: 0,
    borderTopWidth: 2,
    borderColor: '#DC2626',
    marginLeft: 4,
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
    minWidth: 0,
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
