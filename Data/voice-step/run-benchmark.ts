import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { claudeHubLlm } from "../../apps/api/src/integrations/llm/openai-compatible-llm";
import { runAutofix } from "../../apps/api/src/features/assistant/voice-input/lib/autofix";
import { hasViolation, validate } from "../../apps/api/src/features/assistant/voice-input/lib/autofix/validate";
import { runCleanup } from "../../apps/api/src/features/assistant/voice-input/lib/cleaner";
import { runDiffApply } from "../../apps/api/src/features/assistant/voice-input/validation-run/diff-apply";
import { runLlmRun } from "../../apps/api/src/features/assistant/voice-input/validation-run/llm-run";

type BenchmarkExpect = {
  validateOk?: boolean;
  initialCriteria?: string[];
  cleanerChanged?: boolean;
  autofixOk?: boolean;
};

type BenchmarkCase = {
  id: string;
  kind: "bad" | "good" | "borderline";
  title: string;
  focus?: string[];
  text: string;
  expect?: BenchmarkExpect;
};

type BenchmarkFile = {
  version: number;
  name: string;
  description?: string;
  cases: BenchmarkCase[];
};

type CaseResult = {
  id: string;
  kind: BenchmarkCase["kind"];
  passed: boolean;
  issues: string[];
  initialCriteria: string[];
  initialOk: boolean;
  cleanerChangedRules: string[];
  cleanerText: string;
  autofixPasses: number;
  autofixAppliedRules: string[];
  autofixOk: boolean;
  autofixCriteria: string[];
  autofixText: string;
  llmStatus?: string;
  llmErrorCode?: string | null;
  llmEdits?: number;
  llmApplied?: number;
  textAfter: string;
};

const here = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]) {
  let file = path.join(here, "benchmark-run.json");
  let noLlm = false;
  let printJson = false;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--no-llm") {
      noLlm = true;
    } else if (arg === "--json") {
      printJson = true;
    } else if (arg === "--file") {
      const value = argv[++index];
      if (!value) throw new Error("--file требует путь к JSON");
      file = path.resolve(value);
    }
  }

  return { file, noLlm, printJson };
}

