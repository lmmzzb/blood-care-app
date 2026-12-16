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
  recheckIsToday: false,
  recheckIsFuture: true,
  recheckBadgeText: '未安排',
  recheckSubText: '轻点添加复查提醒',
  milestoneIsToday: false,
  milestoneIsFuture: false,
  milestoneCountText: '未记录',
  milestoneColor: '#D97706',
};

const INITIAL_PROPS: RecheckMilestoneWidgetProps = {
  activeProfileId: 'profile_self',
  byProfileId: {
    profile_self: INITIAL_DATA,
  },
};

function RecheckMilestoneWidgetAndroidLayout(
  props: RecheckMilestoneWidgetProps,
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
  const primary = '#0284C7';
  const warnColor = '#D97706';
  const dangerColor = '#DC2626';

  if (!data) {
    const openFallbackModifier: ModifierConfig = {
      $type: 'openURL',
      url: 'bloodcareapp:///recheck-plans',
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
          复查与里程碑
        </Text>
        <Spacer modifiers={[height(8)]} />
        <Text color={textMain} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
          所选成员档案不可用
        </Text>
        <Spacer modifiers={[height(4)]} />
        <Text color={textSub} maxLines={2} overflow="ellipsis" style={{ fontSize: 11 }}>
          请打开 App 切换成员或同步复查日程
        </Text>
      </Column>
    );
  }

  const deepLinkUrl = data.recheckTitle
    ? `bloodcareapp:///recheck-plans?profileId=${encodeURIComponent(data.profileId)}`
    : `bloodcareapp:///?profileId=${encodeURIComponent(data.profileId)}`;
  const openCardModifier: ModifierConfig = { $type: 'openURL', url: deepLinkUrl };
  const profileBadgeColor = data.profileColor || '#0D9488';
  const recheckAccent =
    data.recheckTitle == null
      ? textSub
      : data.recheckIsToday
        ? warnColor
        : !data.recheckIsFuture
          ? dangerColor
          : primary;
  const milestoneAccent = data.milestoneColor || warnColor;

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
          复查与康复里程碑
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
        <Row modifiers={[fillMaxWidth()]} verticalAlignment="center">
          <Text color={primary} maxLines={1} style={{ fontSize: 11, fontWeight: 'bold' }}>
            近期复查
          </Text>
          <Spacer modifiers={[width(6)]} />
          <Text color={recheckAccent} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
            {data.recheckBadgeText}
          </Text>
          <Spacer modifiers={[width(6)]} />
          <Text color={textMain} maxLines={1} overflow="ellipsis" style={{ fontSize: 12, fontWeight: '600' }}>
            {data.recheckTitle ?? '暂无复查安排'}
          </Text>
        </Row>
        <Spacer modifiers={[height(2)]} />
        <Text color={textSub} maxLines={1} overflow="ellipsis" style={{ fontSize: 10 }}>
          {data.recheckSubText}
        </Text>
      </Column>

      <Spacer modifiers={[height(6)]} />

      <Column
        modifiers={[
          fillMaxWidth(),
          background(cardSurface),
          cornerRadius(12),
          padding(10, 7, 10, 7),
        ]}>
        <Row modifiers={[fillMaxWidth()]} verticalAlignment="center">
          <Text color={milestoneAccent} maxLines={1} style={{ fontSize: 11, fontWeight: 'bold' }}>
            里程碑
          </Text>
          <Spacer modifiers={[width(6)]} />
          <Text
            color={data.milestoneTitle ? milestoneAccent : textSub}
            maxLines={1}
            style={{ fontSize: 13, fontWeight: 'bold' }}>
            {data.milestoneCountText}
          </Text>
          {data.milestoneBadgeText ? (
            <>
              <Spacer modifiers={[width(6)]} />
              <Text
                color="#B45309"
                maxLines={1}
                modifiers={[background('#FEF3C7'), cornerRadius(8), padding(5, 1, 5, 1)]}
                style={{ fontSize: 9, fontWeight: 'bold' }}>
                {data.milestoneBadgeText}
              </Text>
            </>
          ) : null}
          <Spacer modifiers={[width(6)]} />
          <Text color={textMain} maxLines={1} overflow="ellipsis" style={{ fontSize: 12, fontWeight: '600' }}>
            {data.milestoneTitle ?? '尚未记录事件'}
          </Text>
        </Row>
        <Spacer modifiers={[height(2)]} />
        <Text color={textSub} maxLines={1} overflow="ellipsis" style={{ fontSize: 10 }}>
          {data.milestoneDateStr ?? '轻点首页记录重要节点'}
        </Text>
      </Column>
    </Column>
  );
}

export default createWidget<RecheckMilestoneWidgetProps, WidgetProfileConfig>(
  'RecheckMilestoneWidget',
  RecheckMilestoneWidgetAndroidLayout,
  INITIAL_PROPS
);
