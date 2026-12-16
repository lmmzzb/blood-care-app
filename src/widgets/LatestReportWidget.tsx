import {
  HStack,
  Image,
  Spacer,
  Text,
  VStack,
} from '@expo/ui/swift-ui';
import {
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  shapes,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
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

function LatestReportWidgetLayout(
  props: LatestReportWidgetProps,
  environment: WidgetEnvironment<WidgetProfileConfig>
) {
  'widget';

  const family = environment?.widgetFamily ?? 'systemMedium';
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
    return (
      <VStack
        alignment="leading"
        spacing={6}
        modifiers={[
          padding({ all: 12 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL('bloodcareapp:///reports'),
        ]}>
        <HStack spacing={4}>
          <Image systemName="doc.text.fill" size={12} color={primary} />
          <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(primary)]}>
            最新检验指标
          </Text>
        </HStack>
        <Spacer />
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(textMain)]}>
          所选成员档案不可用
        </Text>
        <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(2)]}>
          请打开 App 切换成员或同步检验报告
        </Text>
      </VStack>
    );
  }

  const deepLinkUrl = data.reportId
    ? `bloodcareapp:///report/${encodeURIComponent(data.reportId)}?profileId=${encodeURIComponent(data.profileId)}`
    : `bloodcareapp:///reports?profileId=${encodeURIComponent(data.profileId)}`;
  const profileBadgeColor = data.profileColor || primary;

  if (!data.reportId || data.indicators.length === 0) {
    return (
      <VStack
        alignment="leading"
        spacing={6}
        modifiers={[
          padding({ all: 14 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL(deepLinkUrl),
        ]}>
        <HStack spacing={5}>
          <Image systemName="doc.text.fill" size={12} color={primary} />
          <Text
            modifiers={[
              font({ size: 10, weight: 'bold' }),
              foregroundStyle('#FFFFFF'),
              padding({ horizontal: 6, vertical: 2 }),
              background(profileBadgeColor, shapes.capsule()),
              lineLimit(1),
            ]}>
            {data.profileName}
          </Text>
          <Spacer />
        </HStack>
        <Spacer />
        <Text modifiers={[font({ size: 14, weight: 'bold' }), foregroundStyle(textMain)]}>
          暂无检验报告
        </Text>
        <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(2)]}>
          轻点打开「{data.profileName}」的检查报告页，支持 PDF / 识图导入
        </Text>
      </VStack>
    );
  }

  if (family === 'systemSmall') {
    const smallItems = data.indicators.slice(0, 3);
    return (
      <VStack
        alignment="leading"
        spacing={5}
        modifiers={[
          padding({ all: 12 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL(deepLinkUrl),
        ]}>
        <HStack spacing={4}>
          <Text
            modifiers={[
              font({ size: 10, weight: 'bold' }),
              foregroundStyle('#FFFFFF'),
              padding({ horizontal: 6, vertical: 2 }),
              background(profileBadgeColor, shapes.capsule()),
              lineLimit(1),
            ]}>
            {data.profileName}
          </Text>
          <Spacer />
          <Text modifiers={[font({ size: 10, weight: 'medium' }), foregroundStyle(textSub)]}>
            {data.reportDate?.slice(5) ?? ''}
          </Text>
        </HStack>

        <Text
          modifiers={[
            font({ size: 11, weight: 'bold' }),
            foregroundStyle(primary),
            lineLimit(1),
          ]}>
          {data.reportTypeLabel}
        </Text>

        <Spacer />

        <VStack alignment="leading" spacing={4}>
          {smallItems.map((item) => {
            const valColor =
              item.flag === 'high' ? highColor : item.flag === 'low' ? lowColor : textMain;
            const arrow = item.flag === 'high' ? ' ↑' : item.flag === 'low' ? ' ↓' : '';
            return (
              <HStack key={item.code} spacing={4}>
                <Text
                  modifiers={[
                    font({ size: 11, weight: 'medium' }),
                    foregroundStyle(textSub),
                    lineLimit(1),
                  ]}>
                  {item.name}
                </Text>
                <Spacer />
                <Text
                  modifiers={[
                    font({ size: 12, weight: 'bold', design: 'rounded' }),
                    foregroundStyle(valColor),
                    lineLimit(1),
                  ]}>
                  {item.valueText}
                  {arrow}
                </Text>
              </HStack>
            );
          })}
        </VStack>
      </VStack>
    );
  }

  const maxCount = family === 'systemLarge' ? 6 : 4;
  const visibleItems = data.indicators.slice(0, maxCount);
  const statusSummaryText =
    data.criticalCount > 0
      ? `重点警戒 ${data.criticalCount} 项`
      : data.abnormalCount > 0
        ? `异常 ${data.abnormalCount} 项`
        : '关键指标正常';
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

  return (
    <VStack
      alignment="leading"
      spacing={family === 'systemLarge' ? 8 : 6}
      modifiers={[
        padding({ horizontal: 14, vertical: family === 'systemLarge' ? 14 : 11 }),
        frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
        containerBackground(bgSurface, 'widget'),
        widgetURL(deepLinkUrl),
      ]}>
      <HStack spacing={6}>
        <Text
          modifiers={[
            font({ size: 10, weight: 'bold' }),
            foregroundStyle('#FFFFFF'),
            padding({ horizontal: 6, vertical: 2 }),
            background(profileBadgeColor, shapes.capsule()),
            lineLimit(1),
          ]}>
          {data.profileName}
        </Text>
        <Text
          modifiers={[
            font({ size: 12, weight: 'bold' }),
            foregroundStyle(textMain),
            lineLimit(1),
          ]}>
          {data.reportDate ? `${data.reportTypeLabel} · ${data.reportDate}` : data.reportTypeLabel}
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 10, weight: 'bold' }),
            foregroundStyle(statusFg),
            padding({ horizontal: 6, vertical: 2 }),
            background(statusBg, shapes.capsule()),
            lineLimit(1),
          ]}>
          {statusSummaryText}
        </Text>
      </HStack>

      {family === 'systemLarge' && data.hospitalName ? (
        <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(1)]}>
          {data.hospitalName} · 共 {data.totalValueCount} 项记录
        </Text>
      ) : null}

      <VStack
        alignment="leading"
        spacing={family === 'systemLarge' ? 7 : 4}
        modifiers={[
          padding({ horizontal: 10, vertical: family === 'systemLarge' ? 10 : 8 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          background(cardSurface, shapes.roundedRectangle({ cornerRadius: 12 })),
        ]}>
        {visibleItems.map((item) => {
          const valColor =
            item.flag === 'high' ? highColor : item.flag === 'low' ? lowColor : normalColor;
          const flagLabel = item.isCritical
            ? '警戒'
            : item.flag === 'high'
              ? '偏高 ↑'
              : item.flag === 'low'
                ? '偏低 ↓'
                : '正常';
          return (
            <HStack key={item.code} spacing={6}>
              <Text
                modifiers={[
                  font({ size: 12, weight: 'semibold' }),
                  foregroundStyle(textMain),
                  lineLimit(1),
                ]}>
                {item.name}
              </Text>
              <Spacer />
              <Text
                modifiers={[
                  font({ size: 13, weight: 'bold', design: 'rounded' }),
                  foregroundStyle(item.flag === 'normal' ? textMain : valColor),
                  lineLimit(1),
                ]}>
                {item.valueText}
              </Text>
              {item.unit ? (
                <Text modifiers={[font({ size: 10 }), foregroundStyle(textSub), lineLimit(1)]}>
                  {item.unit}
                </Text>
              ) : null}
              <Text
                modifiers={[
                  font({ size: 10, weight: 'bold' }),
                  foregroundStyle(valColor),
                  lineLimit(1),
                ]}>
                {flagLabel}
              </Text>
            </HStack>
          );
        })}
      </VStack>
    </VStack>
  );
}

export default createWidget<LatestReportWidgetProps, WidgetProfileConfig>(
  'LatestReportWidget',
  LatestReportWidgetLayout,
  INITIAL_PROPS
);
