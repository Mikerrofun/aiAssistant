import { describe, expect, it } from "vitest";
import { runAutofix } from "@/features/assistant/voice-input/lib/autofix";
import { validate } from "@/features/assistant/voice-input/lib/autofix/validate";

function criteria(text: string, sourceLength?: number): string[] {
  return validate(text, { sourceLength }).violations.map((violation) => violation.criterion);
}

describe("validate criteria", () => {
  it("V1 html / entities", () => {
    expect(criteria('<p>привет</p>')).toContain("V1");
    expect(criteria("привет&nbsp;мир")).toContain("V1");
  });

  it("V2/V3/V4/V5 whitespace", () => {
    expect(criteria("привет ")).toContain("V2");
    expect(criteria(" привет")).toContain("V3");
    expect(criteria("привет\n\n\nмир")).toContain("V4");
    expect(criteria("привет  мир")).toContain("V5");
  });

  it("V6/V7 invisible chars", () => {
    expect(criteria("привет\uFFFD")).toContain("V6");
    expect(criteria("при\u200Bвет")).toContain("V7");
  });

  it("V8 latin inside russian words", () => {
    expect(criteria("cлово")).toContain("V8");
    expect(criteria("API и email@example.com")).not.toContain("V8");
  });

  it("V9 hanging prepositions", () => {
    expect(criteria("пойдём в\nмагазин")).toContain("V9");
  });

  it("V10 spaces around punctuation and slash", () => {
    expect(criteria("слово , ещё")).toContain("V10");
    expect(criteria("и / или")).toContain("V10");
    expect(criteria("https://example.com/a b")).not.toContain("V10");
  });

  it("V11/V12 fillers", () => {
    expect(criteria("вот думаю")).toContain("V11");
    expect(criteria("Ну, пошли")).toContain("V12");
    expect(criteria("мы, типа, сделали")).toContain("V12");
    expect(criteria("ну и ладно")).not.toContain("V12");
  });

  it("V13/V14 repeats and stutter", () => {
    expect(criteria("да-да")).toContain("V13");
    expect(criteria("слово слово")).toContain("V13");
    expect(criteria("очень-очень")).not.toContain("V13");
    expect(criteria("по-по-по")).toContain("V14");
    expect(criteria("конец сл-")).toContain("V14");
  });

  it("V15 file artifacts", () => {
    expect(criteria("текст\nСтраница 15 из 40\nещё")).toContain("V15");
    expect(criteria("текст\n---\nещё")).toContain("V15");
    expect(criteria("прочитай страницу 15")).not.toContain("V15");
  });

  it("V16 empty text and warnings", () => {
    expect(criteria("...")).toContain("V16");
    const english = validate("Hello world");
    expect(english.ok).toBe(true);
    expect(english.violations.find((v) => v.criterion === "V17")?.severity).toBe("warning");
  });

  it("V17/V18 warnings do not make report not ok", () => {
    const report = validate("Hello world", { sourceLength: 100 });
    expect(report.ok).toBe(true);
    expect(report.violations.some((v) => v.criterion === "V17")).toBe(true);
    expect(report.violations.some((v) => v.criterion === "V18")).toBe(true);
  });

  it("V18 depends on sourceLength", () => {
    expect(criteria("привет", 12)).toContain("V18");
    expect(criteria("привет", 10)).not.toContain("V18");
  });

  it("V19 false starts", () => {
    expect(criteria("я хотел — нет, думаю")).toContain("V19");
    expect(criteria("в среду, нет, в четверг")).toContain("V19");
    expect(criteria("он был в чёр— в синей")).toContain("V19");
  });

  it("V20 elongations", () => {
    expect(criteria("да-а-а")).toContain("V20");
    expect(criteria("нууу")).toContain("V20");
    expect(criteria("СССР")).not.toContain("V20");
  });

  it("V22 ellipsis hangs", () => {
    expect(criteria("слово..., ещё")).toContain("V22");
    expect(criteria("слово —, ещё")).toContain("V22");
    expect(criteria("слово... ещё")).toContain("V22");
  });
});

describe("autofix", () => {
  it("fixes fixable violations and stops on ok", () => {
    const result = runAutofix("  вот, привет  мир!! ", 30);
    expect(result.validation.ok).toBe(true);
    expect(result.passes).toBeLessThanOrEqual(3);
    expect(result.appliedRules.length).toBeGreaterThan(0);
  });

  it("does not loop more than 3 passes", () => {
    const result = runAutofix("привет  мир", 100);
    expect(result.passes).toBeLessThanOrEqual(3);
  });

  it("stops when no fixable rules apply and reports V16", () => {
    const result = runAutofix("...", 10);
    expect(result.passes).toBe(0);
    expect(result.validation.ok).toBe(false);
    expect(result.validation.violations.some((v) => v.criterion === "V16")).toBe(true);
  });
});
