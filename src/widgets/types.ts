export type WidgetProfileConfig = {
  profileId?: string;
};

export interface WidgetDoseItem {
  time: string;
  name: string;
  dosageText: string;
  status: 'taken' | 'skipped' | 'none';
}

// NOTE: Keep optional fields omitted (undefined) rather than `null`, because
// `expo-widgets` persists props directly into iOS `UserDefaults`, which rejects `NSNull`.
export interface ProfileMedicationWidgetData {
  profileId: string;
  profileName: string;
  profileRelation: string;
  profileColor: string;
  dateStr: string;
  totalCount: number;
  takenCount: number;
  skippedCount: number;
  pendingCount: number;
  nextDoseTime?: string;
  nextDoseName?: string;
  nextDoseDosage?: string;
  holdWarningTitle?: string;
  lowStockCount: number;
  lowStockText?: string;
  items: WidgetDoseItem[];
}

export interface ProfileRecheckMilestoneWidgetData {
  profileId: string;
  profileName: string;
  profileRelation: string;
  profileColor: string;
  dateStr: string;
  recheckTitle?: string;
  recheckDateStr?: string;
  recheckTimeStr?: string;
  recheckDays?: number;
  recheckIsToday: boolean;
  recheckIsFuture: boolean;
  recheckBadgeText: string;
  recheckSubText: string;
  milestoneTitle?: string;
  milestoneDateStr?: string;
  milestoneDays?: number;
  milestoneIsToday: boolean;
  milestoneIsFuture: boolean;
  milestoneCountText: string;
  milestoneBadgeText?: string;
  milestoneColor: string;
}

export interface WidgetIndicatorItem {
  code: string;
  name: string;
  valueText: string;
  unit: string;
  flag: 'normal' | 'high' | 'low';
  isCritical: boolean;
}

export interface ProfileReportWidgetData {
  profileId: string;
  profileName: string;
  profileRelation: string;
  profileColor: string;
  reportId?: string;
  reportDate?: string;
  reportTypeLabel: string;
  hospitalName: string;
  totalValueCount: number;
  abnormalCount: number;
  criticalCount: number;
  indicators: WidgetIndicatorItem[];
}

export interface MedicationWidgetProps {
  activeProfileId: string;
  byProfileId: Record<string, ProfileMedicationWidgetData>;
}

export interface RecheckMilestoneWidgetProps {
  activeProfileId: string;
  byProfileId: Record<string, ProfileRecheckMilestoneWidgetData>;
}

export interface LatestReportWidgetProps {
  activeProfileId: string;
  byProfileId: Record<string, ProfileReportWidgetData>;
}
