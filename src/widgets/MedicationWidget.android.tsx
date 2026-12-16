import {
  Column,
  LinearProgressIndicator,
  Row,
  Spacer,
  Text,
} from '@expo/ui/jetpack-compose';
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
  MedicationWidgetProps,
  ProfileMedicationWidgetData,
  WidgetProfileConfig,
} from './types';

const INITIAL_DATA: ProfileMedicationWidgetData = {
  profileId: 'profile_self',
  profileName: '本人',
  profileRelation: '自己',
  profileColor: '#0D9488',
  dateStr: '',
  totalCount: 0,
  takenCount: 0,
  skippedCount: 0,
  pendingCount: 0,
  lowStockCount: 0,
  items: [],
};

const INITIAL_PROPS: MedicationWidgetProps = {
  activeProfileId: 'profile_self',
  byProfileId: {
    profile_self: INITIAL_DATA,
  },
};

function MedicationWidgetAndroidLayout(
  props: MedicationWidgetProps,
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
  const doneColor = '#059669';
  const warnColor = '#D97706';
  const dangerColor = '#DC2626';
  const trackColor = isDark ? '#334155' : '#E2E8F0';

  if (!data) {
    const fallbackUrl = 'bloodcareapp:///medications';
    const openFallbackModifier: ModifierConfig = { $type: 'openURL', url: fallbackUrl };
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
          今日用药提醒
        </Text>
        <Spacer modifiers={[height(8)]} />
        <Text color={textMain} maxLines={1} overflow="ellipsis" style={{ fontSize: 13, fontWeight: 'bold' }}>
          所选成员档案未同步或已移除
        </Text>
        <Spacer modifiers={[height(4)]} />
        <Text color={textSub} maxLines={2} overflow="ellipsis" style={{ fontSize: 11 }}>
          打开 App 切换成员或同步用药数据
        </Text>
      </Column>
    );
  }

  const deepLinkUrl = `bloodcareapp:///medications?profileId=${encodeURIComponent(data.profileId)}`;
  const openCardModifier: ModifierConfig = { $type: 'openURL', url: deepLinkUrl };
  const profileBadgeColor = data.profileColor || primary;
  const doneCount = data.takenCount + data.skippedCount;
  const progressValue =
    data.totalCount > 0 ? Math.min(1, Math.max(0, doneCount / data.totalCount)) : 0;
  const allCompleted = data.totalCount > 0 && data.pendingCount === 0;
  const progressText = data.totalCount === 0 ? '无安排' : `${data.takenCount}/${data.totalCount} 已服`;
  const visibleItems = data.items.slice(0, 3);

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
          今日用药
        </Text>
        <Spacer modifiers={[width(6)]} />
        <Text
          color={allCompleted ? doneColor : textMain}
          maxLines={1}
          style={{ fontSize: 12, fontWeight: 'bold' }}>
          {progressText}
        </Text>
      </Row>

      {data.totalCount > 0 ? (
        <>
          <Spacer modifiers={[height(6)]} />
          <LinearProgressIndicator
            progress={progressValue}
            color={allCompleted ? doneColor : primary}
            trackColor={trackColor}
            modifiers={[fillMaxWidth(), height(6), cornerRadius(3)]}
          />
        </>
      ) : null}

      <Spacer modifiers={[height(8)]} />

      <Column
        modifiers={[
          fillMaxWidth(),
          background(cardSurface),
          cornerRadius(12),
          padding(10, 8, 10, 8),
        ]}>
        {visibleItems.length === 0 ? (
          <>
            <Text color={textMain} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
              今日无待服计划
            </Text>
            <Spacer modifiers={[height(2)]} />
            <Text color={textSub} maxLines={2} overflow="ellipsis" style={{ fontSize: 11 }}>
              轻点管理「{data.profileName}」的长期用药方案
            </Text>
          </>
        ) : (
          visibleItems.map((item, idx) => {
            const isTaken = item.status === 'taken';
            const isSkipped = item.status === 'skipped';
            const badgeBg = isTaken
              ? isDark
                ? '#064E3B'
                : '#D1FAE5'
              : isSkipped
                ? isDark
                  ? '#334155'
                  : '#E2E8F0'
                : isDark
                  ? '#134E4A'
                  : '#CCFBF1';
            const badgeFg = isTaken ? doneColor : isSkipped ? textSub : primary;
            const statusText = isTaken ? '已服' : isSkipped ? '跳过' : '待服';

            return (
              <Row
                key={`${item.time}_${item.name}_${idx}`}
                modifiers={[fillMaxWidth(), padding(0, 2, 0, 2)]}
                verticalAlignment="center">
                <Text
                  color={badgeFg}
                  maxLines={1}
                  modifiers={[background(badgeBg), cornerRadius(8), padding(6, 1, 6, 1)]}
                  style={{ fontSize: 10, fontWeight: 'bold' }}>
                  {statusText}
                </Text>
                <Spacer modifiers={[width(6)]} />
                <Text
                  color={isTaken ? textSub : primary}
                  maxLines={1}
                  style={{ fontSize: 11, fontWeight: 'bold' }}>
                  {item.time}
                </Text>
                <Spacer modifiers={[width(6)]} />
                <Text
                  color={isTaken ? textSub : textMain}
                  maxLines={1}
                  overflow="ellipsis"
                  style={{ fontSize: 12, fontWeight: '600' }}>
                  {item.dosageText ? `${item.name} · ${item.dosageText}` : item.name}
                </Text>
              </Row>
            );
          })
        )}

        {data.items.length > 3 ? (
          <Text color={textSub} maxLines={1} style={{ fontSize: 10 }}>
            还有 {data.items.length - 3} 项安排…
          </Text>
        ) : null}
      </Column>

      {data.holdWarningTitle ? (
        <>
          <Spacer modifiers={[height(4)]} />
          <Text color={warnColor} maxLines={1} overflow="ellipsis" style={{ fontSize: 10, fontWeight: 'bold' }}>
            今日「{data.holdWarningTitle}」暂缓晨药
          </Text>
        </>
      ) : data.lowStockText ? (
        <>
          <Spacer modifiers={[height(4)]} />
          <Text color={dangerColor} maxLines={1} overflow="ellipsis" style={{ fontSize: 10, fontWeight: 'bold' }}>
            {data.lowStockText}
          </Text>
        </>
      ) : null}
    </Column>
  );
}

export default createWidget<MedicationWidgetProps, WidgetProfileConfig>(
  'MedicationWidget',
  MedicationWidgetAndroidLayout,
  INITIAL_PROPS
);
