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
  'coagulation',
  'other',
];

export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  blood_routine: '血常规',
  biochemistry: '肝肾功/生化',
  coagulation: '凝血功能',
  other: '综合/其他',
};

export const REPORT_TYPE_BADGE_COLORS: Record<ReportType, { bg: string; text: string }> = {
  blood_routine: { bg: '#CCFBF1', text: '#0F766E' },
  biochemistry: { bg: '#E0F2FE', text: '#0369A1' },
  coagulation: { bg: '#EDE9FE', text: '#6D28D9' },
  other: { bg: '#F1F5F9', text: '#475569' },
};

export const REPORT_TEMPLATE_CODES: Record<ReportType, string[]> = {
  blood_routine: ['WBC', 'NEUT_PCT', 'LYMPH_PCT', 'RBC', 'HGB', 'PLT'],
  biochemistry: ['ALT', 'AST', 'TBIL', 'ALB', 'LDH', 'CREA', 'UREA', 'UA'],
  coagulation: ['PT', 'INR', 'APTT', 'FIB', 'D_DIMER'],
  other: ['WBC', 'HGB', 'PLT', 'CRP', 'ALT', 'CREA'],
};

export const KEY_CODES_BY_REPORT_TYPE: Record<ReportType, string[]> = {
  blood_routine: ['WBC', 'HGB', 'PLT', 'NEUT_PCT', 'LYMPH_PCT', 'RBC', 'NEUT_ABS', 'CRP'],
  biochemistry: ['ALT', 'AST', 'TBIL', 'ALB', 'LDH', 'CREA', 'UREA', 'UA'],
  coagulation: ['PT', 'INR', 'APTT', 'FIB', 'D_DIMER'],
  other: [],
};

export function normalizeReportType(raw?: string | null): ReportType {
  if (
    raw === 'blood_routine' ||
    raw === 'biochemistry' ||
    raw === 'coagulation' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'blood_routine';
}

export function mapIndicatorCategoryToReportType(cat?: IndicatorCategory): ReportType {
  if (cat === 'biochem') return 'biochemistry';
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
  'coagulation',
  'custom',
];

export const CATEGORY_LABELS: Record<IndicatorCategory, string> = {
  wbc: '白细胞系',
  rbc: '红细胞与铁代谢',
  plt: '血小板系',
  inflammation: '炎性指标',
  biochem: '生化指标（肝肾功/LDH）',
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
    description: '反映机体免疫与感染情况，升高常见于细菌感染或应激，降低需关注骨髓造血或病毒感染。',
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
    description: '白细胞中最主要的吞噬细胞比例，急性细菌感染时常升高。',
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
    description: '参与特异性免疫反应，病毒感染时常见升高。',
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
    description: '免疫系统清道夫细胞比例，部分感染恢复期或慢性炎症时可能升高。',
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
    description: '过敏性疾病或寄生虫感染时常升高。',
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
    description: '评估抗细菌感染能力的关键绝对值指标，化疗或用药监测重点关注项。',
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
    description: '反映淋巴细胞真实数量，不受其他白细胞波动影响。',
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
    description: '携氧核心细胞数量，贫血或红细胞增多症的核心判断指标。',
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
    description: '评估是否贫血及贫血程度的最直接指标。',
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
    description: '反映红细胞大小是否均一，缺铁性贫血早期常见升高。',
  },
  {
    code: 'RDW_SD',
    nameCn: '红细胞分布宽度SD',
    nameEn: 'Red Cell Distribution Width SD',
    aliases: ['红细胞体积分布宽度标准差', '红细胞分布宽度标准差', '红细胞分布宽度SD', 'RDW-SD', 'RDW_SD'],
    unit: 'fL',
    refLow: 39.0,
    refHigh: 52.3,
    category: 'rbc',
    precision: 1,
    description: '以标准差（fL）衡量红细胞体积离散程度，与 RDW-CV 联合评估贫血分型。',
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
    description: '止血与凝血的关键指标，过低增加出血风险，过高需注意血栓风险。',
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
    description: '反映骨髓巨核细胞生成血小板的状态。',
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
    description: '血小板在全血中所占的容积百分比。',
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
    description: '大血小板占全部血小板的比例，反映骨髓巨核细胞新生血小板活跃度。',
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
    description: '非特异性急性时相蛋白，常随细菌感染、组织损伤快速升高。',
  },
  {
    code: 'HS_CRP',
    nameCn: '超敏C反应蛋白',
    nameEn: 'High-Sensitivity CRP',
    aliases: ['超敏C反应蛋白', '高敏C反应蛋白', 'hs-CRP', 'HS-CRP', 'hsCRP'],
    unit: 'mg/L',
    refLow: 0,
    refHigh: 3.0,
    category: 'inflammation',
    precision: 2,
    description: '对低水平炎症变化更敏感的 C 反应蛋白检测项目。',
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
    description: '反映骨髓红系造血活跃度及贫血治疗后的骨髓造血恢复情况。',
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
    description: '评估体内铁储备、诊断缺铁性贫血或监测反复输血铁过载的重要指标。',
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
    description: '反映炎症或免疫活动程度，升高常见于感染、风湿免疫病或组织损伤。',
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
    description: '急性时相炎症反应蛋白，在病毒及细菌早期感染时均可明显升高。',
  },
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
    description: '监测肝细胞损伤与药物性肝功能变化的核心指标。',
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
    description: '与 ALT 联合用于评估肝功能及心肌/肌肉组织代谢情况。',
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
    description: '用于评估胆红素代谢、黄疸及溶血性贫血情况。',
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
    description: '反映营养状况、肝脏合成功能及体液胶体渗透压。',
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
    description: '血液病及溶血随访中常用酶学指标，细胞破坏增多时可升高。',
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
    description: '评估肾小球滤过功能与药物肾安全性监测的常见指标。',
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
    description: '反映肾脏排泄功能与蛋白质代谢状况。',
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
    description: '嘌呤代谢终产物，化疗/免疫治疗及肾功随访常需关注。',
  },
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
    description: '反映外源性凝血系统功能及抗凝治疗监测。',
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
    description: '标准化 PT 比值，口服抗凝药物患者常需定期监测。',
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
    description: '凝血因子 I，参与血栓形成，同时受炎症反应影响。',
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
    description: '纤维蛋白降解产物，升高提示体内存在继发性纤溶或血栓风险。',
  },
];

