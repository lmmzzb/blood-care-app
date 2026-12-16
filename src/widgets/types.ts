export type WidgetProfileConfig = {
  profileId?: string;
};

export interface WidgetDoseItem {
  time: string;
  name: string;
  dosageText: string;
  status: 'taken' | 'skipped' | 'none';
}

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
  nextDoseTime: string | null;
  nextDoseName: string | null;
  nextDoseDosage: string | null;
  holdWarningTitle: string | null;
  lowStockCount: number;
  lowStockText: string | null;
  items: WidgetDoseItem[];
}

export interface ProfileRecheckMilestoneWidgetData {
  profileId: string;
  profileName: string;
  profileRelation: string;
  profileColor: string;
  dateStr: string;
  recheckTitle: string | null;
  recheckDateStr: string | null;
  recheckTimeStr: string | null;
  recheckDays: number | null;
  recheckIsToday: boolean;
  recheckIsFuture: boolean;
  recheckBadgeText: string;
  recheckSubText: string;
  milestoneTitle: string | null;
  milestoneDateStr: string | null;
  milestoneDays: number | null;
  milestoneIsToday: boolean;
  milestoneIsFuture: boolean;
  milestoneCountText: string;
  milestoneBadgeText: string | null;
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
  reportId: string | null;
  reportDate: string | null;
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
