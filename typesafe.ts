/**
 * TypeSafe「System One」API(https://docs.typesafe.ai/api)の薄いクライアント。
 *
 * 設定は呼び出し側から渡す。
 *
 * 公式 JS SDK(@typesafe-ai/sdk)もあるが、余計な依存を
 * 持ち込まないよう、ここではドキュメント通りの HTTP を直接叩いている。
 */

export const DEFAULT_ENDPOINT = 'https://api.typesafe.ai/v1/systemone';
export const DEFAULT_MODEL = 'jev-latest';
/** Google の Gemini Decisions API(https://aistudio.google.com/docs/decisions-api)。質問の形は System One と同じ。 */
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions';
export const isGeminiModel = (model?: string) => !!model?.startsWith('gemini-decision');

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export type NoulQuestion = {
  type: 'noul';
  instructions: string;
  criteria?: { true?: string; false?: string };
};

export type ChoiceQuestion = {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string | null>;
};

export type ScoreQuestion = {
  type: 'score';
  instructions: string;
  /** 低い順に並べた2段階以上のレベル説明。 */
  criteria: string[];
};

export type Question = NoulQuestion | ChoiceQuestion | ScoreQuestion;

export type NoulAnswer = { type: 'noul'; noul: number };
export type ChoiceAnswer = {
  type: 'choice';
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
};
export type ScoreAnswer = {
  type: 'score';
  score: number;
  legend: Record<string, string>;
  probabilities?: Record<string, number>;
  confidence: number;
};

export type Answer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

export type SystemOneResponse = {
  model: string;
  answers: Record<string, Answer>;
  usage: { input_tokens: number; output_tokens: number };
};

// Node の型ストリップで直接読むので、パラメータプロパティは使わない。
export class TypeSafeError extends Error {
  readonly status: number;
  readonly requestId?: string | null;
  constructor(message: string, status: number, requestId?: string | null) {
    super(message);
    this.name = 'TypeSafeError';
    this.status = status;
    this.requestId = requestId;
  }
}

export type TypeSafeConfig = {
  apiKey: string;
  model?: string;
  endpoint?: string;
};

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type TypeSafeClient = {
  /**
   * 1リクエストに複数の質問をまとめて投げる(ドキュメントの "speculative fan-out" パターン)。
   * 質問は並列に評価されるので、8問投げても1問投げてもレイテンシはほぼ変わらない。
   */
  systemOne(state: JsonValue, questions: Record<string, Question>): Promise<SystemOneResponse>;
};

export function createTypeSafeClient(config: TypeSafeConfig): TypeSafeClient {
  const model = config.model || DEFAULT_MODEL;
  const gemini = isGeminiModel(model);
  const endpoint = config.endpoint || (gemini ? GEMINI_ENDPOINT : DEFAULT_ENDPOINT);

  if (!config.apiKey) {
    throw new TypeSafeError(
      `${gemini ? 'GEMINI_API_KEY' : 'TYPESAFE_API_KEY'} が設定されていません。.dev.vars に設定してください。`,
      500,
    );
  }

  return {
    async systemOne(state, questions) {
      const body = JSON.stringify(
        gemini ? { model, input: JSON.stringify(state), questions } : { state, model, questions },
      );
      let lastError: TypeSafeError | undefined;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        let res: Response;
        try {
          res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              ...(gemini ? { 'x-goog-api-key': config.apiKey } : { Authorization: `Bearer ${config.apiKey}` }),
              'Content-Type': 'application/json',
            },
            body,
          });
        } catch (cause) {
          lastError = new TypeSafeError(`TypeSafe API に接続できませんでした: ${String(cause)}`, 0);
          if (attempt < MAX_ATTEMPTS) {
            await sleep(2 ** attempt * 250);
            continue;
          }
          throw lastError;
        }

        if (res.ok) {
          return (await res.json()) as SystemOneResponse;
        }

        const text = await res.text().catch(() => '');
        lastError = new TypeSafeError(
          `${gemini ? 'Gemini' : 'TypeSafe'} API エラー (${res.status}): ${text.slice(0, 300)}`,
          res.status,
          res.headers.get('x-typesafe-request-id'),
        );

        if (!RETRYABLE.has(res.status) || attempt === MAX_ATTEMPTS) throw lastError;

        // レート制限時は retry-after を尊重する(https://docs.typesafe.ai/models)
        const retryAfter = Number(res.headers.get('retry-after'));
        await sleep(
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2 ** attempt * 250,
        );
      }

      throw lastError ?? new TypeSafeError('TypeSafe API の呼び出しに失敗しました。', 500);
    },
  };
}

/** 質問ビルダー(公式 SDK の choice()/score()/noul() に相当)。 */
export const noul = (instructions: string, criteria?: NoulQuestion['criteria']): NoulQuestion => ({
  type: 'noul',
  instructions,
  ...(criteria ? { criteria } : {}),
});

export const choice = (
  instructions: string,
  criteria: Record<string, string | null>,
): ChoiceQuestion => ({ type: 'choice', instructions, criteria });

export const score = (instructions: string, criteria: string[]): ScoreQuestion => ({
  type: 'score',
  instructions,
  criteria,
});
