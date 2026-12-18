import type {
  AbnormalFlag,
  CustomIndicatorDef,
  IndicatorAlertRule,
  IndicatorCategory,
  IndicatorDefinition,
  ReportType,
} from '@/types/domain';

export const REPORT_TYPE_ORDER: ReportType[] = [
  'blood_routine',
  'biochemistry',
  'drug_level',
  'infection',
  'bone_marrow',
  'mrd',
  'gene',
  'chimerism',
  'coagulation',
  'other',
];

export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  blood_routine: '血常规',
  biochemistry: '肝肾功/电解质',
  drug_level: '血药浓度',
  infection: '病原/病毒',
  bone_marrow: '骨髓/外周血形态',
  mrd: '流式MRD',
  gene: '基因定量',
  chimerism: '嵌合率(STR)',
  coagulation: '凝血功能',
  other: '综合/其他',
};

export const REPORT_TYPE_BADGE_COLORS: Record<ReportType, { bg: string; text: string }> = {
  blood_routine: { bg: '#CCFBF1', text: '#0F766E' },
  biochemistry: { bg: '#E0F2FE', text: '#0369A1' },
  drug_level: { bg: '#EDE9FE', text: '#6D28D9' },
  infection: { bg: '#FEF3C7', text: '#B45309' },
  bone_marrow: { bg: '#FEE2E2', text: '#B91C1C' },
  mrd: { bg: '#FFEDD5', text: '#C2410C' },
  gene: { bg: '#E0E7FF', text: '#4338CA' },
  chimerism: { bg: '#D1FAE5', text: '#047857' },
  coagulation: { bg: '#FCE7F3', text: '#BE185D' },
  other: { bg: '#F1F5F9', text: '#475569' },
};

export const REPORT_TEMPLATE_CODES: Record<ReportType, string[]> = {
  blood_routine: ['WBC', 'NEUT_ABS', 'NEUT_PCT', 'LYMPH_PCT', 'RBC', 'HGB', 'PLT', 'RET_PCT'],
  biochemistry: ['ALT', 'AST', 'TBIL', 'DBIL', 'GGT', 'ALB', 'CREA', 'K', 'NA', 'MG'],
  drug_level: ['CSA_C0', 'FK506_C0', 'VORI_C0'],
  infection: ['CRP', 'PROCAL', 'IL6', 'CMV_DNA', 'EBV_DNA', 'G_TEST', 'GM_TEST'],
  bone_marrow: ['BM_BLAST_PCT', 'PB_BLAST_PCT', 'BM_GE_RATIO', 'BM_MEG_COUNT'],
  mrd: ['MRD_FLOW', 'MRD_CD34_PCT'],
  gene: ['WT1_PCT', 'FLT3_ITD', 'BCR_ABL_PCT', 'RUNX1_RUNX1T1', 'NPM1_PCT'],
  chimerism: ['CHIMERISM_TOTAL', 'CHIMERISM_T'],
  coagulation: ['PT', 'INR', 'APTT', 'FIB', 'D_DIMER'],
  other: ['WBC', 'NEUT_ABS', 'HGB', 'PLT', 'CRP', 'ALT', 'CREA'],
};

export const KEY_CODES_BY_REPORT_TYPE: Record<ReportType, string[]> = {
  blood_routine: ['WBC', 'NEUT_ABS', 'HGB', 'PLT', 'NEUT_PCT', 'LYMPH_PCT', 'RBC', 'CRP'],
  biochemistry: ['ALT', 'AST', 'TBIL', 'DBIL', 'GGT', 'ALB', 'LDH', 'CREA', 'K', 'MG'],
  drug_level: ['CSA_C0', 'CSA_C2', 'FK506_C0', 'SIRO_C0', 'VORI_C0', 'POSA_C0'],
  infection: ['CRP', 'PROCAL', 'IL6', 'CMV_DNA', 'EBV_DNA', 'BKV_DNA', 'G_TEST', 'GM_TEST'],
  bone_marrow: [
    'BM_BLAST_PCT',
    'PB_BLAST_PCT',
    'BM_GRAN_PCT',
    'BM_ERY_PCT',
    'BM_LYMPH_PCT',
    'BM_GE_RATIO',
    'BM_MEG_COUNT',
  ],
  mrd: ['MRD_FLOW', 'PB_MRD_FLOW', 'MRD_CD34_PCT'],
  gene: [
    'WT1_PCT',
    'FLT3_ITD',
    'BCR_ABL_PCT',
    'RUNX1_RUNX1T1',
    'CBFB_MYH11',
    'PML_RARA',
    'NPM1_PCT',
    'KMT2A_MLL',
  ],
  chimerism: ['CHIMERISM_TOTAL', 'CHIMERISM_T', 'CHIMERISM_B', 'CHIMERISM_NK'],
  coagulation: ['PT', 'INR', 'APTT', 'FIB', 'D_DIMER'],
  other: [],
};

export const TREATMENT_STAGE_PRESETS = [
  '初诊筛查',
  '诱导化疗',
  '巩固强化',
  '移植预处理/回输',
  '移植后早期(+100天内)',
  '移植后随访',
  '维持治疗/结疗',
];

export function isMajorHematologyReportType(t: ReportType): boolean {
  return t === 'bone_marrow' || t === 'mrd' || t === 'gene' || t === 'chimerism';
}

