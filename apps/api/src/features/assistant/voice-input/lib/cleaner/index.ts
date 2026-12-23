import {
  applyTextEdits,
  collectMatchEdits,
  filterProtectedMatches,
  rebaseMatches,
  type TextEdit,
} from "./helpers";
import { CLEANUP_RULES, CLEANUP_RULES_BY_ID, type CleanupRule } from "./rules";
import type { ApplyRulesResult, CleanupResult } from "./types";

export type { ChangedRule, CleanupResult } from "./types";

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

export type RuleMatchCache = ReadonlyMap<string, RegExpExecArray[] | undefined>;

function isRuleMatchCache(
  rules: ReadonlySet<string> | RuleMatchCache,
): rules is RuleMatchCache {
  return typeof (rules as RuleMatchCache).get === "function";
}

export function applyRulesById(
  text: string,
  rules: ReadonlySet<string> | RuleMatchCache,
): ApplyRulesResult {
  let current = text;
  const applied: string[] = [];
  const cache = new Map<string, RegExpExecArray[] | undefined>();
  if (isRuleMatchCache(rules)) {
    for (const [id, matches] of rules) cache.set(id, matches);
  } else {
    for (const id of rules) cache.set(id, undefined);
  }

  const seen = new Set<string>();
  for (const rule of CLEANUP_RULES) {
    if (seen.has(rule.id)) continue;
    seen.add(rule.id);
    if (!cache.has(rule.id)) continue;

    const cachedMatches = cache.get(rule.id);
    let next: string;
    let edits: TextEdit[] | null = null;

    if (cachedMatches && cachedMatches.length > 0 && rule.cachedReplacement) {
      const usable = rule.cachedProtected
        ? filterProtectedMatches(current, cachedMatches)
        : cachedMatches;
      edits = collectMatchEdits(current, usable, rule.cachedReplacement);
      if (edits.length === 0) {
        next = rule.apply(current);
        edits = null;
      } else {
        next = applyTextEdits(current, edits);
      }
    } else {
      next = rule.apply(current);
    }

    if (next === current) continue;
    applied.push(rule.id);

    if (edits) {
      for (const [id, other] of cache) {
        if (id === rule.id || !other) continue;
        cache.set(id, rebaseMatches(other, edits) ?? undefined);
      }
    } else {
      for (const [id] of cache) {
        if (id !== rule.id) cache.set(id, undefined);
      }
    }
    current = next;
  }

  return { text: current, appliedRules: applied };
}

export function getRuleById(id: string): CleanupRule | undefined {
  return CLEANUP_RULES_BY_ID.get(id);
}

export { CLEANUP_RULES };
export type { CleanupRule };