async function loadValidationPrompt(): Promise<string | null> {
  try {
    const markdown = await readFile(path.resolve(here, "../../docs/Prompt/VoiceValidation.md"), "utf8");
    const match = markdown.match(/```text\r?\n([\s\S]*?)```/);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function short(value: string, maxLength = 80): string {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength - 1)}…` : singleLine;
}

function checkExpectations(input: {
  item: BenchmarkCase;
  initialOk: boolean;
  initialCriteria: string[];
  cleanerChanged: boolean;
  autofixOk: boolean;
}): string[] {
  const issues: string[] = [];
  const { expect } = input.item;
  if (!expect) return issues;

  if (expect.validateOk !== undefined && input.initialOk !== expect.validateOk) {
    issues.push(`validate.ok: ожидалось ${expect.validateOk}, получено ${input.initialOk}`);
  }
  if (expect.cleanerChanged !== undefined && input.cleanerChanged !== expect.cleanerChanged) {
    issues.push(
      `cleaner changed: ожидалось ${expect.cleanerChanged}, получено ${input.cleanerChanged}`,
    );
  }
  if (expect.autofixOk !== undefined && input.autofixOk !== expect.autofixOk) {
    issues.push(`autofix.ok: ожидалось ${expect.autofixOk}, получено ${input.autofixOk}`);
  }
  for (const criterion of expect.initialCriteria ?? []) {
    if (!input.initialCriteria.includes(criterion)) {
      issues.push(`ожидался критерий ${criterion} в validate(text)`);
    }
  }
  return issues;
}

async function runCase(
  item: BenchmarkCase,
  options: { noLlm: boolean; prompt: string | null },
): Promise<CaseResult> {
  const initial = validate(item.text, { sourceLength: item.text.length });
  const initialCriteria = initial.violations.map((violation) => violation.criterion);
  const cleanup = runCleanup(item.text);
  const autofix = runAutofix(cleanup.text, item.text.length);
  const autofixCriteria = autofix.validation.violations.map((violation) => violation.criterion);
  const issues = checkExpectations({
    item,
    initialOk: initial.ok,
    initialCriteria,
    cleanerChanged: cleanup.changedRules.length > 0,
    autofixOk: autofix.validation.ok,
  });

  let llmStatus: string | undefined;
  let llmErrorCode: string | null | undefined;
  let llmEdits: number | undefined;
  let llmApplied: number | undefined;
  let textAfter = autofix.text;

  if (!options.noLlm && options.prompt && !hasViolation(autofix.validation, "V16")) {
    const llmRun = await runLlmRun({
      text: autofix.text,
      promptText: options.prompt,
      callModel: claudeHubLlm,
    });
    const diffApply = runDiffApply(autofix.text, llmRun);
    llmStatus = llmRun.status;
    llmErrorCode = llmRun.errorCode;
    llmEdits = llmRun.edits?.length ?? 0;
    llmApplied = diffApply.applied;
    textAfter = diffApply.textAfter;
  }

  return {
    id: item.id,
    kind: item.kind,
    passed: issues.length === 0,
    issues,
    initialCriteria,
    initialOk: initial.ok,
    cleanerChangedRules: cleanup.changedRules.map((rule) => rule.id),
    cleanerText: cleanup.text,
    autofixPasses: autofix.passes,
    autofixAppliedRules: autofix.appliedRules,
    autofixOk: autofix.validation.ok,
    autofixCriteria,
    autofixText: autofix.text,
    ...(llmStatus !== undefined
      ? { llmStatus, llmErrorCode, llmEdits, llmApplied }
      : {}),
    textAfter,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const benchmark = JSON.parse(await readFile(args.file, "utf8")) as BenchmarkFile;
  if (!Array.isArray(benchmark.cases) || benchmark.cases.length === 0) {
    throw new Error("В benchmark JSON нет массива cases");
  }

  const prompt = args.noLlm ? null : await loadValidationPrompt();
  if (!args.noLlm && !prompt) {
    console.warn("[benchmark] prompt не найден в docs/Prompt/VoiceValidation.md — LLM-этап пропущен");
  }

  console.log(
    `[benchmark] ${benchmark.name}: ${benchmark.cases.length} кейсов` +
      (args.noLlm || !prompt ? " (LLM-этап отключён)" : ""),
  );

  const results: CaseResult[] = [];
  for (const item of benchmark.cases) {
    const result = await runCase(item, { noLlm: args.noLlm, prompt });
    results.push(result);
    const llmPart =
      result.llmStatus === undefined
        ? "llm: —"
        : `llm: ${result.llmStatus}${result.llmErrorCode ? ` (${result.llmErrorCode})` : ""} edits=${result.llmEdits} applied=${result.llmApplied}`;
    console.log(
      `${result.passed ? "PASS" : "FAIL"} ${result.id} [${result.kind}] — ${item.title}\n` +
        `  validate: ok=${result.initialOk} [${result.initialCriteria.join(", ") || "—"}]\n` +
        `  cleaner:  [${result.cleanerChangedRules.join(", ") || "—"}] → "${short(result.cleanerText)}"\n` +
        `  autofix:  passes=${result.autofixPasses} ok=${result.autofixOk} [${result.autofixAppliedRules.join(", ") || "—"}] осталось=[${result.autofixCriteria.join(", ") || "—"}]\n` +
        `  ${llmPart}\n` +
        `  итог:     "${short(result.textAfter)}"` +
        (result.issues.length ? `\n  ! ${result.issues.join("; ")}` : ""),
    );
  }

  const failed = results.filter((result) => !result.passed);
  console.log(
    `\n[benchmark] итог: ${results.length - failed.length}/${results.length} PASS, ${failed.length} FAIL`,
  );
  if (args.printJson) {
    console.log(JSON.stringify({ name: benchmark.name, results }, null, 2));
  }
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("[benchmark] ошибка:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
