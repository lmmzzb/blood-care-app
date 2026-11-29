<div align="center">

# 血康助手 · Blood Care App

**本地优先的跨平台个人血常规检验报告与用药管理助手**  
*A local-first, cross-platform personal CBC (Complete Blood Count) report & medication tracker built with Expo and React Native.*

**[简体中文](#简体中文)** &nbsp;|&nbsp; **[English](#english)**

![Expo](https://img.shields.io/badge/Expo-~58.0.26-000020?style=flat-square&logo=expo)
![React Native](https://img.shields.io/badge/React%20Native-0.88.1-61DAFB?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-~6.0.3-3178C6?style=flat-square&logo=typescript)
![Platform](https://img.shields.io/badge/Platform-iOS%20%7C%20Android%20%7C%20Web-0D9488?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)

</div>

---

## 简体中文

> [Switch to English →](#english)

### 项目简介

**血康助手（`blood-care-app`）** 是一款面向个人与患者的**血常规（CBC）检验报告记录、指标趋势追踪及每日用药打卡**跨平台应用（支持 **iOS / Android / Web**）。

- **完全本地优先**：无自建后端服务器，所有检验报告、指标数值与用药记录均存储在用户设备本地（移动端使用 `expo-sqlite`，Web 端使用 `localStorage`）。
- **隐私可控的 AI 识别（可选）**：电子文本 PDF 与复制文本可离线直接解析；仅当用户主动配置 OpenAI 兼容接口与 API Key 时，才向用户指定的接口发送化验单文本或图片进行结构化识别。
- **开箱即用演示数据**：首次启动会自动预置 3 份示例血常规报告与 2 个示例用药计划，方便快速体验完整流程。

---

### 核心功能

#### 1. 多渠道检验报告导入与解析
- **PDF 导入**：内置纯 JS PDF 流解析器（基于 `pako`），可离线解压 `/FlateDecode` 文本流提取指标，也可从扫描件 PDF 中提取内嵌 JPEG（`/DCTDecode`）配合视觉大模型识别。
- **拍照 / 相册识图**：调用系统相机或相册上传化验单照片，通过用户配置的 OpenAI 兼容视觉模型提取日期、医院和指标数值。
- **粘贴文本识别**：支持从医院公众号/小程序/PDF 复制报告文本一键解析（优先尝试 AI 提取，失败时自动降级为本地正则与别名规则解析），内置示例报告文本。
- **手动录入与编辑**：提供常用 6 项空白模板及 24 项内置标准指标选择器，支持校对实测值、单位、参考区间并自动计算异常标记（正常 / 偏高 `↑` / 偏低 `↓`）。

#### 2. 报告档案与分组详情
- **快速检索与筛选**：支持按医院名称、检查日期、复查备注、来源文件名搜索，并支持「仅看含异常指标」过滤。
- **按临床系别分组展示**：详情页将指标按**白细胞系、红细胞与血红蛋白、血小板系、炎性指标**四大类清晰呈现，点击任意指标可直接跳转至对应的趋势分析页。

#### 3. 指标趋势可视化
- **纯 SVG 交互趋势图**：展示指标随时间变化曲线、绿色正常参考区间背景带及异常数据点高亮；点击任意数据点可查看当次日期、医院、数值与状态徽标。
- **统计摘要与临床说明**：自动计算最新数值、历史最高/最低值及较上次变化量，并附带指标临床含义说明与历史记录列表。

#### 4. 用药计划、打卡与本地提醒
- **今日打卡看板**：首页总览与用药页同步展示今日应服药时段与完成进度百分比，支持一键打卡/取消。
- **用药计划管理**：支持新增、编辑、启停开关与删除用药计划，支持预设时段与自定义 `HH:mm` 多时段配置。
- **每日定时本地通知**：在 iOS / Android 端通过 `expo-notifications` 自动按服药时间调度每日重复提醒。

#### 5. AI 配置与数据备份
- **OpenAI 兼容接口配置**：内置 OpenAI、通义千问（Qwen-VL）、DeepSeek 预设模板，API Key 仅保存在本机。
- **JSON 全量备份与恢复**：支持导出全部报告、用药计划与打卡记录为 JSON 文件（**导出时自动清空 `apiKey` 防止泄露**），并支持从 JSON 备份恢复、重载示例数据或清空本地数据。
- **深浅色主题自适应**：自动跟随系统浅色/深色外观切换配色。

---

### 技术栈与项目结构

| 类别 | 技术选型 |
| --- | --- |
| 核心框架 | Expo `~58.0.26` · React `19.3.0` · React Native `0.88.1` |
| 路由与语言 | Expo Router `~58.0.32`（`typedRoutes` + `reactCompiler`）· TypeScript `~6.0.3` |
| 本地存储 | `expo-sqlite`（iOS / Android `blood_care.db`）· `localStorage`（Web） |
| 数据可视化 | `react-native-svg` |
| PDF 与文件 | `pako` · `expo-document-picker` · `expo-image-picker` · `expo-file-system` · `expo-sharing` |
| 本地提醒 | `expo-notifications` |

```text
src/
├── app/                      # Expo Router 页面与路由
│   ├── _layout.tsx           # 根布局（数据库与通知初始化、路由栈配置）
│   ├── (tabs)/               # 底部 4 个主标签页：总览 / 报告 / 趋势 / 用药
│   ├── import-report.tsx     # 导入与编辑检验报告（PDF / 图片 / 文本 / 手动）
│   ├── report/[id].tsx       # 报告详情页（按指标类别分组展示）
│   └── settings.tsx          # AI 接口配置与 JSON 数据备份恢复
├── components/               # BloodTrendChart（SVG 趋势图）、FlagBadge、MedicalDisclaimer
├── constants/                # 24 项血常规与炎性指标定义（cbcIndicators.ts）、深浅色板（palette.ts）
├── db/                       # 存储抽象层（shared.ts、原生 storageDriver.ts、Web storageDriver.web.ts）
├── services/                 # pdfParser.ts（PDF/文本/AI 解析）、notifications.ts、backup.ts
└── types/                    # 核心 TypeScript 领域模型（domain.ts）
```

---

### 快速开始

1. **安装依赖**

   ```bash
   npm install
   ```

2. **启动开发服务器**

   ```bash
   npm start
   ```

3. **运行指定平台**

   ```bash
   npm run android   # Android 模拟器或真机
   npm run ios       # iOS 模拟器（需 macOS）
   npm run web       # 浏览器 Web 预览
   ```

4. **代码检查**

   ```bash
   npm run lint
   ```

---

### 平台差异与免责声明

- **Web 端限制**：浏览器预览不支持 `expo-notifications` 系统级定时推送通知（仅原生端可用）；Web 端数据保存在当前浏览器的 `localStorage` 中。
- **扫描件 PDF 说明**：未加密电子文本 PDF 可直接离线提取；若为纯图片扫描件或特殊字体编码的 PDF，需配置支持视觉的多模态 AI API Key，或改用「拍照/相册识图」「粘贴文本」「手动录入」。
- **医疗免责声明**：本应用仅用于个人血常规检验数据记录与用药提醒，**不构成医疗诊断或用药建议**，任何异常指标或健康问题请及时咨询专业医生。

---

## English

> [← 切换回简体中文](#简体中文)

### Overview

**Blood Care App (`blood-care-app`)** is a local-first, cross-platform (**iOS / Android / Web**) personal health record application built with **Expo, React Native, and Expo Router**. It focuses on **Complete Blood Count (CBC) report management, indicator trend visualization, and daily medication tracking with local reminders**.

- **Local-First Architecture**: No backend server required. All lab reports, indicator values, and medication logs stay on your device (`expo-sqlite` on native iOS/Android, `localStorage` on Web).
- **Optional BYO AI Extraction**: Selectable-text PDFs and pasted report text can be parsed completely offline. External network calls occur only if you configure your own OpenAI-compatible endpoint and API key for text or vision-based lab extraction.
- **Built-in Demo Data**: First launch automatically seeds 3 sample CBC reports and 2 sample medication plans so you can explore trends and check-ins right away.

---

### Key Features

#### 1. Multi-Source CBC Report Import & Parsing
- **PDF Import**: Pure-JavaScript PDF stream inspector powered by `pako` decompresses `/FlateDecode` text streams for offline extraction, and extracts embedded JPEG images (`/DCTDecode`) from scanned PDFs for optional AI vision recognition.
- **Camera / Photo Album OCR**: Capture paper lab reports or pick photos from the gallery to extract dates, hospital names, and indicator values via your configured OpenAI-compatible vision model.
- **Paste Text Parser**: Paste lab text copied from hospital portals/apps for instant extraction (uses AI when configured, automatically falling back to local regex + alias matching), including a built-in sample report text.
- **Manual Entry & Editing**: Quick 6-indicator starter template plus a picker for 24 built-in CBC & inflammatory indicators, live abnormal flag calculation (`normal` / `high ↑` / `low ↓`), and full edit support.

#### 2. Report Archive & Categorized Detail View
- **Search & Filter**: Search reports by hospital, date, patient note, or file name, and filter for reports containing abnormal values.
- **Categorized Breakdown**: Groups indicators into **WBC**, **RBC & Hemoglobin**, **Platelets**, and **Inflammation**. Tap any indicator row to jump directly to its historical trend chart.

#### 3. Interactive Trend Visualization
- **Custom SVG Trend Chart**: Renders historical curves over a shaded normal reference band with color-coded points; tap any point to inspect the date, hospital, value, and flag.
- **Summary Statistics & Notes**: Displays latest value, historical max/min, delta vs. previous check, clinical reference descriptions, and clickable test history.

#### 4. Medication Schedule, Check-ins & Reminders
- **Daily Check-in Dashboard**: Overview and Medications tabs track today's scheduled doses and completion progress bar with one-tap check-in toggling.
- **Plan Management**: Add, edit, enable/disable, or delete medication plans with preset times or custom `HH:mm` time slots.
- **Local Daily Notifications**: Uses `expo-notifications` on iOS & Android to schedule recurring daily dose reminders.

#### 5. AI Settings & JSON Backup
- **OpenAI-Compatible Presets**: Quick presets for OpenAI, Qwen-VL, and DeepSeek; API keys are stored strictly on-device.
- **Backup & Restore**: Export all reports, medication plans, and dose logs to a JSON file (**`apiKey` is intentionally stripped during export**), restore from JSON backups, reload demo data, or wipe local records.
- **Adaptive Light & Dark Themes**: Automatically follows system appearance.

---

### Tech Stack & Project Structure

| Layer | Technologies |
| --- | --- |
| Core | Expo `~58.0.26` · React `19.3.0` · React Native `0.88.1` |
| Navigation & Language | Expo Router `~58.0.32` (`typedRoutes` + `reactCompiler`) · TypeScript `~6.0.3` |
| Persistence | `expo-sqlite` (`blood_care.db` on native) · `localStorage` (Web) |
| Charts | `react-native-svg` |
| PDF, Media & Files | `pako` · `expo-document-picker` · `expo-image-picker` · `expo-file-system` · `expo-sharing` |
| Reminders | `expo-notifications` |

```text
src/
├── app/                      # Expo Router screens & layouts
│   ├── _layout.tsx           # Root Stack layout (DB & notification init, navigation stack)
│   ├── (tabs)/               # 4 bottom tabs: Overview / Reports / Trends / Medications
│   ├── import-report.tsx     # Report import & edit modal (PDF / image / text / manual)
│   ├── report/[id].tsx       # Report detail screen grouped by clinical category
│   └── settings.tsx          # AI API config & JSON backup/restore
├── components/               # BloodTrendChart (SVG), FlagBadge, MedicalDisclaimer
├── constants/                # 24 CBC/inflammatory definitions (cbcIndicators.ts), theme palette
├── db/                       # Storage abstraction (shared.ts, storageDriver.ts, storageDriver.web.ts)
├── services/                 # pdfParser.ts, notifications.ts, backup.ts
└── types/                    # Domain TypeScript interfaces (domain.ts)
```

---

### Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Start the Expo dev server**

   ```bash
   npm start
   ```

3. **Run on a target platform**

   ```bash
   npm run android   # Android emulator or device
   npm run ios       # iOS simulator (macOS required)
   npm run web       # Web browser preview
   ```

4. **Run linter**

   ```bash
   npm run lint
   ```

---

### Platform Notes & Disclaimer

- **Web Limitations**: System scheduled push notifications (`expo-notifications`) are only supported on native iOS/Android builds and are skipped on Web. Web data is persisted in browser `localStorage`.
- **Scanned PDFs**: Selectable-text PDFs work offline out of the box. Encrypted PDFs, custom font encodings, or scanned image PDFs require a configured vision-capable AI API key, or you can use Camera/Photo import, Paste Text, or Manual Entry.
- **Medical Disclaimer**: This app is intended solely for personal CBC lab record keeping and medication reminders. It does **not** provide medical diagnosis or treatment advice. Always consult a qualified healthcare professional regarding abnormal results.

---

### License

[MIT](./LICENSE)
