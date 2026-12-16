/**
 * 早押しクイズ CLI。
 *   npm start                  Jev ボットが自動で回答
 *   npm start -- --human       自分で遊ぶ(Enter で早押し、1-4 で選択)
 *   オプション: --speed <ms/文字>(既定 75)  --model <jev-1.13.0 / gemini-decision-2 など>(既定 jev-latest)
 *             --buzz <閾値>(既定 Jev 0.85 / Gemini 0.7) 「答えが定まった」確率がこれ以上で押す
 *             --quiz <file.json> 問題を [{"text","answer"(読み)}] の JSON から読む(既定は game.ts の8問)
 *             --answer jev|vec|haiku(既定 jev) 押した後の答え方。早押しの判断はどれも --model のモデル。
 *               jev   Jev が1文字ずつ4択を選ぶ
 *               vec   ベクトル検索の候補から Jev が答えの記事を選び、その読みで答える(vec/server.py が必要、Gemini では使わない)
 *               haiku Claude Haiku が答えと読みを出し、その読みで答える
 */

import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import { createTypeSafeClient, isGeminiModel } from "./typesafe.ts";
import { makeChoices, pickByReading, type Quiz, QUIZZES, streamQuestion } from "./game.ts";
import { BUZZ_THRESHOLD, createJevJudge, GEMINI_BUZZ_THRESHOLD } from "./jev.ts";
import { type Answer, type Answerer, createHaikuAnswerer, createVecAnswerer } from "./answer.ts";

type Player = {
  buzzed: boolean;
  /** 問題文が1文字伸びるたびに呼ばれる。押すなら buzzed を立てる。 */
  watch(shown: string, done: boolean): void;
  pick(shown: string, answered: string, options: string[]): Promise<number>;
};

const { values } = parseArgs({
  options: { human: { type: "boolean" }, speed: { type: "string", default: "75" }, model: { type: "string" }, buzz: { type: "string" }, quiz: { type: "string" }, answer: { type: "string", default: "jev" } },
});

// 入力を取りこぼさないよう、待ち手がいない間の行は溜めておく。
const rl = createInterface({ input: process.stdin });
const pending: string[] = [];
const waiters: ((line: string) => void)[] = [];
rl.on("line", (line) => (waiters.length ? waiters.shift()!(line) : pending.push(line)));
const nextLine = () =>
  new Promise<string>((r) => (pending.length ? r(pending.shift()!) : waiters.push(r)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const out = (s: string) => process.stdout.write(s);

function humanPlayer(): Player {
  const p: Player = {
    buzzed: false,
    watch() {},
    async pick() {
      for (;;) {
        const n = Number(await nextLine());
        if (n >= 1 && n <= 4) return n - 1;
        out("1-4 で選んでください: ");
      }
    },
  };
  nextLine().then(() => (p.buzzed = true));
  return p;
}

function botPlayer(judge: ReturnType<typeof createJevJudge>, answerer?: Answerer): Player {
  let busy = false;
  let answer: Promise<Answer> | undefined;
  const p: Player = {
    buzzed: false,
    // 判定中に流れてきた文字は読み飛ばし、返ってきたら最新の問題文で次を判定する。
    watch(shown, done) {
      if (busy || p.buzzed) return;
      busy = true;
      judge
        .shouldBuzz(shown)
        .then((r) => {
          if (p.buzzed) return;
          if (r.buzz || done) {
            p.buzzed = true;
            out(`\n  [${NAME}] p(答えが定まった)=${r.p.toFixed(2)}${r.buzz ? "" : " 読み切ったので押す"}`);
          }
        })
        .catch((e) => out(`\n  [${NAME} エラー] ${e.message}\n`))
        .finally(() => (busy = false));
    },
    async pick(shown, answered, options) {
      if (answerer) {
        if (!answer) {
          const t0 = performance.now();
          answer = answerer(shown).catch((e) => (out(`[${values.answer} エラー] ${e.message} `), { title: "", readings: [] }));
          const a = await answer;
          out(`[${values.answer}] ${a.title || "?"}(${a.readings[0] ?? "読み不明"}) ${((performance.now() - t0) / 1000).toFixed(1)}秒\n  `);
          out(`${answered || "…"}  ${options.map((c, i) => `${i + 1}:${c}`).join(" ")}  → `);
        }
        const i = pickByReading((await answer).readings, answered, options);
        if (i >= 0) return i;
        out(`[読みが合わないので ${NAME}] `);
      }
      const r = await judge.pick(shown, answered, options);
      out(`[${NAME} 確信度 ${r.confidence.toFixed(2)}] `);
      return r.index;
    },
  };
  return p;
}

const speed = Number(values.speed);
/** ログに出す判定役の名前。 */
const NAME = isGeminiModel(values.model) ? "Gemini" : "Jev";
const client = values.human
  ? undefined
  : createTypeSafeClient({
      apiKey: (isGeminiModel(values.model) ? process.env.GEMINI_API_KEY : process.env.TYPESAFE_API_KEY) ?? "",
      model: values.model,
    });
const buzz = values.buzz ? Number(values.buzz) : isGeminiModel(values.model) ? GEMINI_BUZZ_THRESHOLD : BUZZ_THRESHOLD;
const judge = client && createJevJudge(client, buzz);
const quizzes: Quiz[] = values.quiz ? JSON.parse(readFileSync(values.quiz, "utf8")) : QUIZZES;
const ANSWERERS: Record<string, (() => Answerer) | undefined> = {
  jev: undefined,
  vec: () => createVecAnswerer(client!),
  haiku: createHaikuAnswerer,
};
if (!(values.answer in ANSWERERS)) throw new Error(`--answer は jev / vec / haiku のどれか: ${values.answer}`);
// Gemini Decision は1文字ずつでも 97% 当たる(JAQKET 20問)ので、重いベクトル検索は使わない。
// 1回に約2.5万トークン送るため、無料枠(5万トークン/分)ではすぐ待たされる。
if (values.answer === "vec" && isGeminiModel(values.model)) {
  out("Gemini Decision では --answer vec を使わず、jev(1文字ずつ)で答えます。\n");
  values.answer = "jev";
}
const answerer = client && ANSWERERS[values.answer]?.();
let score = 0;

for (const [qi, quiz] of quizzes.entries()) {
  const player = judge ? botPlayer(judge, answerer) : humanPlayer();

  out(`\n第${qi + 1}問  `);
  let shown = "";
  for await (shown of streamQuestion(quiz.text, speed)) {
    out(shown.at(-1)!);
    player.watch(shown, false);
    if (player.buzzed) break;
  }
  while (!player.buzzed) {
    player.watch(shown, true);
    await sleep(50);
  }
  out(`\n早押し! (${shown.length}/${quiz.text.length}文字)\n`);

  let answered = "";
  let correct = true;
  for (const ch of quiz.answer) {
    const options = makeChoices(ch);
    out(`  ${answered || "…"}  ${options.map((c, i) => `${i + 1}:${c}`).join(" ")}  → `);
    const picked = options[await player.pick(shown, answered, options)];
    out(`${picked} ${picked === ch ? "○" : "×"}\n`);
    if (picked !== ch) {
      correct = false;
      break;
    }
    answered += ch;
  }
  if (correct) score++;
  out(`${correct ? "✅ 正解" : "❌ 誤答"}  答え: ${quiz.answer}\n`);
}

out(`\n結果: ${score}/${quizzes.length} 問正解${judge ? ` (${values.model ?? "jev-latest"}, 閾値 ${buzz}, 回答: ${values.answer})` : ""}\n`);
rl.close();
