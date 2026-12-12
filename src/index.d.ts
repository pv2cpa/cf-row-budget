export interface Counters {
  rowsRead: number;
  rowsWritten: number;
  statements: number;
}

export interface Report extends Counters {
  workload: string;
  byLabel: Array<Counters & { label: string }>;
}

export interface D1Measurement {
  success: boolean;
  meta: { rows_read: number; rows_written: number };
}

export interface Meter {
  /** Record after normal consumption. The meter never advances the cursor. */
  durable(label: string, cursor: Pick<Counters, "rowsRead" | "rowsWritten">): void;
  d1(label: string, result: D1Measurement | readonly D1Measurement[]): void;
  /** Returns a detached snapshot. Throws if no statements have been recorded. */
  report(): Report;
}

export interface Budget {
  maxRowsRead?: number;
  maxRowsWritten?: number;
  maxStatements?: number;
}

export interface GrowthBudget {
  maxExtraRowsRead?: number;
  maxExtraRowsWritten?: number;
  maxExtraStatements?: number;
}

export class BudgetExceededError extends Error {}
export function createMeter(workload: string): Meter;
export function assertBudget(report: Report, limits: Budget): void;
export function assertGrowth(small: Report, large: Report, limits: GrowthBudget): void;
