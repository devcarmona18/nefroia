import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText, Output, stepCountIs } from "ai";
import { describe, expect, it } from "vitest";
import { calcularKtV, calcularURR } from "@/lib/ai/tools/clinical-calculators";
import { sessionExtractionSchema } from "@/lib/clinical/session-record";

/**
 * Compatibilidad con Gemini (AI SDK @ai-sdk/google) sin red: se intercepta el
 * HTTP, se comprueba que las herramientas y el esquema estructurado se
 * serializan sin construcciones que la API rechace, y que una llamada a
 * herramienta (functionCall) se ejecuta y vuelve al modelo.
 */
const json = (value: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(value), {
      headers: { "content-type": "application/json" },
      status: 200,
    })
  );

describe("Gemini: herramientas y salida estructurada (HTTP simulado)", () => {
  it("ejecuta una calculadora vía functionCall", async () => {
    const bodies: any[] = [];
    let call = 0;
    const google = createGoogleGenerativeAI({
      apiKey: "test",
      fetch: ((_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(init?.body as string));
        call += 1;
        if (call === 1) {
          return json({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        args: { urePostHd: 30, urePreHd: 100 },
                        name: "calcularURR",
                      },
                    },
                  ],
                  role: "model",
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: { candidatesTokenCount: 1, promptTokenCount: 1 },
          });
        }
        return json({
          candidates: [
            {
              content: { parts: [{ text: "URR 70 %" }], role: "model" },
              finishReason: "STOP",
            },
          ],
          usageMetadata: { candidatesTokenCount: 1, promptTokenCount: 1 },
        });
      }) as unknown as typeof fetch,
    });

    const result = await generateText({
      model: google("gemini-flash-lite-latest"),
      prompt: "URR con urea 100 y 30",
      stopWhen: stepCountIs(3),
      tools: { calcularKtV, calcularURR },
    });

    expect(result.text).toBe("URR 70 %");
    const declared = bodies[0].tools[0].functionDeclarations.map(
      (d: { name: string }) => d.name
    );
    expect(declared).toEqual(["calcularKtV", "calcularURR"]);
    // La segunda petición lleva el resultado de la herramienta.
    expect(JSON.stringify(bodies[1].contents)).toContain("functionResponse");
  });

  it("serializa el esquema de la hoja de sesión como responseSchema válido", async () => {
    let body: any;
    const google = createGoogleGenerativeAI({
      apiKey: "test",
      fetch: ((_url: string, init?: RequestInit) => {
        body = JSON.parse(init?.body as string);
        return json({
          candidates: [
            {
              content: { parts: [{ text: "{}" }], role: "model" },
              finishReason: "STOP",
            },
          ],
          usageMetadata: { candidatesTokenCount: 1, promptTokenCount: 1 },
        });
      }) as unknown as typeof fetch,
    });
    await generateText({
      model: google("gemini-flash-lite-latest"),
      output: Output.object({ schema: sessionExtractionSchema }),
      prompt: "notas",
    }).catch(() => undefined); // el "{}" no cumple el esquema: solo importa la petición
    // El SDK usa `responseJsonSchema` (JSON Schema completo, admite anyOf/null).
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    const schema = body.generationConfig.responseJsonSchema;
    expect(schema.type).toBe("object");
    expect(schema.required).toContain("patientAlias");
    expect(JSON.stringify(schema)).not.toContain("$ref");
  });
});
