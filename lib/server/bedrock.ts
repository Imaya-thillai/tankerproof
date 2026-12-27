import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ImageFormat,
} from '@aws-sdk/client-bedrock-runtime'

import { MAX_LEVEL_CM, MIN_LEVEL_CM, round1 } from '../calc'
import { getBedrockConfig } from './env'

export interface AiReadingResult {
  ok: boolean
  aiCm: number | null
  reason?: string
}

let cachedClient: { region: string; client: BedrockRuntimeClient } | null = null

function getBedrockClient(region: string): BedrockRuntimeClient {
  if (!cachedClient || cachedClient.region !== region) {
    cachedClient = { region, client: new BedrockRuntimeClient({ region }) }
  }
  return cachedClient.client
}

function toImageFormat(contentType: string): ImageFormat {
  if (contentType === 'image/png') return 'png'
  if (contentType === 'image/webp') return 'webp'
  return 'jpeg'
}

export function parseAiReadingResponse(text: string): AiReadingResult {
  const cleaned = text.trim()
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    return { ok: false, aiCm: null, reason: 'Model did not return JSON.' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonMatch[0])
  } catch {
    return { ok: false, aiCm: null, reason: 'Model JSON could not be parsed.' }
  }
  if (!parsed || typeof parsed !== 'object' || !('levelCm' in parsed)) {
    return { ok: false, aiCm: null, reason: 'Model response missing levelCm.' }
  }
  const raw = (parsed as { levelCm: unknown }).levelCm
  if (raw === null) {
    return { ok: false, aiCm: null, reason: 'Dip pole reading was unreadable.' }
  }
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num) || num < MIN_LEVEL_CM || num > MAX_LEVEL_CM) {
    return { ok: false, aiCm: null, reason: 'Dip pole reading out of range.' }
  }
  return { ok: true, aiCm: round1(num) }
}

/**
 * Cross-checks a sump dip-pole photo using an image-capable Amazon Bedrock model.
 * Never throws: any error, timeout, missing env var, or unreadable photo returns ok=false
 * so the delivery is safely flagged as needs_review without overwriting the guard's typed level.
 */
export async function readDipPoleWithBedrock(
  bytes: Uint8Array,
  contentType: string,
): Promise<AiReadingResult> {
  const { region, modelId } = getBedrockConfig()
  if (!modelId) {
    return { ok: false, aiCm: null, reason: 'BEDROCK_MODEL_ID is not configured.' }
  }

  try {
    const client = getBedrockClient(region)
    const response = await client.send(
      new ConverseCommand({
        modelId,
        inferenceConfig: {
          maxTokens: 256,
          temperature: 0,
        },
        messages: [
          {
            role: 'user',
            content: [
              {
                image: {
                  format: toImageFormat(contentType),
                  source: { bytes },
                },
              },
              {
                text:
                  'Read the water level mark on this sump tank dip pole in centimetres. ' +
                  'Reply with ONLY a JSON object: {"levelCm": <number or null>}. ' +
                  'If the scale or wet mark is unclear, reply {"levelCm": null}.',
              },
            ],
          },
        ],
      }),
      { abortSignal: AbortSignal.timeout(15_000) },
    )

    const text =
      response.output?.message?.content
        ?.map((block) => ('text' in block && typeof block.text === 'string' ? block.text : ''))
        .join('') ?? ''

    return parseAiReadingResponse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Bedrock call failed.'
    console.error('[tankerproof/bedrock]', message)
    return { ok: false, aiCm: null, reason: 'Bedrock verification unavailable.' }
  }
}
