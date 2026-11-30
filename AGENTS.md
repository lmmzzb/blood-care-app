# AGENTS.md — 血康助手 (`blood-care-app`) 项目速览

> 本文件供后续对话中的 AI 助手与开发者在几秒内掌握项目定位、代码地图、数据流与关键约束。

## 1. 项目一句话定位

**血康助手（`blood-care-app`）** 是一个基于 **Expo + React Native + Expo Router** 的跨平台（iOS / Android / Web）**本地优先个人健康记录应用**，聚焦于**血常规检验报告管理（含 PDF / 图片 / 文本解析）、指标趋势可视化、以及每日用药打卡与本地通知提醒**。

- **无后端服务器**：所有业务数据完全保存在本地（原生端用 `expo-sqlite`，Web 端用 `localStorage`）。
- **可选外接 AI**：仅在用户自行配置 OpenAI 兼容接口与 API Key 后，才向用户配置的 `apiBaseUrl/chat/completions` 发送化验单文本或图片进行结构化提取。

---

## 2. 技术栈与核心配置

- **框架**：Expo `~58.0.26` / React `19.3.0` / React Native `0.88.1` / TypeScript `~6.0.3`（`strict: true`）
- **路由**：`expo-router`（根目录 `src/app`，开启 `experiments.typedRoutes` 与 `experiments.reactCompiler`）
- **路径别名**（`tsconfig.json`）：`@/*` -> `./src/*`，`@/assets/*` -> `./assets/*`
- **关键依赖**：
  - 存储：`expo-sqlite`（原生 SQLite）、Web `localStorage`
  - PDF 解压：`pako`（纯 JS 解压 `/FlateDecode` 流）
  - 图表：`react-native-svg`（手写 SVG 折线图与正常区间带）
  - 文件与媒体：`expo-document-picker`、`expo-image-picker`、`expo-file-system`、`expo-sharing`
  - 本地提醒：`expo-notifications`
- **常用命令**（`package.json`）：`npm start`、`npm run android`、`npm run ios`、`npm run web`、`npm run lint`

---

## 3. 代码结构与文件职责

