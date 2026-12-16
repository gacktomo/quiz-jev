/**
 * Jev(TypeSafe System One)を使った早押しの判定機。
 * Jev は自由文を返さず typed な値だけを返すので、「押すか」「4択のどれか」の形で聞く。
 * 最終的に押す/選ぶを決めるのはこのコードの閾値。
 */

import { choice, type ChoiceAnswer, type TypeSafeClient } from "./typesafe.ts";

/** 「答えが定まった」確率がこれ以上ならボタンを押す。 */
export const BUZZ_THRESHOLD = 0.85;
/**
 * Gemini Decision は確率を控えめに出すので閾値を下げる。
 * JAQKET 20問で 0.85→0.7 にすると、正解率は変わらず押す位置が問題文の 93%→74% に早まった。
 * Jev は下げると正解が減るので 0.85 のまま。
 */
export const GEMINI_BUZZ_THRESHOLD = 0.7;

export function createJevJudge(client: TypeSafeClient, threshold = BUZZ_THRESHOLD) {
  return {
    async shouldBuzz(shown: string) {
      const res = await client.systemOne(
        { ここまで読まれた問題文: shown },
        {
          ready: choice("ここまで読まれた問題文だけで、この問題の答えを1つに特定できるか。「〜ですが、」のように後半で問われる内容が変わる問題もあることに注意する。", {
            yes: "答えが1つに定まり、自信を持って答えられる",
            no: "問題文の続き次第で答えが変わる、または答えがわからない",
          }),
        },
      );
      const p = (res.answers.ready as ChoiceAnswer).probabilities.yes ?? 0;
      return { buzz: p >= threshold, p };
    },

    async pick(shown: string, answered: string, options: string[]) {
      const keys = ["a", "b", "c", "d"];
      const res = await client.systemOne(
        { 問題文: shown, 入力済みの回答: answered || "(まだ何も入力していない)" },
        {
          next: choice(
            "この問題の正しい答えの読み(ひらがな/カタカナ)は、どれで始まるか。",
            // 「次の1文字」より「答えが〇〇で始まる」のほうが Jev の当たりが良い。
            Object.fromEntries(options.map((c, i) => [keys[i], `答えの読みは「${answered}${c}」で始まる`])),
          ),
        },
      );
      const a = res.answers.next as ChoiceAnswer;
      return { index: keys.indexOf(a.choice), confidence: a.confidence };
    },
  };
}
