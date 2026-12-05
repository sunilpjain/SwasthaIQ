import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk';
import type { Specialty } from '@swasthyaiq/shared';
import { LAB_MODEL, type MessagesClient } from '../labs/lab-reader';
import { structureSchema, structureSystem, type StructuredNote } from './structure-prompt';

/**
 * DIG-59: the dictation transcript to note fields, on Bedrock (Opus 5 through the India-only
 * profile, CLAUDE.md), with structured outputs so the answer always matches the schema.
 * Transcript text is never logged; callers log ids, token counts and timings only.
 */

export const STRUCTURE_MODEL = LAB_MODEL;

/** Injection token for the structurer. */
export const NOTE_STRUCTURER = Symbol('NOTE_STRUCTURER');

export interface StructureResult {
  note: StructuredNote;
  model: string;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export interface NoteStructurer {
  readonly available: boolean;
  structure(transcript: string, specialty: Specialty): Promise<StructureResult>;
}

/** The model stopped without a complete answer (refusal, output limit, not configured). */
export class StructureError extends Error {
  constructor(readonly reason: string) {
    super(`dictation could not be structured: ${reason}`);
  }
}

export class BedrockNoteStructurer implements NoteStructurer {
  readonly available = true;
  private readonly client: MessagesClient;

  constructor(region: string, client?: MessagesClient) {
    this.client = client ?? new AnthropicBedrock({ awsRegion: region });
  }

  async structure(transcript: string, specialty: Specialty): Promise<StructureResult> {
    const started = Date.now();
    const res = await this.client.messages.create({
      model: STRUCTURE_MODEL,
      max_tokens: 8000,
      system: structureSystem(specialty),
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: structureSchema(specialty) },
      },
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: `Dictation transcript:\n\n${transcript}` }],
        },
      ],
    });
    const ms = Date.now() - started;
    if (res.stop_reason !== 'end_turn') throw new StructureError(res.stop_reason ?? 'unknown');
    const text = res.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') throw new StructureError('no_text');
    return {
      note: JSON.parse(text.text) as StructuredNote,
      model: STRUCTURE_MODEL,
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
      ms,
    };
  }
}

/** Local runs and tests without AWS: the transcript card stays, with "Add to …". */
export class UnavailableNoteStructurer implements NoteStructurer {
  readonly available = false;

  async structure(): Promise<StructureResult> {
    throw new StructureError('not_configured');
  }
}
