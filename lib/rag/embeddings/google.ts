import { EMBEDDING_DIMENSIONS } from "../constants";
import { type Embedder, l2Normalize } from "./types";

/**
 * Embeddings de Google (Gemini API, `gemini-embedding-001`) reducidos a 384
 * dimensiones con `outputDimensionality` (truncado Matryoshka que admite la
 * API, rango 128-3072), para compartir esquema e índice (vector(384)) con el
 * modelo local. Usa la misma GOOGLE_GENERATIVE_AI_API_KEY del chat, de modo
 * que funciona en el plan gratuito de Google AI Studio sin servir un modelo
 * local (que no cabe en 512 MB de RAM).
 *
 * - Los vectores truncados no vienen normalizados: se normalizan en L2.
 * - taskType: RETRIEVAL_DOCUMENT al indexar y RETRIEVAL_QUERY al buscar.
 * - Se llama directamente a la API REST (`batchEmbedContents`, máx. 100
 *   textos por petición) con reintentos ante 429/5xx (límites del plan
 *   gratuito).
 * - Privacidad: en el plan gratuito Google puede usar los datos para mejorar
 *   sus productos. Solo protocolos de demostración, nunca datos de pacientes.
 */
export const GOOGLE_EMBEDDING_MODEL = "gemini-embedding-001";
const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 5;

type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export type GoogleEmbedderOptions = {
  apiKey: string;
  /** Inyectable para pruebas. */
  fetchImpl?: typeof fetch;
  model?: string;
  /** Espera entre reintentos (ms); inyectable para pruebas. */
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryDelayMs(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter * 1000, 30_000);
  }
  return Math.min(1000 * 2 ** attempt, 15_000);
}

export function createGoogleEmbedder({
  apiKey,
  fetchImpl = fetch,
  model = GOOGLE_EMBEDDING_MODEL,
  sleep = defaultSleep,
}: GoogleEmbedderOptions): Embedder {
  async function requestBatch(
    texts: string[],
    taskType: TaskType
  ): Promise<number[][]> {
    const body = JSON.stringify({
      requests: texts.map((text) => ({
        content: { parts: [{ text }] },
        model: `models/${model}`,
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType,
      })),
    });

    for (let attempt = 0; ; attempt += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: reintentos secuenciales
      const response = await fetchImpl(
        `${BASE_URL}/models/${model}:batchEmbedContents`,
        {
          body,
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": apiKey,
          },
          method: "POST",
        }
      );

      if (response.ok) {
        const json = (await response.json()) as {
          embeddings?: { values?: number[] }[];
        };
        const vectors = json.embeddings?.map((e) => e.values ?? []) ?? [];
        if (
          vectors.length !== texts.length ||
          vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)
        ) {
          throw new Error(
            `Respuesta de embeddings de Google inesperada (se esperaban ${texts.length} vectores de ${EMBEDDING_DIMENSIONS} dimensiones).`
          );
        }
        return vectors.map(l2Normalize);
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < MAX_ATTEMPTS - 1) {
        await sleep(retryDelayMs(response, attempt));
        continue;
      }
      const detail = (await response.text()).slice(0, 300);
      throw new Error(
        `Embeddings de Google: HTTP ${response.status}${
          response.status === 429
            ? " (límite del plan gratuito alcanzado; reintenta en un minuto)"
            : ""
        }. ${detail}`
      );
    }
  }

  async function embed(texts: string[], taskType: TaskType) {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      // biome-ignore lint/performance/noAwaitInLoops: lotes secuenciales (límites RPM)
      const batch = await requestBatch(
        texts.slice(i, i + BATCH_SIZE),
        taskType
      );
      vectors.push(...batch);
    }
    return vectors;
  }

  return {
    dimensions: EMBEDDING_DIMENSIONS,
    embedPassages: (texts) => embed(texts, "RETRIEVAL_DOCUMENT"),
    embedQuery: async (text) => (await embed([text], "RETRIEVAL_QUERY"))[0],
    id: `google/${model}@${EMBEDDING_DIMENSIONS}`,
    maxInputTokens: 2000,
    // Valor inicial prudente: no calibrado con protocolos reales.
    minRelevantSimilarity: 0.55,
  };
}
