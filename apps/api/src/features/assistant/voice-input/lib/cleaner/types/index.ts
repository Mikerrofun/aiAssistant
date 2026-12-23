export type ChangedRule = { id: string; charsDelta: number };

export type CleanupResult = {
  text: string;
  changedRules: ChangedRule[];
};

export type ApplyRulesResult = {
  text: string;
  appliedRules: string[];
};
