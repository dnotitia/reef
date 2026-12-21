import { describe, expect, it } from "vitest";
import { authoringLanguagePromptName } from "./authoringLanguage";

describe("authoringLanguagePromptName", () => {
  it("maps a known code to its English prompt name", () => {
    expect(authoringLanguagePromptName("ko")).toBe("Korean");
    expect(authoringLanguagePromptName("en")).toBe("English");
    expect(authoringLanguagePromptName("ja")).toBe("Japanese");
  });

  it("returns null for unset or unknown codes (degrade to no language forced)", () => {
    expect(authoringLanguagePromptName(null)).toBeNull();
    expect(authoringLanguagePromptName(undefined)).toBeNull();
    expect(authoringLanguagePromptName("")).toBeNull();
    expect(authoringLanguagePromptName("klingon")).toBeNull();
  });
});
