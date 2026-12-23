import { describe, expect, it } from "vitest";
import { runCleanup } from "@/features/assistant/voice-input/lib/cleaner";
import {
  dEllipsis,
  dEmptyMarkers,
  dFalseStartComma,
  dFalseStartDash,
  dFalseStartFragment,
  dGlue,
  dHangingPrepositions,
  dHomoglyphs,
  dPunctSpace,
  dRepeatedPunct,
  dRepeatedWords,
  dSlashSpace,
  dStutter,
  dTruncated,
} from "@/features/assistant/voice-input/lib/cleaner/defects";
import {
  fDehyphenate,
  fHardWraps,
  fHeadersFooters,
  fPageNumbers,
  fTocDots,
} from "@/features/assistant/voice-input/lib/cleaner/file-artifacts";
import {
  mBlankLines,
  mEolBom,
  mHtmlTags,
  mInvisible,
  mReplacementChar,
  mWhitespace,
} from "@/features/assistant/voice-input/lib/cleaner/mechanical";
import {
  sElongated,
  sFillersAlways,
  sFillersDelimited,
  sPunctFix,
} from "@/features/assistant/voice-input/lib/cleaner/speech";

describe("cleaner / mechanical", () => {
  it("normalizes BOM and line endings", () => {
    expect(mEolBom("\uFEFFпривет\r\nмир\rконец")).toBe("привет\nмир\nконец");
  });

  it("removes HTML tags and decodes entities", () => {
    expect(mHtmlTags("<p>Привет</p><div>мир&nbsp;&amp;&nbsp;друзья</div>")).toBe(
      "\nПривет\n\nмир & друзья\n",
    );
    expect(mHtmlTags("<b>жирный</b><br/>текст")).toBe("жирный\nтекст");
  });

  it("removes invisible characters and replacement char", () => {
    expect(mInvisible("сло\u200Bво\u00AD с\u00A0пробелом")).toBe("слово с пробелом");
    expect(mReplacementChar("текст\uFFFD")).toBe("текст");
  });

  it("collapses spaces and blank lines", () => {
    expect(mWhitespace("  много   пробелов\t\tтут  ")).toBe("много пробелов тут");
    expect(mBlankLines("\n\nтекст\n\n\n\nещё\n\n")).toBe("текст\n\nещё");
  });
});

describe("cleaner / file artifacts", () => {
  it("removes standalone page number lines only", () => {
    const text = "Текст\n12\nСтр. 42\nСтраница 15 из 40\nPage 3\n- 7 -\nпрочитай страницу 15";
    const cleaned = fPageNumbers(text)
      .split("\n")
      .filter((line) => line.trim().length > 0);
    expect(cleaned).toEqual(["Текст", "прочитай страницу 15"]);
  });

  it("removes repeated headers/footers", () => {
    const text = ["Компания 1", "Текст", "Компания 2", "Ещё текст", "Компания 3"].join("\n");
    expect(fHeadersFooters(text)).toBe("Текст\nЕщё текст");
  });

  it("dehyphenates line breaks and keeps particles", () => {
    expect(fDehyphenate("слово-\nпродолжение")).toBe("словопродолжение");
    expect(fDehyphenate("по-\nрусски")).toBe("по-русски");
    expect(fDehyphenate("кто-\nто")).toBe("кто-то");
  });

  it("joins hard wraps only when enabled and safe", () => {
    expect(fHardWraps("он\nпришёл")).toBe("он\nпришёл");
    expect(fHardWraps("он\nпришёл", true)).toBe("он пришёл");
    expect(fHardWraps("конец.\nначало", true)).toBe("конец.\nначало");
  });

  it("removes table-of-contents dot leaders", () => {
    expect(fTocDots("Раздел ........ 12")).toBe("Раздел 12");
  });
});

