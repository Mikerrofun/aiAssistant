import { CLEANUP_RULES, CLEANUP_RULES_BY_ID, type CleanupRule } from "./rules";

export type ChangedRule = { id: string; charsDelta: number };

export type CleanupResult = {
  text: string;
  changedRules: ChangedRule[];
};

export function runCleanup(text: string): CleanupResult {
  let current = text;
  const changed = new Map<string, number>();

  for (const rule of CLEANUP_RULES) {
    const next = rule.apply(current);
    if (next !== current) {
      changed.set(rule.id, (changed.get(rule.id) ?? 0) + (next.length - current.length));
      current = next;
    }
  }

  return {
    text: current,
    changedRules: [...changed.entries()].map(([id, charsDelta]) => ({ id, charsDelta })),
  };
}

export function applyRulesById(
  text: string,
  ruleIds: ReadonlySet<string>,
): { text: string; appliedRules: string[] } {
  let current = text;
  const applied: string[] = [];

  for (const rule of CLEANUP_RULES) {
    if (!ruleIds.has(rule.id)) continue;
    const next = rule.apply(current);
    if (next !== current) {
      if (!applied.includes(rule.id)) applied.push(rule.id);
      current = next;
    }
  }

  return { text: current, appliedRules: applied };
}

export function getRuleById(id: string): CleanupRule | undefined {
  return CLEANUP_RULES_BY_ID.get(id);
}

export { CLEANUP_RULES };
export type { CleanupRule };
