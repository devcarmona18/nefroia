import "server-only";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { customProvider } from "ai";
import { isTestEnvironment } from "../constants";
import {
  type ChatModel,
  chatModels,
  DEFAULT_CHAT_MODEL,
  findModel,
  type ModelProvider,
  PROVIDER_DEFAULTS,
  parseModelId,
  TITLE_MODEL_ID,
} from "./models";

/**
 * Proveedores de IA directos (sin gateway). Cada proveedor se habilita solo si
 * su API key está configurada. Si no hay ninguna, se lista Anthropic para que
 * el selector no quede vacío (el chat avisará de que falta la clave).
 */
const PROVIDER_ORDER: ModelProvider[] = ["anthropic", "google", "openai"];

function hasApiKey(provider: ModelProvider): boolean {
  switch (provider) {
    case "anthropic":
      return Boolean(process.env.ANTHROPIC_API_KEY);
    case "openai":
      return Boolean(process.env.OPENAI_API_KEY);
    case "google":
      return Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);
    default:
      return false;
  }
}

export function isProviderEnabled(provider: ModelProvider): boolean {
  if (isTestEnvironment) {
    return true;
  }
  if (hasApiKey(provider)) {
    return true;
  }
  return provider === "anthropic" && !PROVIDER_ORDER.some(hasApiKey);
}

export function getEnabledModels(): ChatModel[] {
  return chatModels.filter((m) => isProviderEnabled(m.provider));
}

export function isModelAllowed(modelId: string): boolean {
  return getEnabledModels().some((m) => m.id === modelId);
}

/** Modelo por defecto efectivo: AI_DEFAULT_MODEL si está habilitado; si no, el del primer proveedor con clave. */
export function getDefaultModelId(): string {
  if (isModelAllowed(DEFAULT_CHAT_MODEL)) {
    return DEFAULT_CHAT_MODEL;
  }
  for (const provider of PROVIDER_ORDER) {
    if (isProviderEnabled(provider)) {
      return PROVIDER_DEFAULTS[provider].chat;
    }
  }
  return DEFAULT_CHAT_MODEL;
}

/** Devuelve el id solicitado si está habilitado; si no, un modelo válido. */
export function resolveModelId(requested: string | undefined): string {
  if (requested && isModelAllowed(requested)) {
    return requested;
  }
  return getDefaultModelId();
}

export const myProvider = isTestEnvironment
  ? (() => {
      const {
        chatModel,
        titleModel: mockTitleModel,
      } = require("./models.mock");
      return customProvider({
        languageModels: {
          "chat-model": chatModel,
          "title-model": mockTitleModel,
        },
      });
    })()
  : null;

export function getLanguageModel(modelId: string) {
  if (isTestEnvironment && myProvider) {
    return myProvider.languageModel("chat-model");
  }

  const { provider, model } = parseModelId(modelId);

  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(model);
    case "openai":
      return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(model);
    case "google":
      return createGoogleGenerativeAI({
        apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
      })(model);
    default:
      throw new Error(`Proveedor de IA no soportado: ${provider}`);
  }
}

export function getTitleModel() {
  if (isTestEnvironment && myProvider) {
    return myProvider.languageModel("title-model");
  }
  let id = getDefaultModelId();
  if (isModelAllowed(TITLE_MODEL_ID)) {
    id = TITLE_MODEL_ID;
  } else {
    const provider = findModel(id)?.provider;
    if (provider) {
      id = PROVIDER_DEFAULTS[provider].title;
    }
  }
  return getLanguageModel(id);
}