export const KEY_TREND_CODES = ['WBC', 'HGB', 'PLT', 'NEUT_PCT', 'LYMPH_PCT', 'RBC', 'NEUT_ABS', 'CRP'];

const INDICATOR_MAP = new Map<string, IndicatorDefinition>(
  CBC_INDICATORS.map((item) => [item.code, item])
);

function normalizeAlias(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[\s\-_()（）:：·]/g, '');
}

const ALIAS_INDEX: Array<{ normalized: string; def: IndicatorDefinition }> = (() => {
  const entries: Array<{ normalized: string; def: IndicatorDefinition }> = [];
  for (const def of CBC_INDICATORS) {
    entries.push({ normalized: normalizeAlias(def.code), def });
    for (const alias of def.aliases) {
      entries.push({ normalized: normalizeAlias(alias), def });
    }
  }
  // Longer aliases first to avoid matching "白细胞" before "白细胞计数" or "中性粒细胞百分比" before "中性粒细胞"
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

export function matchIndicatorByName(
  rawName: string,
  customDefs?: CustomIndicatorDef[]
): IndicatorDefinition | undefined {
  const norm = normalizeAlias(rawName);
  if (!norm) return undefined;

  if (customDefs && customDefs.length > 0) {
    for (const c of customDefs) {
      const codeNorm = normalizeAlias(c.code);
      const nameNorm = normalizeAlias(c.nameCn);
      if (norm === codeNorm || norm === nameNorm) {
        return customIndicatorToDefinition(c);
      }
    }
  }

  const exact = ALIAS_INDEX.find((item) => item.normalized === norm);
  if (exact) return exact.def;

  // Contains match for hospital names like "★白细胞计数(WBC)"
  return ALIAS_INDEX.find((item) => item.normalized.length >= 2 && norm.includes(item.normalized))?.def;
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
  return Number.isInteger(value) && precision === 0 ? String(value) : value.toFixed(precision).replace(/\.?0+$/, '');
}

export function inferReportTypeFromValues(
  values: Array<{ indicatorCode: string }>,
  customDefs?: CustomIndicatorDef[]
): ReportType {
  if (!values || values.length === 0) return 'blood_routine';
  const counts: Record<ReportType, number> = {
    blood_routine: 0,
    biochemistry: 0,
    coagulation: 0,
    other: 0,
  };
  for (const item of values) {
    const def = getIndicatorDef(item.indicatorCode, customDefs);
    if (!def) {
      counts.other++;
    } else if (def.category === 'biochem') {
      counts.biochemistry++;
    } else if (def.category === 'coagulation') {
      counts.coagulation++;
    } else if (def.category === 'custom') {
      counts.other++;
    } else {
      counts.blood_routine++;
    }
  }

  const nonZeroTypes = (['blood_routine', 'biochemistry', 'coagulation'] as const).filter(
    (t) => counts[t] > 0
  );
  if (nonZeroTypes.length === 1) {
    return nonZeroTypes[0];
  }
  if (nonZeroTypes.length > 1) {
    const sorted = [...nonZeroTypes].sort((a, b) => counts[b] - counts[a]);
    // Pure mixed panels become 'other', whereas 1-2 incidental markers alongside a clear main panel stay classified
    if (counts[sorted[0]] >= values.length * 0.75) {
      return sorted[0];
    }
    return 'other';
  }
  return 'other';
}
