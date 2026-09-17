import assert from "node:assert/strict";
import test from "node:test";

import { HIRAGANA, KATAKANA, makeChoices, QUIZZES } from "./game.ts";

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
