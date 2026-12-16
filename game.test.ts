import assert from "node:assert/strict";
import test from "node:test";

import { HIRAGANA, KATAKANA, makeChoices, pickByReading, QUIZZES } from "./game.ts";

test("全問の答えが4択で出せ、正解がちょうど1つ含まれる", () => {
  for (const { answer } of QUIZZES) {
    for (const ch of answer) {
      const options = makeChoices(ch);
      assert.equal(new Set(options).size, 4);
      assert.equal(options.filter((c) => c === ch).length, 1);
      const pool = KATAKANA.includes(ch) ? KATAKANA : HIRAGANA;
      assert.ok(options.every((c) => pool.includes(c)), `${ch}: ${options}`);
    }
  }
});

test("読みに合う選択肢を選ぶ(かなの種類は問わず、合う読みがなければ -1)", () => {
  const rs = ["アイザックニュートン", "ニュートン"];
  assert.equal(pickByReading(rs, "", ["ヌ", "ニ", "ネ", "ノ"]), 1); // 先頭の「ア」は無いので2つ目の読みで選ぶ
  assert.equal(pickByReading(rs, "ニュ", ["ー", "ト", "ン", "ア"]), 0);
  assert.equal(pickByReading(["もくせい"], "", ["モ", "ゾ", "ヒ", "ワ"]), 0);
  assert.equal(pickByReading(["もくせい"], "もく", ["そ", "た", "ち", "つ"]), -1);
  assert.equal(pickByReading([], "", ["あ", "い", "う", "え"]), -1);
});
