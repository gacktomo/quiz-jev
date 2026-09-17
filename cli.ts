/**
 * 早押しクイズ CLI。
 *   npm start                  Jev ボットが自動で回答
 *   npm start -- --human       自分で遊ぶ(Enter で早押し、1-4 で選択)
 *   オプション: --speed <ms/文字>(既定 75)
 */

import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import { createTypeSafeClient } from "./typesafe.ts";
import { makeChoices, QUIZZES, streamQuestion } from "./game.ts";
import { createJevJudge } from "./jev.ts";

type Player = {
  buzzed: boolean;
  /** 問題文が1文字伸びるたびに呼ばれる。押すなら buzzed を立てる。 */
  watch(shown: string, done: boolean): void;
  pick(shown: string, answered: string, options: string[]): Promise<number>;
};

const { values } = parseArgs({
  options: { human: { type: "boolean" }, speed: { type: "string", default: "75" } },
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

function botPlayer(judge: ReturnType<typeof createJevJudge>): Player {
  let busy = false;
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
            out(`\n  [Jev] p(答えが定まった)=${r.p.toFixed(2)}${r.buzz ? "" : " 読み切ったので押す"}`);
          }
        })
        .catch((e) => out(`\n  [Jev エラー] ${e.message}\n`))
        .finally(() => (busy = false));
    },
    async pick(shown, answered, options) {
      const r = await judge.pick(shown, answered, options);
      out(`[Jev 確信度 ${r.confidence.toFixed(2)}] `);
      return r.index;
    },
  };
  return p;
}

const speed = Number(values.speed);
const judge = values.human
  ? undefined
  : createJevJudge(createTypeSafeClient({ apiKey: process.env.TYPESAFE_API_KEY ?? "" }));
let score = 0;

for (const [qi, quiz] of QUIZZES.entries()) {
  const player = judge ? botPlayer(judge) : humanPlayer();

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

out(`\n結果: ${score}/${QUIZZES.length} 問正解\n`);
rl.close();