export function normalizeReportType(raw?: string | null): ReportType {
  if (
    raw === 'blood_routine' ||
    raw === 'biochemistry' ||
    raw === 'drug_level' ||
    raw === 'infection' ||
    raw === 'bone_marrow' ||
    raw === 'mrd' ||
    raw === 'gene' ||
    raw === 'chimerism' ||
    raw === 'coagulation' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'blood_routine';
}

export function mapIndicatorCategoryToReportType(cat?: IndicatorCategory): ReportType {
  if (cat === 'biochem' || cat === 'electrolyte') return 'biochemistry';
  if (cat === 'drug_level') return 'drug_level';
  if (cat === 'infection') return 'infection';
  if (cat === 'bone_marrow') return 'bone_marrow';
  if (cat === 'mrd') return 'mrd';
  if (cat === 'gene') return 'gene';
  if (cat === 'chimerism') return 'chimerism';
  if (cat === 'coagulation') return 'coagulation';
  if (cat === 'custom') return 'other';
  return 'blood_routine';
}

export const CATEGORY_ORDER: IndicatorCategory[] = [
  'wbc',
  'rbc',
  'plt',
  'inflammation',
  'biochem',
  'electrolyte',
  'drug_level',
  'infection',
  'bone_marrow',
  'mrd',
  'gene',
  'chimerism',
  'coagulation',
  'custom',
];

export const CATEGORY_LABELS: Record<IndicatorCategory, string> = {
  wbc: '白细胞系',
  rbc: '红细胞与铁代谢',
  plt: '血小板系',
  inflammation: '常规炎性指标',
  biochem: '肝肾功能与胆红素',
  electrolyte: '电解质（钾钠氯镁钙磷）',
  drug_level: '免疫抑制剂/抗真菌血药浓度',
  infection: '病原学/病毒定量与感染标志物',
  bone_marrow: '骨髓/外周血细胞形态',
  mrd: '流式微小残留(MRD)',
  gene: '白血病融合/突变基因定量',
  chimerism: '移植供者嵌合率(STR)',
  coagulation: '凝血功能',
  custom: '自定义指标',
};

export const CBC_INDICATORS: IndicatorDefinition[] = [
  {
    code: 'WBC',
    nameCn: '白细胞计数',
    nameEn: 'White Blood Cell Count',
    aliases: ['白细胞计数', '白细胞', '白细胞总数', 'WBC', 'WBC计数'],
    unit: '10^9/L',
    refLow: 3.5,
    refHigh: 9.5,
    category: 'wbc',
    precision: 2,
    description: '反映机体免疫与造血恢复情况，化疗抑制期降低需警惕感染，异常剧烈升高需结合外周血分类评估。',
  },
  {
    code: 'NEUT_PCT',
    nameCn: '中性粒细胞百分比',
    nameEn: 'Neutrophil Percentage',
    aliases: ['中性粒细胞百分比', '中性粒细胞比率', '中性粒细胞%', '中性粒百分比', 'NEUT%', 'NEU%', 'NE%', 'GRA%'],
    unit: '%',
    refLow: 40.0,
    refHigh: 75.0,
    category: 'wbc',
    precision: 1,
    description: '白细胞中最主要的抗细菌吞噬细胞比例，需结合中性粒细胞绝对值(ANC)共同判读。',
  },
  {
    code: 'LYMPH_PCT',
    nameCn: '淋巴细胞百分比',
    nameEn: 'Lymphocyte Percentage',
    aliases: ['淋巴细胞百分比', '淋巴细胞比率', '淋巴细胞%', 'LYMPH%', 'LYM%', 'LY%'],
    unit: '%',
    refLow: 20.0,
    refHigh: 50.0,
    category: 'wbc',
    precision: 1,
    description: '参与特异性免疫反应，移植后免疫重建及病毒感染随访常关注。',
  },
  {
    code: 'MONO_PCT',
    nameCn: '单核细胞百分比',
    nameEn: 'Monocyte Percentage',
    aliases: ['单核细胞百分比', '单核细胞比率', '单核细胞%', 'MONO%', 'MON%', 'MO%'],
    unit: '%',
    refLow: 3.0,
    refHigh: 10.0,
    category: 'wbc',
    precision: 1,
    description: '骨髓抑制恢复早期单核细胞比例常先于粒细胞回升（俗称“单核先翘尾”）。',
  },
  {
    code: 'EOS_PCT',
    nameCn: '嗜酸性粒细胞百分比',
    nameEn: 'Eosinophil Percentage',
    aliases: ['嗜酸性粒细胞百分比', '嗜酸性粒细胞比率', '嗜酸性粒细胞%', 'EOS%', 'EO%'],
    unit: '%',
    refLow: 0.4,
    refHigh: 8.0,
    category: 'wbc',
    precision: 1,
    description: '药物过敏反应或移植后慢性排异(cGVHD)时偶见升高。',
  },
  {
    code: 'BASO_PCT',
    nameCn: '嗜碱性粒细胞百分比',
    nameEn: 'Basophil Percentage',
    aliases: ['嗜碱性粒细胞百分比', '嗜碱性粒细胞比率', '嗜碱性粒细胞%', 'BASO%', 'BA%'],
    unit: '%',
    refLow: 0.0,
    refHigh: 1.0,
    category: 'wbc',
    precision: 1,
    description: '参与超敏反应，正常人血液中比例极低。',
  },
  {
    code: 'NEUT_ABS',
    nameCn: '中性粒细胞绝对值',
    nameEn: 'Absolute Neutrophil Count',
    aliases: ['中性粒细胞绝对值', '中性粒细胞计数', '中性粒绝对值', 'NEUT#', 'NEU#', 'ANC', 'NE#'],
    unit: '10^9/L',
    refLow: 1.8,
    refHigh: 6.3,
    category: 'wbc',
    precision: 2,
    description: '评估抗感染能力的生命线指标：< 0.5 为粒细胞缺乏（粒缺期），伴发热需立即急诊抗感染；移植后连续3天 ≥ 0.5 标志粒系植活。',
  },
  {
    code: 'LYMPH_ABS',
    nameCn: '淋巴细胞绝对值',
    nameEn: 'Absolute Lymphocyte Count',
    aliases: ['淋巴细胞绝对值', '淋巴细胞计数', 'LYMPH#', 'LYM#', 'ALC', 'LY#'],
    unit: '10^9/L',
    refLow: 1.1,
    refHigh: 3.2,
    category: 'wbc',
    precision: 2,
    description: '反映淋巴细胞真实免疫储备，过低时需注意预防病毒激活与卡氏肺孢子菌感染。',
  },
  {
    code: 'MONO_ABS',
    nameCn: '单核细胞绝对值',
    nameEn: 'Absolute Monocyte Count',
    aliases: ['单核细胞绝对值', '单核细胞计数', 'MONO#', 'MON#', 'MO#'],
    unit: '10^9/L',
    refLow: 0.1,
    refHigh: 0.6,
    category: 'wbc',
    precision: 2,
    description: '血液中单核细胞的绝对数量。',
  },
  {
    code: 'EOS_ABS',
    nameCn: '嗜酸性粒细胞绝对值',
    nameEn: 'Absolute Eosinophil Count',
    aliases: ['嗜酸性粒细胞绝对值', '嗜酸性粒细胞计数', 'EOS#', 'EO#'],
    unit: '10^9/L',
    refLow: 0.02,
    refHigh: 0.52,
    category: 'wbc',
    precision: 2,
    description: '嗜酸性粒细胞绝对数量，过敏及嗜酸细胞异常监测指标。',
  },
  {
    code: 'BASO_ABS',
    nameCn: '嗜碱性粒细胞绝对值',
    nameEn: 'Absolute Basophil Count',
    aliases: ['嗜碱性粒细胞绝对值', '嗜碱性粒细胞计数', 'BASO#', 'BA#'],
    unit: '10^9/L',
    refLow: 0.0,
    refHigh: 0.06,
    category: 'wbc',
    precision: 2,
    description: '嗜碱性粒细胞绝对数量。',
  },
  {
    code: 'RBC',
    nameCn: '红细胞计数',
    nameEn: 'Red Blood Cell Count',
    aliases: ['红细胞计数', '红细胞', '红细胞总数', 'RBC'],
    unit: '10^12/L',
    refLow: 3.8,
    refHigh: 5.8,
    category: 'rbc',
    precision: 2,
    description: '携氧核心细胞数量，与血红蛋白共同评估贫血与红系恢复。',
  },
  {
    code: 'HGB',
    nameCn: '血红蛋白',
    nameEn: 'Hemoglobin',
    aliases: ['血红蛋白', '血红蛋白测定', '血红蛋白浓度', '血色素', 'HGB', 'Hb'],
    unit: 'g/L',
    refLow: 115,
    refHigh: 175,
    category: 'rbc',
    precision: 0,
    description: '评估贫血程度的核心指标，血液科临床常以 < 60 g/L（或伴明显缺氧症状）作为输注悬浮红细胞的重要参考线。',
  },
  {
    code: 'HCT',
    nameCn: '红细胞压积',
    nameEn: 'Hematocrit',
    aliases: ['红细胞压积', '红细胞比积', '红细胞比容', '血细胞比容', 'HCT', 'PCV'],
    unit: '%',
    refLow: 35.0,
    refHigh: 50.0,
    category: 'rbc',
    precision: 1,
    description: '红细胞在全血中所占的容积百分比，脱水时升高、贫血时降低。',
  },
  {
    code: 'MCV',
    nameCn: '平均红细胞体积',
    nameEn: 'Mean Corpuscular Volume',
    aliases: ['平均红细胞体积', '红细胞平均体积', 'MCV'],
    unit: 'fL',
    refLow: 82.0,
    refHigh: 100.0,
    category: 'rbc',
    precision: 1,
    description: '用于贫血形态学分类（小细胞/正细胞/大细胞性贫血）。',
  },
  {
    code: 'MCH',
    nameCn: '平均红细胞血红蛋白含量',
    nameEn: 'Mean Corpuscular Hemoglobin',
    aliases: ['平均红细胞血红蛋白含量', '平均血红蛋白含量', '平均红细胞血红蛋白量', 'MCH'],
    unit: 'pg',
    refLow: 27.0,
    refHigh: 34.0,
    category: 'rbc',
    precision: 1,
    description: '每个红细胞内所含血红蛋白的平均量。',
  },
  {
    code: 'MCHC',
    nameCn: '平均红细胞血红蛋白浓度',
    nameEn: 'Mean Corpuscular Hemoglobin Concentration',
    aliases: ['平均红细胞血红蛋白浓度', '平均血红蛋白浓度', 'MCHC'],
    unit: 'g/L',
    refLow: 316,
    refHigh: 354,
    category: 'rbc',
    precision: 0,
    description: '每升红细胞中所含血红蛋白的浓度，协助判断低色素性贫血。',
  },
  {
    code: 'RDW_CV',
    nameCn: '红细胞分布宽度CV',
    nameEn: 'Red Cell Distribution Width CV',
    aliases: [
      '红细胞分布宽度变异系数',
      '红细胞体积分布宽度变异系数',
      '红细胞分布宽度CV',
      '红细胞体积分布宽度CV',
      '红细胞分布宽度',
      '红细胞体积分布宽度',
      'RDW-CV',
      'RDW_CV',
      'RDW',
    ],
    unit: '%',
    refLow: 11.0,
    refHigh: 16.0,
    category: 'rbc',
    precision: 1,
    description: '反映红细胞大小是否均一。',
  },
  {
    code: 'RDW_SD',
    nameCn: '红细胞分布宽度SD',
    nameEn: 'Red Cell Distribution Width SD',
    aliases: [
      '红细胞体积分布宽度标准差',
      '红细胞分布宽度标准差',
      '红细胞体积分布宽度-SD',
      '红细胞体积分布宽度SD',
      '红细胞分布宽度SD',
      'RDW-SD',
      'RDW_SD',
    ],
    unit: 'fL',
    refLow: 39.0,
    refHigh: 52.3,
    category: 'rbc',
    precision: 1,
    description: '以标准差（fL）衡量红细胞体积离散程度。',
  },
  {
    code: 'RET_PCT',
    nameCn: '网织红细胞百分比',
    nameEn: 'Reticulocyte Percentage',
    aliases: ['网织红细胞百分比', '网织红细胞比率', '网织红%', 'RET%', 'RETIC%'],
    unit: '%',
    refLow: 0.5,
    refHigh: 1.5,
    category: 'rbc',
    precision: 2,
    description: '反映骨髓红系造血新生度，化疗或移植后网织红回升往往早于血红蛋白上升。',
  },
  {
    code: 'RET_ABS',
    nameCn: '网织红细胞绝对值',
    nameEn: 'Absolute Reticulocyte Count',
    aliases: ['网织红细胞绝对值', '网织红细胞计数', 'RET#', 'RETIC#', 'RET'],
    unit: '10^9/L',
    refLow: 24,
    refHigh: 84,
    category: 'rbc',
    precision: 1,
    description: '评估红细胞生成速度的关键定量指标。',
  },
  {
    code: 'FERR',
    nameCn: '血清铁蛋白',
    nameEn: 'Serum Ferritin',
    aliases: ['血清铁蛋白', '铁蛋白', 'SF', 'FER', 'FERR', 'Ferritin'],
    unit: 'ng/mL',
    refLow: 15,
    refHigh: 200,
    category: 'rbc',
    precision: 1,
    description: '多次输注红细胞患者需定期监测铁蛋白（如 > 1000 ng/mL 需评估铁过载及祛铁治疗），急性炎症时也会升高。',
  },
  {
    code: 'PLT',
    nameCn: '血小板计数',
    nameEn: 'Platelet Count',
    aliases: ['血小板计数', '血小板', '血小板总数', 'PLT'],
    unit: '10^9/L',
    refLow: 125,
    refHigh: 350,
    category: 'plt',
    precision: 0,
    description: '止血关键指标：< 20（伴发热/感染常以 < 30）有自发出血风险，需卧床防磕碰并评估输注单采血小板。',
  },
  {
    code: 'MPV',
    nameCn: '平均血小板体积',
    nameEn: 'Mean Platelet Volume',
    aliases: ['平均血小板体积', '血小板平均体积', 'MPV'],
    unit: 'fL',
    refLow: 7.4,
    refHigh: 12.5,
    category: 'plt',
    precision: 1,
    description: '反映骨髓巨核细胞生成新生血小板的状态。',
  },
  {
    code: 'PDW',
    nameCn: '血小板分布宽度',
    nameEn: 'Platelet Distribution Width',
    aliases: ['血小板分布宽度', '血小板体积分布宽度', 'PDW'],
    unit: 'fL',
    refLow: 9.0,
    refHigh: 17.0,
    category: 'plt',
    precision: 1,
    description: '反映血液中血小板大小的离散程度。',
  },
  {
    code: 'PCT',
    nameCn: '血小板压积',
    nameEn: 'Plateletcrit',
    aliases: ['血小板压积', '血小板比积', '血小板比容', 'PCT'],
    unit: '%',
    refLow: 0.11,
    refHigh: 0.28,
    category: 'plt',
    precision: 2,
    description: '血小板在全血中所占容积百分比（注：若化验单单位为 ng/mL 的 PCT 指的是感染指标「降钙素原 PROCAL」）。',
  },
  {
    code: 'P_LCR',
    nameCn: '大血小板比率',
    nameEn: 'Platelet Large Cell Ratio',
    aliases: ['大血小板比率', '大血小板比例', '大血小板百分比', 'P-LCR', 'PLCR', 'P_LCR'],
    unit: '%',
    refLow: 13.0,
    refHigh: 43.0,
    category: 'plt',
    precision: 1,
    description: '大血小板占全部血小板比例，反映骨髓新生血小板活跃度。',
  },
  {
    code: 'CRP',
    nameCn: 'C反应蛋白',
    nameEn: 'C-Reactive Protein',
    aliases: ['C反应蛋白', 'C-反应蛋白', 'CRP'],
    unit: 'mg/L',
    refLow: 0,
    refHigh: 10.0,
    category: 'inflammation',
    precision: 2,
    description: '急性炎症反应蛋白，粒缺发热或感染早期常迅速升高。',
  },
  {
    code: 'HS_CRP',
    nameCn: '超敏C反应蛋白',
    nameEn: 'High-Sensitivity CRP',
    aliases: ['超敏C反应蛋白', '高敏C反应蛋白', 'hs-CRP', 'HS-CRP', 'hsCRP', 'CRP(hs)'],
    unit: 'mg/L',
    refLow: 0,
    refHigh: 3.0,
    category: 'inflammation',
    precision: 2,
    description: '对低水平炎症变化更敏感的 C 反应蛋白检测项目。',
  },
  {
    code: 'ESR',
    nameCn: '红细胞沉降率(血沉)',
    nameEn: 'Erythrocyte Sedimentation Rate',
    aliases: ['血沉', '红细胞沉降率', 'ESR'],
    unit: 'mm/h',
    refLow: 0,
    refHigh: 20,
    category: 'inflammation',
    precision: 0,
    description: '反映炎症或免疫活动程度。',
  },
  {
    code: 'SAA',
    nameCn: '血清淀粉样蛋白A',
    nameEn: 'Serum Amyloid A',
    aliases: ['血清淀粉样蛋白A', '淀粉样蛋白A', 'SAA'],
    unit: 'mg/L',
    refLow: 0,
    refHigh: 10,
    category: 'inflammation',
    precision: 1,
    description: '病毒及细菌早期感染均可明显升高的急性时相蛋白。',
  },
  // Liver / Renal / GVHD Biochemistry
  {
    code: 'ALT',
    nameCn: '谷丙转氨酶',
    nameEn: 'Alanine Aminotransferase',
    aliases: ['谷丙转氨酶', '丙氨酸氨基转移酶', 'ALT', 'GPT'],
    unit: 'U/L',
    refLow: 7,
    refHigh: 40,
    category: 'biochem',
    precision: 1,
    description: '化疗药、唑类抗真菌药（伏立康唑/泊沙康唑）及肝脏排异(肝GVHD)监测的核心肝损指标。',
  },
  {
    code: 'AST',
    nameCn: '谷草转氨酶',
    nameEn: 'Aspartate Aminotransferase',
    aliases: ['谷草转氨酶', '天门冬氨酸氨基转移酶', 'AST', 'GOT'],
    unit: 'U/L',
    refLow: 13,
    refHigh: 35,
    category: 'biochem',
    precision: 1,
    description: '与 ALT 联合评估肝细胞及心肌/肌肉代谢状态。',
  },
  {
    code: 'GGT',
    nameCn: '谷氨酰转肽酶',
    nameEn: 'Gamma-Glutamyl Transferase',
    aliases: ['谷氨酰转肽酶', 'γ-谷氨酰转移酶', 'γ-谷氨酰基转移酶', 'γ-GT', 'GGT'],
    unit: 'U/L',
    refLow: 7,
    refHigh: 45,
    category: 'biochem',
    precision: 0,
    description: '胆管上皮敏感指标，移植后肝脏排异(肝GVHD)或药物性胆汁淤积时常显著升高。',
  },
  {
    code: 'ALP',
    nameCn: '碱性磷酸酶',
    nameEn: 'Alkaline Phosphatase',
    aliases: ['碱性磷酸酶', 'ALP', 'AKP'],
    unit: 'U/L',
    refLow: 45,
    refHigh: 125,
    category: 'biochem',
    precision: 0,
    description: '与 GGT、直接胆红素联合评估胆汁淤积及肝排异情况。',
  },
  {
    code: 'TBIL',
    nameCn: '总胆红素',
    nameEn: 'Total Bilirubin',
    aliases: ['总胆红素', 'TBIL', 'T-BIL', 'TB'],
    unit: 'μmol/L',
    refLow: 3.4,
    refHigh: 20.5,
    category: 'biochem',
    precision: 1,
    description: '肝脏排异分级、肝小静脉闭塞病(VOD/SOS)及溶血监测的重要指标。',
  },
  {
    code: 'DBIL',
    nameCn: '直接胆红素',
    nameEn: 'Direct Bilirubin',
    aliases: ['直接胆红素', '结合胆红素', 'DBIL', 'D-BIL'],
    unit: 'μmol/L',
    refLow: 0,
    refHigh: 6.8,
    category: 'biochem',
    precision: 1,
    description: '急性/慢性肝脏 GVHD 的关键评估指标，升高提示肝内胆汁排泄受阻。',
  },
  {
    code: 'IBIL',
    nameCn: '间接胆红素',
    nameEn: 'Indirect Bilirubin',
    aliases: ['间接胆红素', '非结合胆红素', 'IBIL', 'I-BIL'],
    unit: 'μmol/L',
    refLow: 1.7,
    refHigh: 13.7,
    category: 'biochem',
    precision: 1,
    description: '升高常见于溶血、输血反应或环孢素对胆红素转运的轻度影响。',
  },
  {
    code: 'TP',
    nameCn: '总蛋白',
    nameEn: 'Total Protein',
    aliases: ['总蛋白', '血清总蛋白', 'TP'],
    unit: 'g/L',
    refLow: 65,
    refHigh: 85,
    category: 'biochem',
    precision: 1,
    description: '反映机体整体蛋白质营养与免疫球蛋白水平。',
  },
  {
    code: 'ALB',
    nameCn: '白蛋白',
    nameEn: 'Albumin',
    aliases: ['白蛋白', '血清白蛋白', 'ALB'],
    unit: 'g/L',
    refLow: 40,
    refHigh: 55,
    category: 'biochem',
    precision: 1,
    description: '反映营养与肠道蛋白丢失状态，肠道排异腹泻或重度感染时常明显下降。',
  },
  {
    code: 'PA',
    nameCn: '前白蛋白',
    nameEn: 'Prealbumin',
    aliases: ['前白蛋白', '血清前白蛋白', 'PA', 'PAB'],
    unit: 'mg/L',
    refLow: 200,
    refHigh: 400,
    category: 'biochem',
    precision: 0,
    description: '半衰期仅约2天，比白蛋白更早反映近期营养摄入与肝脏合成变化。',
  },
  {
    code: 'LDH',
    nameCn: '乳酸脱氢酶',
    nameEn: 'Lactate Dehydrogenase',
    aliases: ['乳酸脱氢酶', 'LDH'],
    unit: 'U/L',
    refLow: 120,
    refHigh: 250,
    category: 'biochem',
    precision: 0,
    description: '血液肿瘤细胞负荷、溶血及移植相关性血栓性微血管病(TA-TMA)随访核心酶学指标。',
  },
  {
    code: 'CREA',
    nameCn: '血肌酐',
    nameEn: 'Serum Creatinine',
    aliases: ['肌酐', '血肌酐', '血清肌酐', 'Cr', 'CREA', 'Scr'],
    unit: 'μmol/L',
    refLow: 41,
    refHigh: 81,
    category: 'biochem',
    precision: 1,
    description: '监测环孢素/他克莫司、抗病毒药及抗感染药物肾毒性的核心指标，持续上升需请医生评估调药与水化。',
  },
  {
    code: 'UREA',
    nameCn: '尿素',
    nameEn: 'Blood Urea',
    aliases: ['尿素', '血尿素', '尿素氮', 'BUN', 'UREA'],
    unit: 'mmol/L',
    refLow: 2.6,
    refHigh: 7.5,
    category: 'biochem',
    precision: 2,
    description: '反映肾脏排泄、脱水状态及激素应用后的蛋白质分解代谢。',
  },
  {
    code: 'UA',
    nameCn: '尿酸',
    nameEn: 'Uric Acid',
    aliases: ['尿酸', '血尿酸', 'UA'],
    unit: 'μmol/L',
    refLow: 155,
    refHigh: 428,
    category: 'biochem',
    precision: 0,
    description: '化疗/靶向药（如维奈克拉）诱导期预防肿瘤溶解综合征(TLS)必盯指标。',
  },
  {
    code: 'GLB',
    nameCn: '球蛋白',
    nameEn: 'Globulin',
    aliases: ['球蛋白', '血清球蛋白', 'GLB', 'GLO'],
    unit: 'g/L',
    refLow: 20,
    refHigh: 40,
    category: 'biochem',
    precision: 1,
    description: '总蛋白减去白蛋白所得，反映免疫球蛋白及慢性炎症状态。',
  },
  {
    code: 'A_G',
    nameCn: '白球比例',
    nameEn: 'Albumin/Globulin Ratio',
    aliases: ['白球比例', '白/球比值', '白球比', 'A/G'],
    unit: '',
    refLow: 1.2,
    refHigh: 2.4,
    category: 'biochem',
    precision: 2,
    description: '白蛋白与球蛋白比值，辅助评估肝脏蛋白合成及免疫球蛋白变化。',
  },
  {
    code: 'AST_ALT',
    nameCn: '谷草/谷丙比值',
    nameEn: 'AST/ALT Ratio',
    aliases: [
      '天门冬氨酸氨基转移酶/丙氨酸氨基转移酶(AST/ALT)',
      '天门冬氨酸氨基转移酶/丙氨酸氨基转移酶',
      '谷草谷丙比值',
      '谷草/谷丙比值',
      'AST:ALT',
      'AST/ALT',
    ],
    unit: '',
    refLow: 1.0,
    refHigh: 3.0,
    category: 'biochem',
    precision: 2,
    description: 'AST 与 ALT 的比值，辅助判断肝细胞损伤类型与病程。',
  },
  {
    code: 'CHE',
    nameCn: '胆碱酯酶',
    nameEn: 'Cholinesterase',
    aliases: ['胆碱酯酶', '血清胆碱酯酶', 'CHE'],
    unit: 'U/L',
    refLow: 5000,
    refHigh: 12000,
    category: 'biochem',
    precision: 0,
    description: '反映肝脏合成功能及营养储备的酶学指标。',
  },
  {
    code: 'TBA',
    nameCn: '总胆汁酸',
    nameEn: 'Total Bile Acid',
    aliases: ['总胆汁酸', '血清总胆汁酸', 'TBA'],
    unit: 'μmol/L',
    refLow: 0,
    refHigh: 10.0,
    category: 'biochem',
    precision: 1,
    description: '敏感反映肝细胞摄取、分泌及胆道排泄功能变化。',
  },
  {
    code: 'ADA',
    nameCn: '腺苷脱氨酶',
    nameEn: 'Adenosine Deaminase',
    aliases: ['腺苷脱氨酶', 'ADA'],
    unit: 'U/L',
    refLow: 0,
    refHigh: 20,
    category: 'biochem',
    precision: 0,
    description: '辅助评估肝脏炎症及淋巴细胞免疫活性。',
  },
  {
    code: 'EGFR',
    nameCn: '肾小球滤过率',
    nameEn: 'Estimated GFR',
    aliases: ['肾小球滤过率(eGFR-EPI)', '肾小球滤过率(EPI-cr)', '肾小球滤过率', 'eGFR-EPI', 'eGFR'],
    unit: 'mL/min',
    refLow: 75,
    refHigh: 150,
    category: 'biochem',
    precision: 1,
    description: '综合肌酐估算的肾脏滤过功能指标。',
  },
  {
    code: 'UREA_CREA',
    nameCn: '尿素/肌酐比值',
    nameEn: 'Urea/Creatinine Ratio',
    aliases: ['尿素氮/肌酐', '尿素/肌酐', 'UN:CREA', 'UREA/CREA', 'BUN/Cr'],
    unit: '',
    refLow: 10,
    refHigh: 30,
    category: 'biochem',
    precision: 2,
    description: '尿素与肌酐的比值，辅助鉴别肾前性脱水或高分解状态。',
  },
  {
    code: 'GLU',
    nameCn: '空腹血糖',
    nameEn: 'Fasting Blood Glucose',
    aliases: ['空腹血糖', '血糖', '葡萄糖', 'GLU', 'FBG'],
    unit: 'mmol/L',
    refLow: 3.9,
    refHigh: 6.1,
    category: 'biochem',
    precision: 2,
    description: '基础糖代谢指标，糖皮质激素治疗期间易出现继发性血糖升高。',
  },
  {
    code: 'TG',
    nameCn: '甘油三酯',
    nameEn: 'Triglycerides',
    aliases: ['甘油三酯', '三酰甘油', 'TG'],
    unit: 'mmol/L',
    refLow: 0.3,
    refHigh: 1.7,
    category: 'biochem',
    precision: 2,
    description: '血脂成分之一，免疫抑制剂及激素治疗期间需关注血脂变化。',
  },
  {
    code: 'TC',
    nameCn: '总胆固醇',
    nameEn: 'Total Cholesterol',
    aliases: ['总胆固醇', '血清总胆固醇', 'TC', 'CHOL'],
    unit: 'mmol/L',
    refLow: 3.14,
    refHigh: 5.86,
    category: 'biochem',
    precision: 2,
    description: '反映血液中总胆固醇水平。',
  },
  {
    code: 'HDL_C',
    nameCn: '高密度脂蛋白-C',
    nameEn: 'HDL Cholesterol',
    aliases: ['高密度脂蛋白-C', '高密度脂蛋白胆固醇', 'HDL-C', 'HDL'],
    unit: 'mmol/L',
    refLow: 0.78,
    refHigh: 1.81,
    category: 'biochem',
    precision: 2,
    description: '心血管保护性脂蛋白胆固醇组分。',
  },
  {
    code: 'LDL_C',
    nameCn: '低密度脂蛋白-C',
    nameEn: 'LDL Cholesterol',
    aliases: ['低密度脂蛋白-C', '低密度脂蛋白胆固醇', 'LDL-C', 'LDL'],
    unit: 'mmol/L',
    refLow: 1.31,
    refHigh: 3.29,
    category: 'biochem',
    precision: 2,
    description: '主要致动脉粥样硬化脂蛋白胆固醇组分。',
  },
  {
    code: 'VLDL_C',
    nameCn: '极低密度脂蛋白-C',
    nameEn: 'VLDL Cholesterol',
    aliases: ['极低密度脂蛋白-C', '极低密度脂蛋白胆固醇', 'VLDL-C', 'VLDL'],
    unit: 'mmol/L',
    refLow: 0.31,
    refHigh: 1.25,
    category: 'biochem',
    precision: 2,
    description: '运输内源性甘油三酯的极低密度脂蛋白组分。',
  },
  // Electrolytes
  {
    code: 'K',
    nameCn: '血钾',
    nameEn: 'Serum Potassium',
    aliases: ['血钾', '血清钾', '钾离子', '钾测定', '钾(K)', '钾'],
    unit: 'mmol/L',
    refLow: 3.5,
    refHigh: 5.3,
    category: 'electrolyte',
    precision: 2,
    description: '化疗呕吐腹泻、两性霉素B易致低钾；环孢素/他克莫司、复方新诺明易致高钾，过高或过低均影响心律安全。',
  },
  {
    code: 'NA',
    nameCn: '血钠',
    nameEn: 'Serum Sodium',
    aliases: ['血钠', '血清钠', '钠离子', '钠测定', '钠(Na)', '钠'],
    unit: 'mmol/L',
    refLow: 137,
    refHigh: 147,
    category: 'electrolyte',
    precision: 1,
    description: '反映体液渗透压与水盐平衡，腹泻呕吐或大量输液水化时常波动。',
  },
  {
    code: 'CL',
    nameCn: '血氯',
    nameEn: 'Serum Chloride',
    aliases: ['血氯', '血清氯', '氯离子', '氯测定', '氯(Cl)', '氯'],
    unit: 'mmol/L',
    refLow: 99,
    refHigh: 110,
    category: 'electrolyte',
    precision: 1,
    description: '维持体内酸碱与电解质平衡。',
  },
  {
    code: 'MG',
    nameCn: '血镁',
    nameEn: 'Serum Magnesium',
    aliases: ['血镁', '血清镁', '镁离子', '镁测定', '镁(Mg)', '镁'],
    unit: 'mmol/L',
    refLow: 0.75,
    refHigh: 1.02,
    category: 'electrolyte',
    precision: 2,
    description: '服用环孢素或他克莫司极易引起肾排镁增多导致低镁（手足抽搐、震颤），移植患者常需常规口服补镁。',
  },
  {
    code: 'CA',
    nameCn: '总钙',
    nameEn: 'Serum Calcium',
    aliases: ['总钙', '血钙', '血清钙', '钙离子', '钙测定', '钙(Ca)'],
    unit: 'mmol/L',
    refLow: 2.11,
    refHigh: 2.52,
    category: 'electrolyte',
    precision: 2,
    description: '长期应用糖皮质激素、肿瘤溶解或低白蛋白时需关注血钙水平。',
  },
  {
    code: 'PHOS',
    nameCn: '无机磷',
    nameEn: 'Serum Phosphorus',
    aliases: ['无机磷', '血磷', '血清磷', '磷测定', 'PHOS'],
    unit: 'mmol/L',
    refLow: 0.85,
    refHigh: 1.51,
    category: 'electrolyte',
    precision: 2,
    description: '肿瘤溶解综合征(TLS)时血磷常升高，长期进食不佳恢复期可见低磷。',
  },
  // Drug Levels (TDM)
  {
    code: 'CSA_C0',
    nameCn: '环孢素谷浓度(C0)',
    nameEn: 'Cyclosporine Trough Level',
    aliases: [
      '环孢素谷浓度',
      '环孢素A谷浓度',
      '全血环孢素谷浓度',
      '全血环孢素浓度',
      '环孢素血药浓度',
      '环孢素A浓度',
      '环孢素浓度',
      '环孢素',
      'CsA-C0',
      'CsA',
    ],
    unit: 'ng/mL',
    refLow: 100,
    refHigh: 250,
    category: 'drug_level',
    precision: 1,
    description: '移植后预防排异核心指标（不同移植阶段目标窗口不同，早期常为 150~250 ng/mL），务必在晨起服药前空腹抽血。',
  },
  {
    code: 'CSA_C2',
    nameCn: '环孢素峰浓度(C2)',
    nameEn: 'Cyclosporine C2 Peak Level',
    aliases: ['环孢素峰浓度', '环孢素C2浓度', '环孢素服药后2小时浓度', 'CsA-C2'],
    unit: 'ng/mL',
    refLow: 600,
    refHigh: 1200,
    category: 'drug_level',
    precision: 1,
    description: '服药后2小时采血测定的环孢素吸收峰值浓度。',
  },
  {
    code: 'FK506_C0',
    nameCn: '他克莫司谷浓度(FK506)',
    nameEn: 'Tacrolimus Trough Level',
    aliases: [
      '他克莫司血药浓度',
      '他克莫司谷浓度',
      '全血他克莫司浓度',
      '他克莫司浓度',
      '他克莫司',
      '普乐可复浓度',
      'FK506',
      'FK-506',
      'TAC',
    ],
    unit: 'ng/mL',
    refLow: 5.0,
    refHigh: 15.0,
    category: 'drug_level',
    precision: 2,
    description: '移植抗排异核心血药浓度（目标区间依术后月数调整，受伏立康唑/泊沙康唑合用影响极大），抽血当日晨起暂缓服药。',
  },
  {
    code: 'SIRO_C0',
    nameCn: '西罗莫司谷浓度',
    nameEn: 'Sirolimus Trough Level',
    aliases: ['西罗莫司血药浓度', '西罗莫司谷浓度', '西罗莫司浓度', '雷帕鸣浓度', '雷帕霉素浓度', 'SIRO', 'RAPA'],
    unit: 'ng/mL',
    refLow: 4.0,
    refHigh: 12.0,
    category: 'drug_level',
    precision: 2,
    description: 'mTOR抑制剂抗排异血药谷浓度，需关注血脂与血小板变化。',
  },
  {
    code: 'VORI_C0',
    nameCn: '伏立康唑血药浓度',
    nameEn: 'Voriconazole Trough Level',
    aliases: ['伏立康唑血药浓度', '伏立康唑谷浓度', '伏立康唑浓度', '威凡浓度', 'VORI'],
    unit: 'mg/L',
    refLow: 1.0,
    refHigh: 5.5,
    category: 'drug_level',
    precision: 2,
    description: '抗真菌治疗药物监测：< 1.0 易疗效不足，> 5.5 易致视觉异常、幻觉及肝毒性。',
  },
  {
    code: 'POSA_C0',
    nameCn: '泊沙康唑血药浓度',
    nameEn: 'Posaconazole Trough Level',
    aliases: ['泊沙康唑血药浓度', '泊沙康唑谷浓度', '泊沙康唑浓度', '诺科飞浓度', 'POSA'],
    unit: 'mg/L',
    refLow: 0.7,
    refHigh: 3.75,
    category: 'drug_level',
    precision: 2,
    description: '真菌预防常需 ≥ 0.7 mg/L，治疗侵袭性真菌感染常需 ≥ 1.0 mg/L。',
  },
  // Infection / Virology / Fungal
  {
    code: 'PROCAL',
    nameCn: '降钙素原',
    nameEn: 'Procalcitonin',
    aliases: ['降钙素原', '血清降钙素原', '降钙素原测定', 'PROCAL', 'Procalcitonin'],
    unit: 'ng/mL',
    refLow: 0,
    refHigh: 0.05,
    category: 'infection',
    precision: 3,
    description: '鉴别严重细菌感染与脓毒症的高特异性指标：> 0.5 ng/mL 高度提示全身性细菌感染，粒缺发热必查。',
  },
  {
    code: 'IL6',
    nameCn: '白介素-6',
    nameEn: 'Interleukin-6',
    aliases: ['白细胞介素-6', '白细胞介素6', '白介素-6', '白介素6', 'IL-6', 'IL6'],
    unit: 'pg/mL',
    refLow: 0,
    refHigh: 7.0,
    category: 'infection',
    precision: 2,
    description: '重度感染超早期预警因子及 CAR-T/半相合移植植入综合征(CRS)核心细胞因子。',
  },
  {
    code: 'CMV_DNA',
    nameCn: '巨细胞病毒DNA(CMV)',
    nameEn: 'CMV DNA Quantitative',
    aliases: ['巨细胞病毒DNA', '人巨细胞病毒核酸定量', '巨细胞病毒核酸', 'CMV-DNA', 'CMVDNA', 'HCMV-DNA'],
    unit: 'copies/mL',
    refLow: 0,
    refHigh: 500,
    category: 'infection',
    precision: 0,
    description: '异基因移植后最需警惕的潜伏病毒，拷贝数转阳或成倍上升时需及时启动抢先抗病毒治疗。',
  },
  {
    code: 'EBV_DNA',
    nameCn: 'EB病毒DNA(EBV)',
    nameEn: 'EBV DNA Quantitative',
    aliases: ['EB病毒DNA', 'EB病毒核酸定量', 'EB病毒核酸', 'EBV-DNA', 'EBVDNA'],
    unit: 'copies/mL',
    refLow: 0,
    refHigh: 500,
    category: 'infection',
    precision: 0,
    description: '移植后定期筛查病毒（尤其使用过 ATG 的患者），持续高载量需警惕移植后淋巴增殖性疾病(PTLD)。',
  },
  {
    code: 'BKV_DNA',
    nameCn: 'BK病毒DNA(BKV)',
    nameEn: 'BK Virus DNA Quantitative',
    aliases: ['BK病毒DNA', 'BK病毒核酸定量', 'BK多瘤病毒DNA', 'BKV-DNA', 'BKVDNA'],
    unit: 'copies/mL',
    refLow: 0,
    refHigh: 500,
    category: 'infection',
    precision: 0,
    description: '与移植后迟发性出血性膀胱炎（尿频、尿痛、血尿）密切相关的多瘤病毒指标。',
  },
  {
    code: 'G_TEST',
    nameCn: '真菌G试验(β-D葡聚糖)',
    nameEn: '1,3-beta-D-Glucan Assay',
    aliases: ['真菌(1-3)-β-D葡聚糖', '(1,3)-β-D-葡聚糖', '1,3-β-D葡聚糖', '真菌D-葡聚糖', 'G试验', 'G-试验'],
    unit: 'pg/mL',
    refLow: 0,
    refHigh: 60,
    category: 'infection',
    precision: 1,
    description: '深部念珠菌、肺孢子菌等侵袭性真菌感染血清学筛查指标。',
  },
  {
    code: 'GM_TEST',
    nameCn: '曲霉菌GM试验',
    nameEn: 'Galactomannan Assay',
    aliases: ['半乳甘露聚糖', '曲霉菌半乳甘露聚糖', '曲霉菌抗原', 'GM试验', 'GM-试验'],
    unit: 'COI',
    refLow: 0,
    refHigh: 0.5,
    category: 'infection',
    precision: 2,
    description: '侵袭性肺曲霉菌病早期筛查重要标志物。',
  },
  // 1. Bone Marrow & Peripheral Blood Smear Morphology
  {
    code: 'BM_BLAST_PCT',
    nameCn: '骨髓原始细胞比例',
    nameEn: 'Bone Marrow Blast Percentage',
    aliases: [
      '骨髓原始细胞比例',
      '骨髓原幼细胞比例',
      '骨髓原始细胞',
      '原幼细胞比例',
      '原始粒细胞比例',
      '原始淋巴细胞比例',
      '原始幼稚细胞比例',
      'BM-Blast%',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 5.0,
    category: 'bone_marrow',
    precision: 2,
    description: '骨髓细胞形态学涂片完全缓解(CR)的核心标准之一为原始细胞 < 5%。',
  },
  {
    code: 'PB_BLAST_PCT',
    nameCn: '外周血原始细胞比例',
    nameEn: 'Peripheral Blood Blast Percentage',
    aliases: ['外周血原始细胞比例', '外周血原幼细胞', '外周血幼稚细胞比例', '外周血原始细胞', 'PB-Blast%'],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'bone_marrow',
    precision: 2,
    description: '正常及缓解期外周血涂片不应出现原始幼稚白血病细胞（应为 0%）。',
  },
  {
    code: 'BM_GRAN_PCT',
    nameCn: '骨髓粒系比例',
    nameEn: 'Bone Marrow Granulocytic Series',
    aliases: ['骨髓粒系比例', '粒细胞系统总计', '粒系总计', '粒系比例', '粒系占有核细胞'],
    unit: '%',
    refLow: 40.0,
    refHigh: 60.0,
    category: 'bone_marrow',
    precision: 1,
    description: '骨髓有核细胞中粒细胞系统总占比，反映粒系造血增生恢复情况。',
  },
  {
    code: 'BM_ERY_PCT',
    nameCn: '骨髓红系比例',
    nameEn: 'Bone Marrow Erythroid Series',
    aliases: ['骨髓红系比例', '红细胞系统总计', '有核红细胞总计', '红系总计', '红系比例'],
    unit: '%',
    refLow: 15.0,
    refHigh: 25.0,
    category: 'bone_marrow',
    precision: 1,
    description: '骨髓有核细胞中红细胞系统总占比，用于评估红系造血增生状态。',
  },
  {
    code: 'BM_LYMPH_PCT',
    nameCn: '骨髓淋巴细胞比例',
    nameEn: 'Bone Marrow Lymphocyte Percentage',
    aliases: ['骨髓淋巴细胞比例', '骨髓成熟淋巴细胞', '淋巴细胞系统总计', '骨髓淋系比例'],
    unit: '%',
    refLow: 10.0,
    refHigh: 25.0,
    category: 'bone_marrow',
    precision: 1,
    description: '骨髓涂片中淋巴细胞系统占比。',
  },
  {
    code: 'BM_GE_RATIO',
    nameCn: '骨髓粒红比(G:E)',
    nameEn: 'Myeloid to Erythroid Ratio',
    aliases: ['骨髓粒红比', '粒红比值', '粒红比', '粒:红', 'G/E'],
    unit: ':1',
    refLow: 2.0,
    refHigh: 4.0,
    category: 'bone_marrow',
    precision: 2,
    description: '骨髓粒细胞系与有核红细胞系比值，骨髓涂片评估三系增生平衡的常用指标。',
  },
  {
    code: 'BM_MEG_COUNT',
    nameCn: '全片巨核细胞数',
    nameEn: 'Total Megakaryocyte Count',
    aliases: ['全片巨核细胞数', '全片巨核细胞', '巨核细胞计数', '巨核细胞总数', '巨核细胞数'],
    unit: '个',
    refLow: 7,
    refHigh: 35,
    category: 'bone_marrow',
    precision: 0,
    description: '整张骨髓涂片巨核细胞计数，直接反映骨髓产板潜能及移植后巨核系植入恢复情况。',
  },
  // 2. Flow Cytometry Minimal Residual Disease (MRD)
  {
    code: 'MRD_FLOW',
    nameCn: '骨髓流式残留(MRD)',
    nameEn: 'Bone Marrow Flow Cytometry MRD',
    aliases: [
      '骨髓流式微小残留',
      '流式微小残留',
      '微小残留病',
      '骨髓流式MRD',
      '流式MRD',
      '多参数流式MRD',
      '异常免疫表型细胞比例',
      '异常表型细胞比例',
      'MRD',
      'MRD%',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0.01,
    category: 'mrd',
    precision: 4,
    description: '比普通涂片灵敏百倍的深度缓解指标，流式 MRD 阴性（常以 < 0.01% 即 10^-4 为界）提示复发风险低。',
  },
  {
    code: 'PB_MRD_FLOW',
    nameCn: '外周血流式残留(MRD)',
    nameEn: 'Peripheral Blood Flow Cytometry MRD',
    aliases: ['外周血流式微小残留', '外周血流式残留', '外周血流式MRD', '外周血微小残留', 'PB-MRD'],
    unit: '%',
    refLow: 0,
    refHigh: 0.01,
    category: 'mrd',
    precision: 4,
    description: '外周血多参数流式微小残留监测指标，缓解期应保持阴性（0%）。',
  },
  {
    code: 'MRD_CD34_PCT',
    nameCn: '流式CD34+细胞比例',
    nameEn: 'Flow Cytometry CD34+ Cell Percentage',
    aliases: ['流式CD34+细胞比例', 'CD34+细胞占有核细胞', 'CD34+原始细胞比例', 'CD34+细胞比例', 'CD34+%'],
    unit: '%',
    refLow: 0,
    refHigh: 2.0,
    category: 'mrd',
    precision: 2,
    description: '流式免疫分型报告中 CD34+ 造血干/祖细胞占有核细胞比例，需结合表型是否异常综合判读。',
  },
  // 3. Molecular Fusion / Mutation Gene Quantitative
  {
    code: 'WT1_PCT',
    nameCn: 'WT1基因定量',
    nameEn: 'WT1 Gene Expression',
    aliases: ['WT1基因定量', 'WT1/ABL', 'WT1/ABL1', 'WT1表达量', 'WT1定量', 'WT1'],
    unit: '%',
    refLow: 0,
    refHigh: 0.6,
    category: 'gene',
    precision: 4,
    description: '泛白血病分子学监测标志物（骨髓阴性阈值常在 0.5%~0.6% 以内，外周血常更低），需重点关注连续上升趋势。',
  },
  {
    code: 'FLT3_ITD',
    nameCn: 'FLT3-ITD基因定量',
    nameEn: 'FLT3-ITD Quantitative / Allelic Ratio',
    aliases: [
      'FLT3-ITD基因定量',
      'FLT3-ITD突变定量',
      'FLT3-ITD定量',
      'FLT3-ITD等位基因比率',
      'FLT3-ITD突变负荷',
      'FLT3-ITD比值',
      'FLT3/ITD',
      'FLT3-ITD',
      'FLT3ITD',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'gene',
    precision: 4,
    description: 'AML 重要驱动突变与高敏残留监测指标，缓解及移植后应维持阴性(0%)，亦用于指导吉瑞替尼/索拉非尼等靶向维持治疗。',
  },
  {
    code: 'BCR_ABL_PCT',
    nameCn: 'BCR-ABL融合基因(IS)',
    nameEn: 'BCR-ABL1 IS Quantitative',
    aliases: [
      'BCR-ABL融合基因',
      'BCR::ABL1',
      'BCR/ABL(IS)',
      'BCR-ABL(P210)',
      'BCR-ABL(P190)',
      'BCR-ABL定量',
      'BCR/ABL',
      'BCR-ABL',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0.0032,
    category: 'gene',
    precision: 4,
    description: 'Ph+ ALL 及 CML 核心分子残留指标（≤ 0.1% 为 MMR，≤ 0.0032% 为 MR4.5 深度分子缓解）。',
  },
  {
    code: 'RUNX1_RUNX1T1',
    nameCn: 'AML1-ETO(RUNX1-RUNX1T1)',
    nameEn: 'RUNX1-RUNX1T1 Quantitative',
    aliases: [
      'AML1-ETO融合基因',
      'AML1-ETO定量',
      'RUNX1-RUNX1T1定量',
      'RUNX1::RUNX1T1',
      'RUNX1-RUNX1T1',
      'AML1/ETO',
      'AML1-ETO',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'gene',
    precision: 4,
    description: 't(8;21) 急性髓系白血病核心融合基因定量监测指标，巩固及随访期应持续下降并维持低水平/转阴。',
  },
  {
    code: 'CBFB_MYH11',
    nameCn: 'CBFβ-MYH11融合基因',
    nameEn: 'CBFB-MYH11 Quantitative',
    aliases: [
      'CBFβ-MYH11融合基因',
      'CBFB-MYH11融合基因',
      'CBFβ-MYH11定量',
      'CBFB::MYH11',
      'CBFβ/MYH11',
      'CBFβ-MYH11',
      'CBFB-MYH11',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'gene',
    precision: 4,
    description: 'inv(16) 急性髓系白血病核心融合基因定量指标，用于分子学微小残留动态追踪。',
  },
  {
    code: 'PML_RARA',
    nameCn: 'PML-RARα融合基因',
    nameEn: 'PML-RARA Quantitative',
    aliases: [
      'PML-RARα融合基因',
      'PML-RARA融合基因',
      'PML-RARα定量',
      'PML::RARA',
      'PML/RARα',
      'PML-RARα',
      'PML-RARA',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'gene',
    precision: 4,
    description: '急性早幼粒细胞白血病(APL/M3)核心融合基因定量指标，缓解后应持续保持分子学阴性(0%)。',
  },
  {
    code: 'NPM1_PCT',
    nameCn: 'NPM1基因突变定量',
    nameEn: 'NPM1 Mutation Quantitative',
    aliases: ['NPM1基因突变定量', 'NPM1基因定量', 'NPM1突变定量', 'NPM1-A定量', 'NPM1定量', 'NPM1/ABL', 'NPM1'],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'gene',
    precision: 4,
    description: '伴 NPM1 突变 AML 的高敏分子学微小残留核心监测指标。',
  },
  {
    code: 'KMT2A_MLL',
    nameCn: 'MLL(KMT2A)融合基因定量',
    nameEn: 'KMT2A (MLL) Fusion Quantitative',
    aliases: [
      'MLL融合基因定量',
      'KMT2A融合基因定量',
      'MLL相关融合基因',
      'KMT2A重排定量',
      'MLL-AF9',
      'MLL-AF4',
      'MLL-PTD',
      'KMT2A',
    ],
    unit: '%',
    refLow: 0,
    refHigh: 0,
    category: 'gene',
    precision: 4,
    description: '11q23/KMT2A(MLL)重排白血病分子学残留定量指标，移植前后需密切随访。',
  },
  // 4. Post-Transplant Donor Chimerism (STR)
  {
    code: 'CHIMERISM_TOTAL',
    nameCn: '供者总嵌合率(STR)',
    nameEn: 'Total Donor Chimerism',
    aliases: ['供者总嵌合率', '供者嵌合率', '全血供者嵌合率', '骨髓供者嵌合率', 'STR嵌合率', '供体嵌合比例', '嵌合率'],
    unit: '%',
    refLow: 95.0,
    refHigh: 100.0,
    category: 'chimerism',
    precision: 2,
    description: '异基因移植植活核心指标：> 95%（理想为 99%~100% 完全供者嵌合），若进行性下降需高度警惕混合嵌合或复发。',
  },
  {
    code: 'CHIMERISM_T',
    nameCn: 'T细胞供者嵌合率(CD3+)',
    nameEn: 'T-Cell Donor Chimerism',
    aliases: ['T细胞供者嵌合率', 'CD3+T细胞嵌合率', 'CD3+细胞嵌合率', 'T淋巴细胞嵌合率', 'T细胞嵌合率'],
    unit: '%',
    refLow: 95.0,
    refHigh: 100.0,
    category: 'chimerism',
    precision: 2,
    description: '反映供者 CD3+ T 淋巴细胞免疫占据比例，指导免疫抑制剂减停或供者淋巴细胞输注(DLI)。',
  },
  {
    code: 'CHIMERISM_B',
    nameCn: 'B细胞供者嵌合率(CD19+)',
    nameEn: 'B-Cell Donor Chimerism',
    aliases: ['B细胞供者嵌合率', 'CD19+B细胞嵌合率', 'CD19+细胞嵌合率', 'B淋巴细胞嵌合率', 'B细胞嵌合率'],
    unit: '%',
    refLow: 95.0,
    refHigh: 100.0,
    category: 'chimerism',
    precision: 2,
    description: '反映移植后供者 CD19+ B 淋巴细胞亚群嵌合状态。',
  },
  {
    code: 'CHIMERISM_NK',
    nameCn: 'NK细胞供者嵌合率(CD56+)',
    nameEn: 'NK-Cell Donor Chimerism',
    aliases: ['NK细胞供者嵌合率', 'CD56+NK细胞嵌合率', 'CD56+细胞嵌合率', 'NK细胞嵌合率'],
    unit: '%',
    refLow: 95.0,
    refHigh: 100.0,
    category: 'chimerism',
    precision: 2,
    description: '反映移植后供者 CD56+ NK 细胞亚群早期植入与嵌合水平。',
  },
  // Coagulation
  {
    code: 'PT',
    nameCn: '凝血酶原时间',
    nameEn: 'Prothrombin Time',
    aliases: ['凝血酶原时间', 'PT'],
    unit: 's',
    refLow: 10.0,
    refHigh: 14.0,
    category: 'coagulation',
    precision: 1,
    description: '反映外源性凝血系统功能及肝脏合成凝血因子能力。',
  },
  {
    code: 'INR',
    nameCn: '国际标准化比值',
    nameEn: 'International Normalized Ratio',
    aliases: ['国际标准化比值', 'INR', 'PT-INR'],
    unit: '',
    refLow: 0.8,
    refHigh: 1.2,
    category: 'coagulation',
    precision: 2,
    description: '标准化 PT 比值。',
  },
  {
    code: 'APTT',
    nameCn: '活化部分凝血活酶时间',
    nameEn: 'Activated Partial Thromboplastin Time',
    aliases: ['活化部分凝血活酶时间', '部分凝血活酶时间', 'APTT'],
    unit: 's',
    refLow: 23.0,
    refHigh: 36.0,
    category: 'coagulation',
    precision: 1,
    description: '评估内源性凝血因子功能与出血风险的重要指标。',
  },
  {
    code: 'FIB',
    nameCn: '纤维蛋白原',
    nameEn: 'Fibrinogen',
    aliases: ['纤维蛋白原', 'FIB', 'Fbg'],
    unit: 'g/L',
    refLow: 2.0,
    refHigh: 4.0,
    category: 'coagulation',
    precision: 2,
    description: '使用门冬酰胺酶化疗或合并 DIC 时常显著降低（< 1.0~1.5 g/L 需评估补充纤维蛋白原/冷沉淀）。',
  },
  {
    code: 'D_DIMER',
    nameCn: 'D-二聚体',
    nameEn: 'D-Dimer',
    aliases: ['D-二聚体', 'D二聚体', 'D-Dimer', 'DD', 'D_DIMER'],
    unit: 'mg/L',
    refLow: 0,
    refHigh: 0.5,
    category: 'coagulation',
    precision: 2,
    description: '纤维蛋白降解产物，PICC/输液港置管血栓筛查及 DIC 监测常用指标。',
  },
];

export const KEY_TREND_CODES = ['WBC', 'NEUT_ABS', 'HGB', 'PLT', 'NEUT_PCT', 'LYMPH_PCT', 'RBC', 'CRP'];
export const CORE_CBC_FOUR_CODES = ['WBC', 'NEUT_ABS', 'HGB', 'PLT'] as const;
export const CORE_BIOCHEM_FOUR_CODES = ['ALT', 'TBIL', 'CREA', 'K'] as const;

export interface CoreFourTrendConfig {
  codes: readonly string[];
  modeLabel: string;
  description: string;
}

export const CORE_FOUR_TREND_CONFIGS: Partial<Record<ReportType, CoreFourTrendConfig>> = {
  blood_routine: {
    codes: CORE_CBC_FOUR_CODES,
    modeLabel: '血象四联同屏',
    description: '纵向同屏对照白细胞、中性粒绝对值、血红蛋白与血小板走势，点击任一卡片可切入详图：',
  },
  biochemistry: {
    codes: CORE_BIOCHEM_FOUR_CODES,
    modeLabel: '肝肾四联同屏',
    description: '纵向同屏对照谷丙转氨酶、总胆红素、血肌酐与血钾走势，点击任一卡片可切入详图：',
  },
};

export function getCoreFourTrendConfig(reportType?: string | null): CoreFourTrendConfig | null {
  if (reportType === 'blood_routine') return CORE_FOUR_TREND_CONFIGS.blood_routine ?? null;
  if (reportType === 'biochemistry') return CORE_FOUR_TREND_CONFIGS.biochemistry ?? null;
  return null;
}

const INDICATOR_MAP = new Map<string, IndicatorDefinition>(
  CBC_INDICATORS.map((item) => [item.code, item])
);

function normalizeAlias(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[\s\-_()（）:：·]/g, '');
}

const SHORT_ASCII_RE = /^[A-Z0-9]{1,3}$/;

const ALIAS_INDEX: Array<{ normalized: string; def: IndicatorDefinition; isShortAscii: boolean }> =
  (() => {
    const entries: Array<{ normalized: string; def: IndicatorDefinition; isShortAscii: boolean }> =
      [];
    for (const def of CBC_INDICATORS) {
      const normCode = normalizeAlias(def.code);
      entries.push({
        normalized: normCode,
        def,
        isShortAscii: SHORT_ASCII_RE.test(normCode),
      });
      for (const alias of def.aliases) {
        const normAlias = normalizeAlias(alias);
        entries.push({
          normalized: normAlias,
          def,
          isShortAscii: SHORT_ASCII_RE.test(normAlias),
        });
      }
    }
    return entries.sort((a, b) => b.normalized.length - a.normalized.length);
  })();

export function customIndicatorToDefinition(custom: CustomIndicatorDef): IndicatorDefinition {
  return {
    code: custom.code.toUpperCase(),
    nameCn: custom.nameCn,
    nameEn: custom.code.toUpperCase(),
    aliases: [custom.nameCn, custom.code.toUpperCase()],
    unit: custom.unit,
    refLow: custom.refLow ?? 0,
    refHigh: custom.refHigh ?? 0,
    category: custom.category ?? 'custom',
    precision: 2,
    description: '用户自定义的个性化检验指标。',
  };
}

export function getIndicatorDef(
  code: string,
  customDefs?: CustomIndicatorDef[]
): IndicatorDefinition | undefined {
  const upper = code.toUpperCase();
  const builtin = INDICATOR_MAP.get(upper);
  if (builtin) return builtin;
  const custom = customDefs?.find((c) => c.code.toUpperCase() === upper);
  return custom ? customIndicatorToDefinition(custom) : undefined;
}

export function isProcalcitoninContext(rawName: string, unitOrContext?: string): boolean {
  if (/降钙素|PROCAL/i.test(rawName)) return true;
  if (/血小板|压积|比积|比容/.test(rawName)) return false;
  if (unitOrContext && /(?:ng|ug|μg|pg)\s*\/\s*(?:m?l)/i.test(unitOrContext)) {
    return true;
  }
  return false;
}

export function matchIndicatorByName(
  rawName: string,
  customDefs?: CustomIndicatorDef[],
  unitOrContext?: string
): IndicatorDefinition | undefined {
  const norm = normalizeAlias(rawName);
  if (!norm) return undefined;

  if (customDefs && customDefs.length > 0) {
    for (const c of customDefs) {
      const codeNorm = normalizeAlias(c.code);
      const nameNorm = normalizeAlias(c.nameCn);
      if (norm === codeNorm || (nameNorm && norm === nameNorm)) {
        return customIndicatorToDefinition(c);
      }
    }
  }

  // Disambiguate PCT: Plateletcrit (%) vs Procalcitonin (ng/mL)
  if (norm === 'PCT' || /\bPCT\b/i.test(rawName)) {
    if (isProcalcitoninContext(rawName, unitOrContext)) {
      return INDICATOR_MAP.get('PROCAL');
    }
  }

  const exact = ALIAS_INDEX.find((item) => item.normalized === norm);
  if (exact) return exact.def;

  const upperRaw = rawName.toUpperCase();
  if (customDefs && customDefs.length > 0) {
    for (const c of customDefs) {
      const codeNorm = normalizeAlias(c.code);
      const nameNorm = normalizeAlias(c.nameCn);
      if (nameNorm.length >= 2 && norm.includes(nameNorm)) {
        return customIndicatorToDefinition(c);
      }
      if (codeNorm.length >= 2) {
        const isShortAscii = SHORT_ASCII_RE.test(codeNorm);
        if (isShortAscii) {
          const escaped = codeNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const boundaryRe = new RegExp(`(^|[^A-Z0-9])${escaped}([^A-Z0-9]|$)`);
          if (boundaryRe.test(upperRaw)) {
            return customIndicatorToDefinition(c);
          }
        } else if (norm.includes(codeNorm)) {
          return customIndicatorToDefinition(c);
        }
      }
    }
  }

  return ALIAS_INDEX.find((item) => {
    if (item.normalized.length < 2) return false;
    if (item.isShortAscii) {
      // Short ASCII codes like NA, CA, CL, MG, TP, PA must appear on non-alphanumeric boundaries so "CA125" or "ANA" won't match
      const boundaryRe = new RegExp(`(^|[^A-Z0-9])${item.normalized}([^A-Z0-9]|$)`);
      return boundaryRe.test(upperRaw);
    }
    return norm.includes(item.normalized);
  })?.def;
}

export function computeFlag(
  value: number,
  refLow: number | null,
  refHigh: number | null
): AbnormalFlag {
  if (Number.isNaN(value)) return 'normal';
  if (refHigh !== null && value > refHigh) return 'high';
  if (refLow !== null && value < refLow) return 'low';
  return 'normal';
}

export interface IndicatorAlertEvaluation {
  flag: AbnormalFlag;
  isCritical: boolean;
  criticalReason: 'low' | 'high' | null;
}

/**
 * Evaluate standard reference-range abnormality and personal critical thresholds.
 * Critical thresholds trigger inclusively (`<= minCritical` or `>= maxCritical`) when enabled.
 */
export function evaluateIndicatorAlert(
  value: number,
  refLow: number | null,
  refHigh: number | null,
  rule?: IndicatorAlertRule | null
): IndicatorAlertEvaluation {
  const flag = computeFlag(value, refLow, refHigh);
  if (Number.isNaN(value) || !rule?.enabled) {
    return { flag, isCritical: false, criticalReason: null };
  }
  if (rule.minCritical !== null && value <= rule.minCritical) {
    return { flag, isCritical: true, criticalReason: 'low' };
  }
  if (rule.maxCritical !== null && value >= rule.maxCritical) {
    return { flag, isCritical: true, criticalReason: 'high' };
  }
  return { flag, isCritical: false, criticalReason: null };
}

export function formatIndicatorValue(value: number, code: string): string {
  const def = getIndicatorDef(code);
  const precision = def ? def.precision : 2;
  if (Number.isInteger(value) && precision === 0) return String(value);
  return value.toFixed(precision).replace(/\.?0+$/, '');
}

export function inferReportTypeFromValues(
  values: Array<{ indicatorCode: string }>,
  customDefs?: CustomIndicatorDef[]
): ReportType {
  if (!values || values.length === 0) return 'blood_routine';
  const counts: Record<ReportType, number> = {
    blood_routine: 0,
    biochemistry: 0,
    drug_level: 0,
    infection: 0,
    bone_marrow: 0,
    mrd: 0,
    gene: 0,
    chimerism: 0,
    coagulation: 0,
    other: 0,
  };
  for (const item of values) {
    const def = getIndicatorDef(item.indicatorCode, customDefs);
    if (!def) {
      counts.other++;
    } else {
      const mapped = mapIndicatorCategoryToReportType(def.category);
      counts[mapped]++;
    }
  }

  const classifiedTypes = (
    [
      'mrd',
      'gene',
      'chimerism',
      'bone_marrow',
      'drug_level',
      'infection',
      'blood_routine',
      'biochemistry',
      'coagulation',
    ] as const
  ).filter((t) => counts[t] > 0);

  if (classifiedTypes.length === 1) {
    return classifiedTypes[0];
  }
  if (classifiedTypes.length > 1) {
    const sorted = [...classifiedTypes].sort((a, b) => counts[b] - counts[a]);
    const topType = sorted[0];
    const secondType = sorted[1];
    if (counts[topType] > counts[secondType] && counts[topType] >= values.length * 0.5) {
      return topType;
    }
    return 'other';
  }
  return 'other';
}
