/**
 * Central exports for all React Query hooks
 * Import all hooks from a single location for convenience
 */

// Counties hooks
export {
  useCounties,
  useCountiesInfinite,
  useCountiesSearch,
  useCounty,
  useCountyAccountability,
  useCountyByCode,
  useCountyComprehensive,
  useCountyFinancialSummary,
  useFlaggedCounties,
  useTopPerformingCounties,
} from './useCounties';

// Audits hooks
export {
  AUDIT_FINDINGS_INITIAL_FILTERS,
  auditDashboardSummaryKey,
  auditFindingsKey,
  auditRecurringFindingsKey,
  auditTrendsKey,
  useAuditDashboardSummary,
  useAuditFindings,
  useAuditReport,
  useAuditReports,
  useAuditReportsInfinite,
  useAuditStatistics,
  useAuditTrends,
  useAvailableFiscalYears,
  useCountyAuditReports,
  useCountyAuditsEnriched,
  useLatestCountyAudit,
  useRecurringFindings,
} from './useAudits';

// Budget hooks
export {
  useBudgetAllocation,
  useBudgetComparison,
  useBudgetEnhanced,
  useBudgetOverview,
  useBudgetTrends,
  useBudgetUtilizationSummary,
  useNationalBudgetSummary,
  useSectorBudgetAllocation,
} from './useBudget';

// Debt hooks
export {
  useCountyDebtData,
  useCountyPendingBills,
  useDebtBreakdown,
  useDebtComparison,
  useDebtRiskAssessment,
  useBroaderDebt,
  useDebtSustainability,
  useDebtSustainabilityIndicators,
  useDebtTimeline,
  useNationalDebtOverview,
  usePendingBillsSummary,
  useTopLoans,
} from './useDebt';

// Statistics hooks
export {
  useAlertsAndNotifications,
  useAuditComplianceStats,
  useDashboardStats,
  useFinancialHealthIndicators,
  useNationalOverview,
  useNationalTrends,
  usePerformanceRankings,
  useRegionalAnalysis,
  useSectorPerformance,
  useTransparencyIndex,
} from './useStatistics';

// Query Provider
export { QueryProvider } from './QueryProvider';
