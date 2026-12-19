import OpenAI from 'openai';
import type { ModelDefinition } from '../src/shared/catalog.ts';
import { getActiveAimlApiKey, getModelById, getPublicGlobalSettings } from './store.ts';

export interface IncomingChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamCallbacks {
  onMeta: (meta: {
    requestedModelId: string;
    executedModelId: string;
    fallbackUsed: boolean;
  }) => void;
  onToken: (chunk: string) => void;
  onComplete: (usage: {
    promptTokens: number;
    completionTokens: number;
    executedModelId: string;
    fallbackUsed: boolean;
    estimatedCostUsd: number;
  }) => void | Promise<void>;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

async function streamFromAimlApi(
  apiKey: string,
  modelId: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  onToken: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<{ completionText: string }> {
  const baseURL = process.env['AIMLAPI_BASE_URL']?.trim() || 'https://api.aimlapi.com/v1';
  const client = new OpenAI({
    apiKey,
    baseURL,
    timeout: 45_000,
  });

  const stream = await client.chat.completions.create(
    {
      model: modelId,
      messages,
      stream: true,
      temperature: 0.75,
    },
    { signal },
  );

  let completionText = '';
  for await (const part of stream) {
    const delta = part.choices?.[0]?.delta?.content;
    if (delta) {
      completionText += delta;
      onToken(delta);
    }
  }

  return { completionText };
}

export async function streamChatCompletion(params: {
  requestedModel: ModelDefinition;
  messages: IncomingChatMessage[];
  callbacks: StreamCallbacks;
  signal?: AbortSignal;
}): Promise<void> {
  const settings = await getPublicGlobalSettings();
  const slicedHistory = params.messages.slice(-settings.contextWindowSize);
  const fullMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: settings.systemPrompt },
    ...slicedHistory,
  ];

  const promptTokens = fullMessages.reduce((acc, m) => acc + estimateTokens(m.content), 0);
  const apiKey = await getActiveAimlApiKey();
  if (!apiKey) {
    throw new Error(
      'Chave AIMLAPI_KEY não configurada. Configure no painel administrativo ou nas variáveis de ambiente.',
    );
  }

  let executedModel = params.requestedModel;
  let fallbackUsed = false;

  try {
    let emittedMeta = false;
    const { completionText } = await streamFromAimlApi(
      apiKey,
      executedModel.id,
      fullMessages,
      (chunk) => {
        if (!emittedMeta) {
          emittedMeta = true;
          params.callbacks.onMeta({
            requestedModelId: params.requestedModel.id,
            executedModelId: executedModel.id,
            fallbackUsed: false,
          });
        }
        params.callbacks.onToken(chunk);
      },
      params.signal,
    );

    if (!emittedMeta) {
      params.callbacks.onMeta({
        requestedModelId: params.requestedModel.id,
        executedModelId: executedModel.id,
        fallbackUsed: false,
      });
    }

    const completionTokens = estimateTokens(completionText);
    const estimatedCostUsd =
      (promptTokens / 1000) * executedModel.costPer1kInputUsd +
      (completionTokens / 1000) * executedModel.costPer1kOutputUsd;

    await params.callbacks.onComplete({
      promptTokens,
      completionTokens,
      executedModelId: executedModel.id,
      fallbackUsed: false,
      estimatedCostUsd,
    });
    return;
  } catch (primaryErr) {
    // Se houver modelo de fallback configurado e habilitado, redireciona automaticamente
    const fallbackModel = params.requestedModel.fallbackModelId
      ? await getModelById(params.requestedModel.fallbackModelId)
      : undefined;

    if (fallbackModel && fallbackModel.enabled && !params.signal?.aborted) {
      console.warn(
        `[LivreAI] Modelo ${params.requestedModel.id} falhou; acionando fallback automático para ${fallbackModel.id}.`,
        primaryErr instanceof Error ? primaryErr.message : primaryErr,
      );
      executedModel = fallbackModel;
      fallbackUsed = true;

      let emittedMeta = false;
      const { completionText } = await streamFromAimlApi(
        apiKey,
        executedModel.id,
        fullMessages,
        (chunk) => {
          if (!emittedMeta) {
            emittedMeta = true;
            params.callbacks.onMeta({
              requestedModelId: params.requestedModel.id,
              executedModelId: executedModel.id,
              fallbackUsed: true,
            });
          }
          params.callbacks.onToken(chunk);
        },
        params.signal,
      );

      if (!emittedMeta) {
        params.callbacks.onMeta({
          requestedModelId: params.requestedModel.id,
          executedModelId: executedModel.id,
          fallbackUsed: true,
        });
      }

      const completionTokens = estimateTokens(completionText);
      const estimatedCostUsd =
        (promptTokens / 1000) * executedModel.costPer1kInputUsd +
        (completionTokens / 1000) * executedModel.costPer1kOutputUsd;

      await params.callbacks.onComplete({
        promptTokens,
        completionTokens,
        executedModelId: executedModel.id,
        fallbackUsed,
        estimatedCostUsd,
      });
      return;
    }

    throw primaryErr;
  }
}
