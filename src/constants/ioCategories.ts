import type { Ionicons } from '@expo/vector-icons';
import type React from 'react';

import type { IoCategory, IoUnit } from '@/types/domain';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export interface IoCategoryMeta {
  key: IoCategory;
  compactLabel: string;
  shortLabel: string;
  title: string;
  icon: IoniconName;
  color: string;
  softBg: string;
  defaultUnit: IoUnit;
  presets: number[];
  suggestions: string[];
  scopeHint: string;
  isSecondary?: boolean;
  hiddenInPicker?: boolean;
}

export const IO_CATEGORY_META_LIST: IoCategoryMeta[] = [
  {
    key: 'liquid_drink',
    compactLabel: '喝水',
    shortLabel: '喝水/汤奶',
    title: '喝水 / 汤奶 (纯液体)',
    icon: 'water',
    color: '#0284C7',
    softBg: '#E0F2FE',
    defaultUnit: 'ml',
    presets: [50, 100, 150, 200, 300, 500],
    suggestions: ['白开水', '矿泉水', '米汤/清汤', '牛奶/豆浆', '送药水', '口服补液'],
    scopeHint: '计入今日纯液体入量 (ml)',
  },
  {
    key: 'urine',
    compactLabel: '小便',
    shortLabel: '小便',
    title: '小便 / 尿量',
    icon: 'beaker-outline',
    color: '#0D9488',
    softBg: '#CCFBF1',
    defaultUnit: 'ml',
    presets: [100, 150, 200, 300, 400, 500],
    suggestions: ['自主排尿', '晨起首次', '夜间排尿'],
    scopeHint: '计入今日纯液体出量 (ml)',
  },
  {
    key: 'stool',
    compactLabel: '大便',
    shortLabel: '大便',
    title: '大便 / 排便记录',
    icon: 'layers-outline',
    color: '#D97706',
    softBg: '#FEF3C7',
    defaultUnit: 'g',
    presets: [50, 100, 150, 200, 300, 400],
    suggestions: ['排便称重', '垫巾净重', '水样便量杯'],
    scopeHint: '常规按克 (g) 独立统计；水样便选 ml 时计入纯液体出量',
  },
  {
    key: 'solid_food',
    compactLabel: '饮食',
    shortLabel: '固体饮食',
    title: '固体饮食 (按需选记)',
    icon: 'restaurant-outline',
    color: '#059669',
    softBg: '#ECFDF5',
    defaultUnit: 'g',
    presets: [50, 100, 150, 200, 250, 300],
    suggestions: ['稀粥', '面条', '米饭/馒头', '肉蛋菜', '水果'],
    scopeHint: '固体饮食按克 (g) 单独统计，不混入 ml 液体平衡',
    isSecondary: true,
    hiddenInPicker: true,
  },
  {
    key: 'liquid_iv',
    compactLabel: '输液',
    shortLabel: '静脉输液',
    title: '静脉输液 / 输血 (按需选记)',
    icon: 'medkit-outline',
    color: '#7C3AED',
    softBg: '#EDE9FE',
    defaultUnit: 'ml',
    presets: [100, 250, 500, 1000],
    suggestions: ['生理盐水', '葡萄糖注射液', '静脉营养', '红细胞/血小板', '白蛋白'],
    scopeHint: '计入今日纯液体入量 (ml)',
    isSecondary: true,
  },
];

export const IO_CATEGORY_META_MAP: Record<IoCategory, IoCategoryMeta> =
  IO_CATEGORY_META_LIST.reduce(
    (acc, item) => {
      acc[item.key] = item;
      return acc;
    },
    {} as Record<IoCategory, IoCategoryMeta>
  );