describe("cleaner / defects", () => {
  it("fixes homoglyphs in mixed words but keeps brands", () => {
    expect(dHomoglyphs("cлово")).toBe("слово");
    expect(dHomoglyphs("API")).toBe("API");
    expect(dHomoglyphs("user@example.com")).toBe("user@example.com");
  });

  it("splits glued words and protects URLs", () => {
    expect(dGlue("словоword")).toBe("слово word");
    expect(dGlue("https://example.com/a")).toBe("https://example.com/a");
  });

  it("removes truncated fragments", () => {
    expect(dTruncated("пробле- проблема")).toBe("проблема");
    expect(dTruncated("какой- то")).toBe("какой-то");
    expect(dTruncated("конец сл-").trim()).toBe("конец");
  });

  it("removes false starts", () => {
    expect(dFalseStartDash("я хотел — нет, думаю")).toBe("думаю");
    expect(dFalseStartComma("в среду, нет, в четверг")).toBe("в четверг");
    expect(dFalseStartFragment("он был в чёр— в синей")).toBe("он был в синей");
  });

  it("removes stutter and repeated words with exceptions", () => {
    expect(dStutter("п-п-привет")).toBe("привет");
    expect(dStutter("по-по-посмотрим")).toBe("посмотрим");
    expect(dStutter("э-э-э")).toBe("э-э-э");
    expect(dRepeatedWords("да-да")).toBe("да");
    expect(dRepeatedWords("вкусного-вкусного")).toBe("вкусного");
    expect(dRepeatedWords("в в")).toBe("в");
    expect(dRepeatedWords("забыл, да, забыл")).toBe("забыл");
    expect(dRepeatedWords("очень-очень")).toBe("очень-очень");
  });

  it("cleans hanging ellipses", () => {
    expect(dEllipsis("..., текст")).toBe("текст");
    expect(dEllipsis("слово... ещё")).toBe("слово, ещё");
    expect(dEllipsis("—, текст")).toBe("— текст");
    expect(dEllipsis("слово... слово")).toBe("слово");
  });

  it("handles hanging prepositions", () => {
    expect(dHangingPrepositions("пойдём в\nмагазин")).toBe("пойдём в магазин");
    expect(dHangingPrepositions("пойдём в\nМагазин")).toBe("пойдём\nМагазин");
  });

  it("fixes punctuation and slash spacing, protecting links", () => {
    expect(dPunctSpace("слово , ещё")).toBe("слово, ещё");
    expect(dPunctSpace("слово,ещё")).toBe("слово, ещё");
    expect(dSlashSpace("и / или")).toBe("и/или");
    expect(dPunctSpace("https://example.com/a , ок")).toBe("https://example.com/a, ок");
    expect(dPunctSpace("почта user@example.com , ок")).toContain("user@example.com,");
    expect(dSlashSpace("путь path/to/file.txt")).toContain("path/to/file.txt");
  });

  it("collapses repeated punctuation and removes empty markers", () => {
    expect(dRepeatedPunct("слово,, ещё!! ()")).toBe("слово, ещё! ");
    expect(dRepeatedPunct("что??")).toBe("что?");
    expect(dEmptyMarkers("текст\n---\nещё")).toBe("текст\n\nещё");
  });
});

describe("cleaner / speech", () => {
  it("removes ALWAYS fillers", () => {
    expect(sFillersAlways("вот, думаю")).toBe("думаю");
    expect(sFillersAlways("эээ сделал")).toBe("сделал");
  });

  it("removes positional and multiword fillers in boundaries", () => {
    expect(sFillersDelimited("Ну, пошли")).toBe("Пошли");
    expect(sFillersDelimited("Ну пошли")).toBe("Пошли");
    expect(sFillersDelimited("мы, типа, сделали")).toBe("мы сделали");
    expect(sFillersDelimited("план — короче — готов")).toBe("план — готов");
    expect(sFillersDelimited("сделано, ну").trim()).toBe("сделано");
    expect(sFillersDelimited("ну и ладно")).toBe("ну и ладно");
    expect(sFillersDelimited("мы, как бы, сделали")).toBe("мы сделали");
    expect(sFillersDelimited("Нужно выбрать вариант")).toBe("Нужно выбрать вариант");
    expect(sFillersDelimited("Значительная сумма")).toBe("Значительная сумма");
    expect(sFillersDelimited("Блины готовы")).toBe("Блины готовы");
    expect(sFillersDelimited("Типаж у него яркий")).toBe("Типаж у него яркий");
  });

  it("normalizes elongations and keeps abbreviations", () => {
    expect(sElongated("да-а-а")).toBe("да");
    expect(sElongated("нууу")).toBe("ну");
    expect(sElongated("даааа")).toBe("да");
    expect(sElongated("СССР")).toBe("СССР");
  });

  it("fixes punctuation after removals", () => {
    expect(sPunctFix(", текст")).toBe("текст");
    expect(sPunctFix("предложение. слово")).toBe("предложение. Слово");
    expect(sPunctFix("И, текст")).toBe("И текст");
    expect(sPunctFix("слово, , ещё")).toBe("слово, ещё");
  });
});

describe("cleaner / runCleanup", () => {
  it("runs rules in order and reports changed rules", () => {
    const result = runCleanup("  Вот, <p>привет</p>  мир   !!!  ");
    expect(result.text).toBe("привет\nмир!");
    expect(result.changedRules.some((rule) => rule.id === "m-html-tags")).toBe(true);
    expect(result.changedRules.some((rule) => rule.id === "s-fillers-always")).toBe(true);
  });

  it("keeps protected tokens untouched", () => {
    const input = "ссылка https://example.com/a?b=1 и почта user@example.com , site.ru/test";
    const result = runCleanup(input);
    expect(result.text).toContain("https://example.com/a?b=1");
    expect(result.text).toContain("user@example.com");
    expect(result.text).toContain("site.ru/test");
  });

  it("is idempotent on cleaned text", () => {
    const first = runCleanup("эээ, ну вот мы с тобой , сделали!! да-да");
    const second = runCleanup(first.text);
    expect(second.text).toBe(first.text);
  });
});