```text
src/
├── app/                          # Expo Router 页面路由
│   ├── _layout.tsx               # 根 Stack 布局：初始化通知与数据库、控制 SplashScreen、注册页面路由与原生端面容/指纹锁遮罩
│   ├── (tabs)/
│   │   ├── _layout.tsx           # 底部 4 Tab（总览/报告/趋势/用药，报告页标题「检查报告」），右上角统一跳转 /settings
│   │   ├── index.tsx             # 首页总览：家庭成员切换、报告计数直达、高亮里程碑事件、今日用药打卡（居中庆祝动效）与复查日程
│   │   ├── reports.tsx           # 检查报告页：按成员隔离、4 种快速导入入口、多期对比/问诊摘要、最近一次检查速览、分类筛选与左色条报告卡片
│   │   ├── trends.tsx            # 趋势分析：按成员隔离、指标切换条、SVG 趋势图、统计卡片、临床说明、历史列表
│   │   └── medications.tsx       # 用药与打卡：按成员隔离、今日打卡、月度服药日历、分时段差异剂量与动态余量监测（0-15天提前提醒下拉）
│   ├── import-report.tsx         # 导入/编辑报告（modal）：支持成员归属、内置+自定义指标检索新建、pdf|image|text|manual
│   ├── compare-reports.tsx       # 多期报告横向对比矩阵：固定左侧指标列，横向滚动多期数值与较前次差值
│   ├── recheck-plans.tsx         # 多项目复查计划管理：按成员隔离、按检查分类独立设置周期/单次复查、提前提醒天数、注意事项与完成顺延
│   ├── report/[id].tsx           # 报告详情：按白细胞/红细胞/血小板/炎性/生化/凝血/自定义分组展示，点击指标跳对应趋势页
│   └── settings.tsx              # 设置与备份：OpenAI 兼容接口配置、指标警戒阈值、多项目复查入口、原生生物识别锁、JSON 导出/恢复与清空数据
├── components/
│   ├── BloodTrendChart.tsx       # 纯 SVG 趋势折线图：含参考范围绿色背景带、事件/用药节点叠加、点击交互选中数据点
│   ├── FlagBadge.tsx             # 指标异常徽标（normal / high ↑ / low ↓ + critical 重点警戒）
│   ├── FormFeedback.tsx          # 表单校验与内嵌选择器：FormLabel (* 必填)、FieldErrorText、FormErrorSummary、SelectDropdown
│   ├── MedicalDisclaimer.tsx     # 医疗免责声明卡片
│   ├── MedicationCelebrationModal.tsx # 服药打卡完成居中庆祝动画弹窗（光环扩散、粒子动效与暖心鼓励文案）
│   ├── PdfNativeBridge.tsx       # 原生端隐藏 WebView PDF.js 桥接：多页文本提取与前 3 页垂直画布拼接渲染
│   ├── ProfileSwitcher.tsx         # 家庭成员档案横向切换栏与新建/编辑/删除成员弹窗
│   └── VisitSummaryModal.tsx     # 一键复诊摘要预览、编辑、复制（expo-clipboard）与系统分享弹窗
├── constants/
│   ├── cbcIndicators.ts          # 44 项内置检验指标（血常规/炎性/肝肾功生化/凝血）与自定义指标映射、别名索引、computeFlag
│   └── palette.ts                # 浅色/深色主题色板（AppPalette / useAppPalette）
├── db/
│   ├── database.ts               # 对外统一数据访问入口（转发 storageDriver 并提供 getReportById/getIndicatorTrend/JSON 导入导出）
│   ├── shared.ts                 # 跨端共享逻辑：ID 生成、多成员过滤、normalizeReportForSave、演示种子数据、StorageDriver 接口
│   ├── storageDriver.ts          # 原生端实现（expo-sqlite，数据库 blood_care.db）
│   └── storageDriver.web.ts      # Web 端实现（localStorage，键 blood_care_local_store_v1，通过平台后缀自动解析）
├── services/
│   ├── pdfInspector.ts           # 纯 JS PDF 对象/ObjStm/ToUnicode CMap 文本提取与最大内嵌图像（JPEG / FlateDecode->PNG）提取
│   ├── pdfWebRenderer.ts         # 多页画布拼接纯布局算法 computeStitchedCanvasLayout 及原生桥接注册
│   ├── pdfWebRenderer.web.ts     # Web 端兜底（pdfjs-dist）：提取加密/特殊字体文本，或将前 3 页扫描/转曲页面拼接为 JPEG
│   ├── pdfParser.ts              # 化验单本地规则解析、OpenAI 兼容文本/视觉解析与多级降级链路
│   ├── notifications.ts          # expo-notifications 每日用药提醒与一次性复查提醒封装（Android channel: medication-reminders / recheck-reminders）
│   ├── backup.ts                 # JSON 备份导出（原生写入缓存后调用系统分享；Web 触发 Blob 下载）
│   └── visitSummary.ts           # 多期报告横向对比矩阵计算与一键复诊摘要纯文本生成
└── types/
    └── domain.ts                 # 全部核心 TS 类型定义
```

---

## 4. 数据模型与存储设计

