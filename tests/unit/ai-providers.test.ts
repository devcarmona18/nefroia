import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const KEYS = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "AI_DEFAULT_MODEL",
  "AI_TITLE_MODEL",
  "PLAYWRIGHT",
  "PLAYWRIGHT_TEST_BASE_URL",
  "CI_PLAYWRIGHT",
];
const saved: Record<string, string | undefined> = {};

async function load() {
  vi.resetModules();
  return await import("@/lib/ai/providers");
}

describe("selección de proveedor y modelo por defecto", () => {
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = saved[k];
      }
    }
  });

  it("solo con la clave de Google: usa Gemini Flash-Lite y solo lista Google", async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "g";
    const p = await load();
    expect(p.getEnabledModels().every((m) => m.provider === "google")).toBe(
      true
    );
    expect(p.getDefaultModelId()).toBe("google/gemini-flash-lite-latest");
    expect(p.resolveModelId(undefined)).toBe("google/gemini-flash-lite-latest");
    // Un modelo de Anthropic guardado en una cookie antigua cae a Gemini.
    expect(p.resolveModelId("anthropic/claude-sonnet-4-5")).toBe(
      "google/gemini-flash-lite-latest"
    );
  });

  it("AI_DEFAULT_MODEL apunta a Gemini Flash", async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "g";
    process.env.AI_DEFAULT_MODEL = "google/gemini-flash-latest";
    const p = await load();
    expect(p.resolveModelId(undefined)).toBe("google/gemini-flash-latest");
  });

  it("AI_DEFAULT_MODEL de un proveedor sin clave se ignora", async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "g";
    process.env.AI_DEFAULT_MODEL = "anthropic/claude-opus-4-5";
    const p = await load();
    expect(p.resolveModelId(undefined)).toBe("google/gemini-flash-lite-latest");
  });

  it("con ambas claves se mantiene Anthropic por defecto", async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = "g";
    process.env.ANTHROPIC_API_KEY = "a";
    const p = await load();
    expect(p.resolveModelId(undefined)).toBe("anthropic/claude-sonnet-4-5");
    expect(p.isModelAllowed("google/gemini-flash-latest")).toBe(true);
  });

  it("sin ninguna clave el selector no queda vacío", async () => {
    const p = await load();
    expect(p.getEnabledModels().length).toBeGreaterThan(0);
  });

  it("el catálogo de Gemini incluye Flash-Lite y Flash con herramientas", async () => {
    const { findModel } = await import("@/lib/ai/models");
    expect(
      findModel("google/gemini-flash-lite-latest")?.capabilities.tools
    ).toBe(true);
    expect(findModel("google/gemini-flash-latest")?.capabilities.tools).toBe(
      true
    );
  });
});
