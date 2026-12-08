import { describe, expect, it, vi } from "vitest";
import { resolveEmbeddingProvider } from "@/lib/rag/embeddings";
import {
  createGoogleEmbedder,
  GOOGLE_EMBEDDING_MODEL,
} from "@/lib/rag/embeddings/google";

const vec = (seed: number, dims = 384) =>
  Array.from({ length: dims }, (_, i) => ((i + seed) % 7) - 3);

function okResponse(count: number, dims = 384) {
  return new Response(
    JSON.stringify({
      embeddings: Array.from({ length: count }, (_, i) => ({
        values: vec(i, dims),
      })),
    }),
    { headers: { "content-type": "application/json" }, status: 200 }
  );
}

describe("embeddings de Google (HTTP simulado)", () => {
  it("indexa con RETRIEVAL_DOCUMENT, 384 dimensiones y vectores normalizados", async () => {
    const fetchImpl = vi.fn(async () => okResponse(2));
    const embedder = createGoogleEmbedder({
      apiKey: "k-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await embedder.embedPassages(["uno", "dos"]);

    expect(out).toHaveLength(2);
    expect(out[0]).toHaveLength(384);
    expect(Math.hypot(...out[0])).toBeCloseTo(1, 6);
    expect(embedder.id).toBe(`google/${GOOGLE_EMBEDDING_MODEL}@384`);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${GOOGLE_EMBEDDING_MODEL}:batchEmbedContents`
    );
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "k-test"
    );
    const body = JSON.parse(init.body as string);
    expect(body.requests).toHaveLength(2);
    expect(body.requests[0]).toMatchObject({
      content: { parts: [{ text: "uno" }] },
      model: `models/${GOOGLE_EMBEDDING_MODEL}`,
      outputDimensionality: 384,
      taskType: "RETRIEVAL_DOCUMENT",
    });
  });

  it("busca con RETRIEVAL_QUERY", async () => {
    const fetchImpl = vi.fn(async () => okResponse(1));
    const embedder = createGoogleEmbedder({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const q = await embedder.embedQuery("¿qué hago ante hipotensión?");
    expect(q).toHaveLength(384);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(init.body as string).requests[0].taskType).toBe(
      "RETRIEVAL_QUERY"
    );
  });

  it("divide en lotes de 50 textos", async () => {
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) =>
      okResponse(JSON.parse(init.body as string).requests.length)
    );
    const embedder = createGoogleEmbedder({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = await embedder.embedPassages(
      Array.from({ length: 120 }, (_, i) => `t${i}`)
    );
    expect(out).toHaveLength(120);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("reintenta ante 429 y respeta Retry-After", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("quota", { headers: { "retry-after": "2" }, status: 429 })
      )
      .mockResolvedValueOnce(okResponse(1));
    const embedder = createGoogleEmbedder({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
    });
    await embedder.embedQuery("x");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("falla con un mensaje claro si el 429 persiste", async () => {
    const fetchImpl = vi.fn(async () => new Response("quota", { status: 429 }));
    const embedder = createGoogleEmbedder({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: async () => undefined,
    });
    await expect(embedder.embedQuery("x")).rejects.toThrow(/429.*gratuito/);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it("no reintenta errores 4xx (clave inválida)", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("bad key", { status: 400 })
    );
    const embedder = createGoogleEmbedder({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(embedder.embedQuery("x")).rejects.toThrow(/HTTP 400/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rechaza respuestas con dimensiones distintas de 384", async () => {
    const fetchImpl = vi.fn(async () => okResponse(1, 768));
    const embedder = createGoogleEmbedder({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(embedder.embedQuery("x")).rejects.toThrow(/inesperada/);
  });

  it("EMBEDDING_PROVIDER=google se reconoce", () => {
    expect(resolveEmbeddingProvider({ EMBEDDING_PROVIDER: "Google" })).toBe(
      "google"
    );
  });
});
