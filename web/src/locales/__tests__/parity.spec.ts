import { describe, expect, it } from "vitest";

const files = import.meta.glob<Record<string, unknown>>("../*/*.json", {
  eager: true,
  import: "default",
});

function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") return { [prefix]: value };
  if (value && typeof value === "object") {
    return Object.entries(value).reduce<Record<string, string>>(
      (all, [key, child]) => ({
        ...all,
        ...flatten(child, prefix ? `${prefix}.${key}` : key),
      }),
      {},
    );
  }
  return {};
}

function byLocale() {
  const result: Record<string, Record<string, Record<string, string>>> = {
    en: {},
    ja: {},
  };
  for (const [path, content] of Object.entries(files)) {
    const [, locale, file] = path.match(/\.\.\/(\w+)\/(.+)\.json$/) ?? [];
    if (locale && file && result[locale])
      result[locale][file] = flatten(content);
  }
  return result;
}

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("locale files", () => {
  const messages = byLocale();

  it("have the same namespaces in en and ja", () => {
    expect(Object.keys(messages["ja"]!).sort()).toEqual(
      Object.keys(messages["en"]!).sort(),
    );
  });

  for (const namespace of Object.keys(messages["en"]!)) {
    it(`${namespace}: every key exists in both locales`, () => {
      expect(Object.keys(messages["ja"]![namespace]!).sort()).toEqual(
        Object.keys(messages["en"]![namespace]!).sort(),
      );
    });

    it(`${namespace}: no empty strings and matching placeholders`, () => {
      const en = messages["en"]![namespace]!;
      const ja = messages["ja"]![namespace]!;
      for (const [key, text] of Object.entries(en)) {
        expect(text.trim(), `en ${key}`).not.toBe("");
        expect(ja[key]?.trim(), `ja ${key}`).toBeTruthy();
        expect(placeholders(ja[key]!), `placeholders in ${key}`).toEqual(
          placeholders(text),
        );
      }
    });
  }
});
