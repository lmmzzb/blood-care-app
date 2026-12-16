import {
  AccessoryWidgetBackground,
  HStack,
  Image,
  ProgressView,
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
  padding,
  shapes,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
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
  nextDoseTime: null,
  nextDoseName: null,
  nextDoseDosage: null,
  holdWarningTitle: null,
  lowStockCount: 0,
  lowStockText: null,
  items: [],
};

const INITIAL_PROPS: MedicationWidgetProps = {
  activeProfileId: 'profile_self',
  byProfileId: {
    profile_self: INITIAL_DATA,
  },
};

function MedicationWidgetLayout(
  props: MedicationWidgetProps,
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
  const primary = '#0D9488';
  const warnColor = '#D97706';
  const dangerColor = '#DC2626';

  if (!data) {
    const fallbackUrl = 'bloodcareapp:///medications';
    return (
      <VStack
        alignment="leading"
        spacing={6}
        modifiers={[
          padding({ all: 12 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL(fallbackUrl),
        ]}>
        <HStack spacing={5}>
          <Image systemName="pills.fill" size={13} color={primary} />
          <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(primary)]}>
            今日用药提醒
          </Text>
        </HStack>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 13, weight: 'semibold' }),
            foregroundStyle(textMain),
            lineLimit(2),
          ]}>
          所选成员档案未同步或已移除
        </Text>
        <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(2)]}>
          长按小组件编辑选择成员，或打开 App 同步数据
        </Text>
      </VStack>
    );
  }

  const deepLinkUrl = `bloodcareapp:///medications?profileId=${encodeURIComponent(data.profileId)}`;
  const profileBadgeColor = data.profileColor || primary;
  const doneCount = data.takenCount + data.skippedCount;
  const progressValue =
    data.totalCount > 0 ? Math.min(1, Math.max(0, doneCount / data.totalCount)) : 0;
  const allCompleted = data.totalCount > 0 && data.pendingCount === 0;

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
            <Image systemName="pills.fill" size={11} />
            <Text modifiers={[font({ size: 12, weight: 'bold' }), lineLimit(1)]}>
              {data.profileName} · 今日用药
            </Text>
            <Spacer />
            <Text modifiers={[font({ size: 12, weight: 'bold', design: 'rounded' })]}>
              {data.totalCount === 0 ? '无安排' : `${data.takenCount}/${data.totalCount}`}
            </Text>
          </HStack>
          {data.holdWarningTitle ? (
            <Text modifiers={[font({ size: 11, weight: 'semibold' }), lineLimit(1)]}>
              先空腹抽血：暂缓晨药
            </Text>
          ) : data.totalCount === 0 ? (
            <Text modifiers={[font({ size: 11 }), lineLimit(1)]}>今日暂无待服计划</Text>
          ) : allCompleted ? (
            <Text modifiers={[font({ size: 11, weight: 'medium' }), lineLimit(1)]}>
              今日全部用药已完成
            </Text>
          ) : (
            <Text modifiers={[font({ size: 11 }), lineLimit(1)]}>
              下顿 {data.nextDoseTime ?? '--:--'} · {data.nextDoseName ?? '待服'}
            </Text>
          )}
        </VStack>
      </ZStack>
    );
  }

  if (family === 'systemMedium') {
    const visibleItems = data.items.slice(0, 3);
    return (
      <HStack
        alignment="top"
        spacing={12}
        modifiers={[
          padding({ all: 14 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
          containerBackground(bgSurface, 'widget'),
          widgetURL(deepLinkUrl),
        ]}>
        <VStack
          alignment="leading"
          spacing={6}
          modifiers={[frame({ maxWidth: 145, maxHeight: Infinity, alignment: 'topLeading' })]}>
          <HStack spacing={5}>
            <Image systemName="pills.fill" size={12} color={primary} />
            <Text
              modifiers={[
                font({ size: 11, weight: 'bold' }),
                foregroundStyle('#FFFFFF'),
                padding({ horizontal: 6, vertical: 2 }),
                background(profileBadgeColor, shapes.capsule()),
                lineLimit(1),
              ]}>
              {data.profileName}
            </Text>
          </HStack>

          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(textSub)]}>
            今日用药进度
          </Text>

          <HStack alignment="firstTextBaseline" spacing={4}>
            <Text
              modifiers={[
                font({ size: 24, weight: 'bold', design: 'rounded' }),
                foregroundStyle(allCompleted ? '#059669' : textMain),
              ]}>
              {data.totalCount === 0 ? '无安排' : `${data.takenCount}/${data.totalCount}`}
            </Text>
            {data.totalCount > 0 ? (
              <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(textSub)]}>
                已服
              </Text>
            ) : null}
          </HStack>

          {data.totalCount > 0 ? (
            <ProgressView
              value={progressValue}
              modifiers={[tint(allCompleted ? '#059669' : primary)]}
            />
          ) : null}

          <Spacer />

          {data.holdWarningTitle ? (
            <Text
              modifiers={[
                font({ size: 10, weight: 'bold' }),
                foregroundStyle(warnColor),
                lineLimit(2),
              ]}>
              今日「{data.holdWarningTitle}」暂缓晨药
            </Text>
          ) : data.lowStockText ? (
            <Text
              modifiers={[
                font({ size: 10, weight: 'bold' }),
                foregroundStyle(dangerColor),
                lineLimit(2),
              ]}>
              {data.lowStockText}
            </Text>
          ) : (
            <Text modifiers={[font({ size: 10 }), foregroundStyle(textSub), lineLimit(1)]}>
              {data.dateStr || '轻点前往打卡'}
            </Text>
          )}
        </VStack>

        <VStack
          alignment="leading"
          spacing={6}
          modifiers={[
            padding({ all: 10 }),
            frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
            background(cardSurface, shapes.roundedRectangle({ cornerRadius: 12 })),
          ]}>
          {visibleItems.length === 0 ? (
            <VStack
              alignment="leading"
              spacing={4}
              modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'leading' })]}>
              <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(textMain)]}>
                今日无待服计划
              </Text>
              <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(2)]}>
                轻点查看或管理「{data.profileName}」的长期用药方案
              </Text>
            </VStack>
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
              const badgeFg = isTaken ? '#059669' : isSkipped ? textSub : primary;
              const statusText = isTaken ? '已服' : isSkipped ? '跳过' : '待服';

              return (
                <HStack key={`${item.time}_${item.name}_${idx}`} spacing={6}>
                  <Text
                    modifiers={[
                      font({ size: 11, weight: 'bold', design: 'monospaced' }),
                      foregroundStyle(isTaken ? textSub : primary),
                    ]}>
                    {item.time}
                  </Text>
                  <Text
                    modifiers={[
                      font({ size: 12, weight: 'semibold' }),
                      foregroundStyle(isTaken ? textSub : textMain),
                      lineLimit(1),
                    ]}>
                    {item.name}
                  </Text>
                  <Spacer />
                  <Text
                    modifiers={[
                      font({ size: 10, weight: 'bold' }),
                      foregroundStyle(badgeFg),
                      padding({ horizontal: 6, vertical: 2 }),
                      background(badgeBg, shapes.capsule()),
                    ]}>
                    {statusText}
                  </Text>
                </HStack>
              );
            })
          )}
          {data.items.length > 3 ? (
            <Text modifiers={[font({ size: 10 }), foregroundStyle(textSub)]}>
              还有 {data.items.length - 3} 项安排…
            </Text>
          ) : null}
        </VStack>
      </HStack>
    );
  }

  // systemSmall
  return (
    <VStack
      alignment="leading"
      spacing={6}
      modifiers={[
        padding({ all: 12 }),
        frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
        containerBackground(bgSurface, 'widget'),
        widgetURL(deepLinkUrl),
      ]}>
      <HStack spacing={4}>
        <Image systemName="pills.fill" size={12} color={primary} />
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
        <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(textSub)]}>
          今日用药
        </Text>
        <Text
          modifiers={[
            font({ size: 22, weight: 'bold', design: 'rounded' }),
            foregroundStyle(allCompleted ? '#059669' : textMain),
            lineLimit(1),
          ]}>
          {data.totalCount === 0 ? '无安排' : `${data.takenCount}/${data.totalCount}`}
        </Text>
      </VStack>

      {data.totalCount > 0 ? (
        <ProgressView
          value={progressValue}
          modifiers={[tint(allCompleted ? '#059669' : primary)]}
        />
      ) : null}

      <Spacer />

      {data.holdWarningTitle ? (
        <Text
          modifiers={[
            font({ size: 11, weight: 'bold' }),
            foregroundStyle(warnColor),
            lineLimit(2),
          ]}>
          先空腹抽血，暂缓晨药
        </Text>
      ) : data.totalCount === 0 ? (
        <Text modifiers={[font({ size: 11 }), foregroundStyle(textSub), lineLimit(2)]}>
          轻点管理用药计划
        </Text>
      ) : allCompleted ? (
        <Text
          modifiers={[
            font({ size: 11, weight: 'semibold' }),
            foregroundStyle('#059669'),
            lineLimit(2),
          ]}>
          今日用药已全部完成
        </Text>
      ) : (
        <VStack alignment="leading" spacing={1}>
          <Text
            modifiers={[
              font({ size: 11, weight: 'bold' }),
              foregroundStyle(primary),
              lineLimit(1),
            ]}>
            下顿 {data.nextDoseTime ?? '--:--'}
          </Text>
          <Text
            modifiers={[
              font({ size: 11, weight: 'semibold' }),
              foregroundStyle(textMain),
              lineLimit(1),
            ]}>
            {data.nextDoseName ?? '待服药'}
          </Text>
        </VStack>
      )}
    </VStack>
  );
}

export default createWidget<MedicationWidgetProps, WidgetProfileConfig>(
  'MedicationWidget',
  MedicationWidgetLayout,
  INITIAL_PROPS
);