### 核心实体（`src/types/domain.ts`）
- **`MemberProfile`**：多家庭成员档案（`id`、`name`、`relation`、`avatarColor`、`createdAt`），默认 `'profile_self'`（本人）。
- **`CustomIndicatorDef`**：用户自定义化验指标定义（`code`、`nameCn`、`unit`、`refLow`、`refHigh`、`category`），持久化于 `app_settings`。
- **`ReportRecord` / `ReportWithValues` / `ReportValue`**：检验报告主表及其指标明细（含 `profileId` 与 `reportType?: 'blood_routine' | 'biochemistry' | 'coagulation' | 'other'`）；`sourceType` 为 `'pdf' | 'image' | 'text' | 'manual' | 'sample'`；`flag` 为 `'normal' | 'high' | 'low'`。支持按指标自动推断或手动切换报告类型，并在列表、对比、趋势、复查顺延与警戒阈值全链路分类联动。
- **`MedicationPlan`**：用药计划（含 `profileId`），含 `timesOfDay: string[]`（如 `["08:00", "22:00"]`）、`dosePerTime?: Record<string, number>`（支持早晚不同剂量）、`scheduleType?: 'daily' | 'interval_days' | 'weekdays'`、`intervalDays`、`weekdays`、`startDate`、`endDate`、`reminderEnabled`、`notificationIds`、`active`、`note`，以及按每日动态总用量计算的药量余量监测字段（`stockTrackingEnabled`、`stockQuantity`、`stockUnit`、`doseAmountPerIntake`、`stockLowThresholdDays` 支持 0–15 天下拉、`stockUpdatedAt`、`stockNotificationId`）。
- **`MedicationLog`**：按天和计划时间点的服药打卡记录（`dateStr: YYYY-MM-DD`，`scheduledTime: HH:mm`，`status: 'taken' | 'skipped'`）。
- **`HealthEvent`**：首页高光里程碑/事件记录（含 `profileId`、`title`、`eventDate: YYYY-MM-DD`、`note`、`icon`、`color`、`pinned`），按置顶与日期排序并在首页最上方高亮展示，支持百天/周年自动庆祝徽章及图标与主题色选择。
- **`IndicatorAlertRule`**：个人重点指标警戒线规则（`code`、`minCritical`、`maxCritical`、`enabled`），通过 `evaluateIndicatorAlert` 计算 `isCritical` 并在首页/列表/详情标红提示。
- **`RecheckPlan`**：多项目复查日程（含 `profileId`、`title`、`category`、`mode: 'recurring' | 'once'`、`intervalDays`、`nextDateStr`、`remindTime`、`advanceDays`、`note`、`lastCompletedDateStr`、`enabled`、`notificationId`），支持不同检查项目分别管理与完成顺延。
- **`AISettings`**：`providerName`、`apiBaseUrl`、`apiKey`、`modelName`（默认 `https://api.openai.com/v1` / `gpt-4o-mini`）。
- **`BackupPayload`**：`version: 1` 的全量备份 JSON 结构（含 `profiles`、`activeProfileId`、`customIndicators`、`alertRules` 与 `recheckPlans`，兼容旧版无成员字段与 `recheckReminder` 导入；导出时剥离 `apiKey` 与设备 `notificationId`）。

### SQLite 表结构（`src/db/storageDriver.ts`）
- `profiles`（成员档案表）
- `reports`、`report_values`（`FOREIGN KEY report_id ON DELETE CASCADE`；`reports` 含 `profile_id`）
- `medications`、`medication_logs`（`FOREIGN KEY plan_id ON DELETE CASCADE`；`medications` 含 `profile_id`、`dose_per_time_json` 与库存列）
- `health_events`（首页事件记录，含 `profile_id`）
- `app_settings`（KV 表：存 `has_seeded`、`active_profile_id`、`ai_settings`、`alert_rules`、`recheck_plans`、`custom_indicators`、`biometric_lock_enabled`）
- **首次启动初始化**：`initDatabase()` 确保默认 `profile_self` 档案存在，并检查 `app_settings.has_seeded`，若不存在则自动写入 `buildSeedData()` 内的 **3 份示例血常规报告 + 2 个示例用药计划**。

---

## 5. 核心业务流程速记

