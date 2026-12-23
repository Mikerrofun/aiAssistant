import { applyRulesById } from "../cleaner";
import { AUTOFIX_MAX_PASSES } from "./config";
import type { AutofixResult } from "./types";
import { CRITERION_RULES } from "./criterion-rules";
import { validate } from "./validate";

export { AUTOFIX_MAX_PASSES } from "./config";
export type { AutofixResult, ValidationReport, ValidationViolation } from "./types";

export function runAutofix(text: string, sourceLength: number): AutofixResult {
  let current = text;
  let passes = 0;
  const appliedRules: string[] = [];
  let report = validate(current, { sourceLength });

  while (passes < AUTOFIX_MAX_PASSES && !report.ok) {
    const ruleIds = new Set<string>();
    for (const violation of report.violations) {
      if (violation.severity !== "error" || !violation.fixable) continue;
      for (const ruleId of CRITERION_RULES[violation.criterion] ?? []) {
        ruleIds.add(ruleId);
      }
    }
    if (ruleIds.size === 0) break;

    const result = applyRulesById(current, ruleIds);
    passes++;

    for (const ruleId of result.appliedRules) {
      if (!appliedRules.includes(ruleId)) appliedRules.push(ruleId);
    }

    if (result.text === current) {
      report = validate(current, { sourceLength });
      break;
    }

    current = result.text;
    report = validate(current, { sourceLength });
  }

  return { text: current, passes, appliedRules, validation: report };
}
