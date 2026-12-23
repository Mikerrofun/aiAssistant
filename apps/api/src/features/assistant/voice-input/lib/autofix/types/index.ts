export type ValidationViolation = {
  criterion: string;
  count: number;
  samples: string[];
  fixable: boolean;
  severity: "error" | "warning";
  matches?: RegExpExecArray[];
  matchesByRule?: Record<string, RegExpExecArray[]>;
};

export type ValidationReport = {
  ok: boolean;
  violations: ValidationViolation[];
};

export type AutofixResult = {
  text: string;
  passes: number;
  appliedRules: string[];
  validation: ValidationReport;
};
