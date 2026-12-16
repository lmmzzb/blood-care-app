import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  paddingAll,
  width,
  type ModifierConfig,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type {
  LatestReportWidgetProps,
  ProfileReportWidgetData,
  WidgetProfileConfig,
} from './types';

const INITIAL_DATA: ProfileReportWidgetData = {
  profileId: 'profile_self',
  profileName: '本人',
  profileRelation: '自己',
  profileColor: '#0D9488',
  reportTypeLabel: '血常规',
  hospitalName: '',
  totalValueCount: 0,
  abnormalCount: 0,
  criticalCount: 0,
  indicators: [],
};

const INITIAL_PROPS: LatestReportWidgetProps = {
  activeProfileId: 'profile_self',
  byProfileId: {
    profile_self: INITIAL_DATA,
  },
};

function LatestReportWidgetAndroidLayout(
  props: LatestReportWidgetProps,
  environment: WidgetEnvironment<WidgetProfileConfig>
) {
  'widget';

  const isDark = environment?.colorScheme === 'dark';
  const configuredId = environment?.configuration?.profileId;
  const resolvedId =
    !configuredId || configuredId === 'follow_active'
      ? props?.activeProfileId
      : configuredId;
  const data = resolvedId && props?.byProfileId ? props.byProfileId[resolvedId] : undefined;

  const bgSurface = isDark ? '#0F172A' : '#F8FAFC';
  const cardSurface = isDark ? '#1E293B' : '#FFFFFF';
  const textMain = isDark ? '#F1F5F9' : '#0F172A';
  const textSub = isDark ? '#94A3B8' : '#64748B';
  const primary = '#0D9488';
  const highColor = '#DC2626';
  const lowColor = '#2563EB';
  const normalColor = '#059669';

  if (!data) {
    const openFallbackModifier: ModifierConfig = {
      $type: 'openURL',
      url: 'bloodcareapp:///reports',
    };
    return (
      <Column
        modifiers={[
          fillMaxSize(),
          background(bgSurface),
          cornerRadius(16),
          paddingAll(12),
          openFallbackModifier,
        ]}>
        <Text color={primary} style={{ fontSize: 12, fontWeight: 'bold' }}>
          最新检验指标
        </Text>
        <Spacer modifiers={[height(8)]} />
        <Text color={textMain} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
          所选成员档案不可用
        </Text>
        <Spacer modifiers={[height(4)]} />
        <Text color={textSub} maxLines={2} overflow="ellipsis" style={{ fontSize: 11 }}>
          请打开 App 切换成员或同步检验报告
        </Text>
      </Column>
    );
  }

  const deepLinkUrl = data.reportId
    ? `bloodcareapp:///report/${encodeURIComponent(data.reportId)}?profileId=${encodeURIComponent(data.profileId)}`
    : `bloodcareapp:///reports?profileId=${encodeURIComponent(data.profileId)}`;
  const openCardModifier: ModifierConfig = { $type: 'openURL', url: deepLinkUrl };
  const profileBadgeColor = data.profileColor || primary;

  if (!data.reportId || data.indicators.length === 0) {
    return (
      <Column
        modifiers={[
          fillMaxSize(),
          background(bgSurface),
          cornerRadius(16),
          paddingAll(12),
          openCardModifier,
        ]}>
        <Row modifiers={[fillMaxWidth()]} verticalAlignment="center">
          <Text
            color="#FFFFFF"
            maxLines={1}
            modifiers={[background(profileBadgeColor), cornerRadius(10), padding(7, 2, 7, 2)]}
            style={{ fontSize: 10, fontWeight: 'bold' }}>
            {data.profileName}
          </Text>
          <Spacer modifiers={[width(6)]} />
          <Text color={primary} maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>
            最新检验指标
          </Text>
        </Row>
        <Spacer modifiers={[height(10)]} />
        <Text color={textMain} maxLines={1} style={{ fontSize: 14, fontWeight: 'bold' }}>
          暂无检验报告
        </Text>
        <Spacer modifiers={[height(4)]} />
        <Text color={textSub} maxLines={2} overflow="ellipsis" style={{ fontSize: 11 }}>
          轻点打开「{data.profileName}」的检查报告页，支持 PDF / 识图导入
        </Text>
      </Column>
    );
  }

  const visibleItems = data.indicators.slice(0, 4);
  const statusSummaryText =
    data.criticalCount > 0
      ? `警戒 ${data.criticalCount}`
      : data.abnormalCount > 0
        ? `异常 ${data.abnormalCount}`
        : '正常';
  const statusBg =
    data.criticalCount > 0
      ? isDark
        ? '#7F1D1D'
        : '#FEE2E2'
      : data.abnormalCount > 0
        ? isDark
          ? '#78350F'
          : '#FEF3C7'
        : isDark
          ? '#064E3B'
          : '#D1FAE5';
  const statusFg =
    data.criticalCount > 0 ? highColor : data.abnormalCount > 0 ? '#D97706' : normalColor;
  const headerTitle = data.reportDate
    ? `${data.reportTypeLabel} · ${data.reportDate.slice(5)}`
    : data.reportTypeLabel;

  return (
    <Column
      modifiers={[
        fillMaxSize(),
        background(bgSurface),
        cornerRadius(16),
        paddingAll(12),
        openCardModifier,
      ]}>
      <Row modifiers={[fillMaxWidth()]} verticalAlignment="center">
        <Text
          color="#FFFFFF"
          maxLines={1}
          modifiers={[background(profileBadgeColor), cornerRadius(10), padding(7, 2, 7, 2)]}
          style={{ fontSize: 10, fontWeight: 'bold' }}>
          {data.profileName}
        </Text>
        <Spacer modifiers={[width(6)]} />
        <Text
          color={statusFg}
          maxLines={1}
          modifiers={[background(statusBg), cornerRadius(8), padding(6, 1, 6, 1)]}
          style={{ fontSize: 10, fontWeight: 'bold' }}>
          {statusSummaryText}
        </Text>
        <Spacer modifiers={[width(6)]} />
        <Text color={textMain} maxLines={1} overflow="ellipsis" style={{ fontSize: 12, fontWeight: 'bold' }}>
          {headerTitle}
        </Text>
      </Row>

      <Spacer modifiers={[height(8)]} />

      <Column
        modifiers={[
          fillMaxWidth(),
          background(cardSurface),
          cornerRadius(12),
          padding(10, 7, 10, 7),
        ]}>
        {visibleItems.map((item) => {
          const valColor =
            item.flag === 'high' ? highColor : item.flag === 'low' ? lowColor : normalColor;
          const flagLabel = item.isCritical
            ? '警戒'
            : item.flag === 'high'
              ? '偏高↑'
              : item.flag === 'low'
                ? '偏低↓'
                : '正常';
          const flagBg =
            item.flag === 'high'
              ? isDark
                ? '#7F1D1D'
                : '#FEE2E2'
              : item.flag === 'low'
                ? isDark
                  ? '#1E3A8A'
                  : '#DBEAFE'
                : isDark
                  ? '#064E3B'
                  : '#D1FAE5';

          return (
            <Row
              key={item.code}
              modifiers={[fillMaxWidth(), padding(0, 2, 0, 2)]}
              verticalAlignment="center">
              <Text
                color={valColor}
                maxLines={1}
                modifiers={[background(flagBg), cornerRadius(8), padding(5, 1, 5, 1)]}
                style={{ fontSize: 10, fontWeight: 'bold' }}>
                {flagLabel}
              </Text>
              <Spacer modifiers={[width(6)]} />
              <Text color={valColor} maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>
                {item.unit ? `${item.valueText} ${item.unit}` : item.valueText}
              </Text>
              <Spacer modifiers={[width(6)]} />
              <Text color={textMain} maxLines={1} overflow="ellipsis" style={{ fontSize: 12, fontWeight: '600' }}>
                {item.name}
              </Text>
            </Row>
          );
        })}
      </Column>
    </Column>
  );
}

export default createWidget<LatestReportWidgetProps, WidgetProfileConfig>(
  'LatestReportWidget',
  LatestReportWidgetAndroidLayout,
  INITIAL_PROPS
);
