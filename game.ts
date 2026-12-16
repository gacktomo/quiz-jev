/**
 * 早押しクイズ(みんはや形式)のゲーム本体。モデルには依存しない。
 *   - 問題文を1文字ずつ流す
 *   - 回答は1文字ずつ、正解1つ+ダミー3つの4択から選ぶ
 */

export type Quiz = { text: string; answer: string };

export const QUIZZES: Quiz[] = [
  { text: "日本で一番高い山は富士山ですが、二番目に高い山は何でしょう?", answer: "きただけ" },
  { text: "『吾輩は猫である』『坊っちゃん』などの作品で知られる明治の文豪は誰でしょう?", answer: "なつめそうせき" },
  { text: "1582年、明智光秀が主君・織田信長を京都で襲った事件を何というでしょう?", answer: "ほんのうじのへん" },
  { text: "太陽系の惑星のうち、最も大きいのは何でしょう?", answer: "もくせい" },
  { text: "フランスの首都はパリですが、イタリアの首都はどこでしょう?", answer: "ローマ" },
  { text: "元素記号「Fe」で表される金属は何でしょう?", answer: "てつ" },
  { text: "リンゴが木から落ちるのを見て万有引力を思いついたという逸話で知られる、イギリスの科学者は誰でしょう?", answer: "ニュートン" },
  { text: "地球上で最も面積の大きい海洋は何でしょう?", answer: "たいへいよう" },
];

export const HIRAGANA = [
  ..."あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん",
  ..."がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽぁぃぅぇぉっゃゅょ",
];
export const KATAKANA = [...HIRAGANA.map((c) => String.fromCharCode(c.charCodeAt(0) + 0x60)), "ー"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 問題文を msPerChar ごとに1文字ずつ伸ばして返す。呼び出し側が break すれば止まる。 */
export async function* streamQuestion(text: string, msPerChar: number) {
  for (let i = 1; i <= text.length; i++) {
    yield text.slice(0, i);
    await sleep(msPerChar);
  }
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/** 正解の文字と同じ文字種からダミーを3つ選び、シャッフルした4択を返す。 */
export function makeChoices(correct: string, rand: () => number = Math.random): string[] {
  const pool = KATAKANA.includes(correct) ? KATAKANA : HIRAGANA;
  if (!pool.includes(correct)) throw new Error(`かな以外の文字は未対応: ${correct}`);
  // ponytail: ダミーは完全ランダム。似た文字(は/ば/ぱ など)で惑わせたくなったらここで寄せる。
  const picks = new Set([correct]);
  while (picks.size < 4) picks.add(pool[Math.floor(rand() * pool.length)]);
  return shuffle([...picks], rand);
}

const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/**
 * 答えの読みの候補(例: ["あいざっくにゅーとん", "にゅーとん"])から、次の1文字に当たる選択肢の番号を返す。
 * ひらがな/カタカナの違いは無視する。どの読みとも合わなければ -1。
 */
export function pickByReading(readings: string[], answered: string, options: string[]): number {
  const done = toHiragana(answered);
  for (const r of readings.map(toHiragana)) {
    if (!r.startsWith(done) || r.length <= done.length) continue;
    const i = options.findIndex((o) => toHiragana(o) === r[done.length]);
    if (i >= 0) return i;
  }
  return -1;
}
