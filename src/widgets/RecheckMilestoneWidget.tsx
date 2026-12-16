import {
  AccessoryWidgetBackground,
  HStack,
  Image,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  multilineTextAlignment,
  padding,
  shapes,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type {
  ProfileRecheckMilestoneWidgetData,
  RecheckMilestoneWidgetProps,
  WidgetProfileConfig,
} from './types';

const INITIAL_DATA: ProfileRecheckMilestoneWidgetData = {
  profileId: 'profile_self',
  profileName: '本人',
  profileRelation: '自己',
  profileColor: '#0D9488',
  dateStr: '',
  recheckTitle: null,
  recheckDateStr: null,
  recheckTimeStr: null,
  recheckDays: null,
  recheckIsToday: false,
  recheckIsFuture: true,
  recheckBadgeText: '未安排',
  recheckSubText: '轻点添加复查提醒',
  milestoneTitle: null,
  milestoneDateStr: null,
  milestoneDays: null,
  milestoneIsToday: false,
  milestoneIsFuture: false,
  milestoneCountText: '未记录',
  milestoneBadgeText: null,
  milestoneColor: '#D97706',
};

const INITIAL_PROPS: RecheckMilestoneWidgetProps = {
  activeProfileId: 'profile_self',
  byProfileId: {
    profile_self: INITIAL_DATA,
  },
};

function RecheckMilestoneWidgetLayout(
  props: RecheckMilestoneWidgetProps,
  environment: WidgetEnvironment<WidgetProfileConfig>
) {
  'widget';

  const family = environment?.widgetFamily ?? 'systemSmall';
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
  const primary = '#0284C7';
  const warnColor = '#D97706';
  const dangerColor = '#DC2626';

  if (!data) {
    return (
      <VStack
        alignment="leading"
        spacing={6}
        modifiers={[
          padding({ all: 12 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL('bloodcareapp:///recheck-plans'),
        ]}>
        <HStack spacing={4}>
          <Image systemName="calendar" size={12} color={primary} />
          <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(primary)]}>
            复查与里程碑
          </Text>
        </HStack>
        <Spacer />
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(textMain)]}>
          所选成员档案不可用
        </Text>
        <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(2)]}>
          长按小组件编辑重新选择成员
        </Text>
      </VStack>
    );
  }

  const deepLinkUrl = data.recheckTitle
    ? `bloodcareapp:///recheck-plans?profileId=${encodeURIComponent(data.profileId)}`
    : `bloodcareapp:///?profileId=${encodeURIComponent(data.profileId)}`;
  const profileBadgeColor = data.profileColor || '#0D9488';
  const recheckAccent =
    data.recheckTitle == null
      ? textSub
      : data.recheckIsToday
        ? warnColor
        : !data.recheckIsFuture
          ? dangerColor
          : primary;

  if (family === 'accessoryCircular') {
    const circleValue =
      data.recheckDays != null
        ? String(data.recheckDays)
        : data.milestoneDays != null
          ? String(data.milestoneDays)
          : '--';
    const circleUnit =
      data.recheckDays != null
        ? data.recheckIsToday
          ? '今天'
          : data.recheckIsFuture
            ? '天后'
            : '逾期'
        : data.milestoneDays != null
          ? '天'
          : '复查';

    return (
      <ZStack
        modifiers={[
          containerBackground('#00000000', 'widget'),
          widgetURL(deepLinkUrl),
        ]}>
        <AccessoryWidgetBackground />
        <VStack alignment="center" spacing={0}>
          <Text
            modifiers={[
              font({ size: 18, weight: 'bold', design: 'rounded' }),
              multilineTextAlignment('center'),
              lineLimit(1),
            ]}>
            {circleValue}
          </Text>
          <Text modifiers={[font({ size: 10, weight: 'semibold' }), lineLimit(1)]}>
            {circleUnit}
          </Text>
        </VStack>
      </ZStack>
    );
  }

  if (family === 'accessoryRectangular') {
    return (
      <ZStack
        modifiers={[
          containerBackground('#00000000', 'widget'),
          widgetURL(deepLinkUrl),
        ]}>
        <AccessoryWidgetBackground />
        <VStack
          alignment="leading"
          spacing={2}
          modifiers={[
            padding({ horizontal: 8, vertical: 6 }),
            frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'leading' }),
          ]}>
          <HStack spacing={4}>
            <Image systemName="calendar" size={11} />
            <Text modifiers={[font({ size: 11, weight: 'bold' }), lineLimit(1)]}>
              {data.profileName} · {data.recheckTitle ?? '复查与里程碑'}
            </Text>
          </HStack>
          <Text modifiers={[font({ size: 12, weight: 'bold' }), lineLimit(1)]}>
            {data.recheckTitle ? `复查：${data.recheckBadgeText}` : '暂无复查日程'}
          </Text>
          {data.milestoneTitle ? (
            <Text modifiers={[font({ size: 11 }), lineLimit(1)]}>
              {data.milestoneTitle} · {data.milestoneCountText}
            </Text>
          ) : null}
        </VStack>
      </ZStack>
    );
  }

  if (family === 'systemMedium') {
    const milestoneAccent = data.milestoneColor || warnColor;
    return (
      <HStack
        alignment="top"
        spacing={10}
        modifiers={[
          padding({ all: 14 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL(deepLinkUrl),
        ]}>
        {/* Left: Next Recheck */}
        <VStack
          alignment="leading"
          spacing={6}
          modifiers={[
            padding({ all: 10 }),
            frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
            background(cardSurface, shapes.roundedRectangle({ cornerRadius: 12 })),
          ]}>
          <HStack spacing={4}>
            <Image systemName="calendar" size={11} color={primary} />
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
          </HStack>

          <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(textSub)]}>
            近期复查
          </Text>
          <Text
            modifiers={[
              font({ size: 13, weight: 'bold' }),
              foregroundStyle(textMain),
              lineLimit(1),
            ]}>
            {data.recheckTitle ?? '暂无复查安排'}
          </Text>
          <Spacer />
          <Text
            modifiers={[
              font({ size: 19, weight: 'bold', design: 'rounded' }),
              foregroundStyle(recheckAccent),
              lineLimit(1),
            ]}>
            {data.recheckBadgeText}
          </Text>
          <Text modifiers={[font({ size: 10 }), foregroundStyle(textSub), lineLimit(1)]}>
            {data.recheckSubText}
          </Text>
        </VStack>

        {/* Right: Top Milestone */}
        <VStack
          alignment="leading"
          spacing={6}
          modifiers={[
            padding({ all: 10 }),
            frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
            background(cardSurface, shapes.roundedRectangle({ cornerRadius: 12 })),
          ]}>
          <HStack spacing={4}>
            <Image systemName="sparkles" size={11} color={milestoneAccent} />
            <Text modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle(milestoneAccent)]}>
              康复里程碑
            </Text>
            {data.milestoneBadgeText ? (
              <Text
                modifiers={[
                  font({ size: 9, weight: 'bold' }),
                  foregroundStyle('#B45309'),
                  padding({ horizontal: 5, vertical: 1 }),
                  background('#FEF3C7', shapes.capsule()),
                  lineLimit(1),
                ]}>
                {data.milestoneBadgeText}
              </Text>
            ) : null}
          </HStack>

          <Text
            modifiers={[
              font({ size: 13, weight: 'bold' }),
              foregroundStyle(textMain),
              lineLimit(1),
            ]}>
            {data.milestoneTitle ?? '尚未记录事件'}
          </Text>
          <Spacer />
          <Text
            modifiers={[
              font({ size: 19, weight: 'bold', design: 'rounded' }),
              foregroundStyle(data.milestoneTitle ? milestoneAccent : textSub),
              lineLimit(1),
            ]}>
            {data.milestoneCountText}
          </Text>
          <Text modifiers={[font({ size: 10 }), foregroundStyle(textSub), lineLimit(1)]}>
            {data.milestoneDateStr ?? '轻点首页记录重要节点'}
          </Text>
        </VStack>
      </HStack>
    );
  }

  // systemSmall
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
        <Image systemName="calendar" size={12} color={primary} />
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

      <VStack alignment="leading" spacing={2}>
        <Text
          modifiers={[
            font({ size: 11, weight: 'semibold' }),
            foregroundStyle(textSub),
            lineLimit(1),
          ]}>
          {data.recheckTitle ?? '近期复查'}
        </Text>
        <Text
          modifiers={[
            font({ size: 21, weight: 'bold', design: 'rounded' }),
            foregroundStyle(recheckAccent),
            lineLimit(1),
          ]}>
          {data.recheckBadgeText}
        </Text>
        <Text modifiers={[font({ size: 10 }), foregroundStyle(textSub), lineLimit(1)]}>
          {data.recheckSubText}
        </Text>
      </VStack>

      <Spacer />

      {data.milestoneTitle ? (
        <HStack
          spacing={4}
          modifiers={[
            padding({ horizontal: 8, vertical: 5 }),
            frame({ maxWidth: Infinity, alignment: 'leading' }),
            background(cardSurface, shapes.roundedRectangle({ cornerRadius: 8 })),
          ]}>
          <Image systemName="heart.fill" size={10} color={data.milestoneColor || warnColor} />
          <Text
            modifiers={[
              font({ size: 10, weight: 'semibold' }),
              foregroundStyle(textMain),
              lineLimit(1),
            ]}>
            {data.milestoneTitle}
          </Text>
          <Spacer />
          <Text
            modifiers={[
              font({ size: 10, weight: 'bold' }),
              foregroundStyle(data.milestoneColor || warnColor),
              lineLimit(1),
            ]}>
            {data.milestoneCountText}
          </Text>
        </HStack>
      ) : null}
    </VStack>
  );
}

export default createWidget<RecheckMilestoneWidgetProps, WidgetProfileConfig>(
  'RecheckMilestoneWidget',
  RecheckMilestoneWidgetLayout,
  INITIAL_PROPS
);