### A. 检验报告导入与解析（`pdfParser.ts` + `import-report.tsx`）
1. **内置标准库与自定义扩展（`cbcIndicators.ts`）**：内置 **44 项**指标（`wbc` 11 项、`rbc` 11 项、`plt` 5 项、`inflammation` 4 项、`biochem` 8 项、`coagulation` 5 项），支持在导入页新建自定义指标并保存复用于后续报告、详情分组与趋势图；`KEY_TREND_CODES` 默认关注 8 项（`WBC, HGB, PLT, NEUT_PCT, LYMPH_PCT, RBC, NEUT_ABS, CRP`）。
2. **PDF 解析链路（`pdfInspector.ts` + `pdfParser.ts` `parsePdfDocument`）**：
   - `inspectPdfBytes` 解析 PDF 间接对象与 `/ObjStm` 对象流：
     - 解析字体 `/ToUnicode` CMap（`beginbfchar` / `beginbfrange`）并结合 `q/Q/cm/Tm/Td` `(x, y)` 坐标重建表格行文本。
     - 提取全部 `/Subtype /Image` 图像并按像素面积选取最大扫描页（支持 `/DCTDecode` JPEG 及 `/FlateDecode` RGB/Gray 位图转 PNG）。
   - 若提取文本 `>= 20` 字符：优先走 AI 文本解析（若已填 `apiKey`），失败或未填 Key 则走本地规则解析 `parseCbcTextToValues`（自动忽略行号与 `-----` 未测行）；若文本未匹配出指标且存在内嵌图像，自动回退至 Case 2 视觉识别。
   - 若文本不足但有内嵌图像：需配置视觉 AI Key 走 `callOpenAICompatibleParser`（多模态 `image_url`），否则提示去设置或手动录入。
   - 若为加密/文字转曲/特殊扫描编码：提示截图后改用拍照/相册或粘贴文本。
3. **保存与校对**：用户在 `import-report.tsx` 校对或增删指标行后，调用 `saveReportWithValues`，经 `normalizeReportForSave` 重新用 `computeFlag` 计算异常标记并持久化（`INSERT OR REPLACE` + 重建 `report_values`）。

### B. 趋势分析（`trends.tsx` + `BloodTrendChart.tsx`）
- `getIndicatorTrend(code)` 遍历全部报告并按 `reportDate` 升序排列。
- 顶部胶囊列出 `KEY_TREND_CODES` 与所有已出现过的指标代码；图表支持点击数据点查看当次日期、医院、数值与异常徽标。

### C. 用药计划与打卡（`medications.tsx` + `notifications.ts`）
- 打卡状态通过 `toggleDoseLog(planId, todayStr, scheduledTime)` 在 `medication_logs` 中做切换（存在则删除、不存在则插入 `'taken'`）。
- 启用/修改/停用/删除计划时，会先取消旧的 `notificationIds`，再在非 Web 平台重新按每个 `HH:mm` 调度 `DAILY` 本地通知。

### D. 备份与隐私（`database.ts` + `backup.ts` + `settings.tsx`）
- `exportAllDataJson()` 导出备份时**刻意清空 `apiKey: ''`** 以防密钥泄露。
- `importAllDataJson()` 调用 `replaceAllFromBackup()` 清空并替换业务表（`reports`、`report_values`、`medications`、`medication_logs`），保留本地 `app_settings`。

---

## 6. 开发注意事项（代码现状与平台差异）

- **双端文件分叉**：Metro/Expo 会自动按平台解析 `storageDriver.ts`（原生）与 `storageDriver.web.ts`（Web），修改存储接口时必须同步更新 `StorageDriver` 接口及两个实现文件。
- **Web 端行为差异**：
  - 不支持 `expo-notifications`（`notifications.ts` 中 `Platform.OS === 'web'` 直接返回）。
  - 删除报告、删除用药计划、清空全部数据在 `Platform.OS === 'web'` 下直接执行而不弹 `Alert.alert` 确认框。
- **`README.md`**：已更新为中英双语项目说明，架构细节以本文件及源码为准。
