/**
 * 早押しした後に「答えの読み」を決める回答役。決まった読みで cli.ts が1文字ずつ選択肢を選ぶ。
 *   vec   ベクトル検索(vec/server.py)で Wikipedia の記事名を集め、Jev に選ばせる
 *   haiku Claude Haiku に答えと読みを出させる(claude -p 経由なので Claude Code のログインを使う)
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { choice, type ChoiceAnswer, type TypeSafeClient } from "./typesafe.ts";

export type Answer = { title: string; readings: string[] };
export type Answerer = (shown: string) => Promise<Answer>;

const VEC_URL = process.env.VEC_URL ?? "http://127.0.0.1:8765";
/** 1つの choice に並べられるのは 255 個まで(API の制限)。 */
const CHUNK = 250;

export function createVecAnswerer(client: TypeSafeClient, k = 1000): Answerer {
  const getJson = async (path: string) => {
    const r = await fetch(VEC_URL + path);
    if (!r.ok) throw new Error(`ベクトル検索サーバーのエラー (${r.status})`);
    return r.json();
  };
  const ask = (words: string[]) =>
    choice("この問題の答えはどれか。", Object.fromEntries(words.map((w, i) => [`k${i}`, w])));
  const pick = (a: unknown, words: string[]) => words[Number((a as ChoiceAnswer).choice.slice(1))];

  return async (shown) => {
    const { titles } = (await getJson(`/search?k=${k}&q=${encodeURIComponent(shown)}`)) as { titles: string[] };
    // 予選: 250 件ずつのグループを1リクエストで並列に選ばせ、決勝: 各グループの勝者から選ばせる
    const chunks: string[][] = [];
    for (let i = 0; i < titles.length; i += CHUNK) chunks.push(titles.slice(i, i + CHUNK));
    const pre = await client.systemOne({ 問題文: shown }, Object.fromEntries(chunks.map((c, j) => [`g${j}`, ask(c)])));
    const finals = chunks.map((c, j) => pick(pre.answers[`g${j}`], c));
    const title = finals.length > 1 ? pick((await client.systemOne({ 問題文: shown }, { q: ask(finals) })).answers.q, finals) : finals[0];
    const { readings } = (await getJson(`/yomi?title=${encodeURIComponent(title)}`)) as { readings: string[] };
    return { title, readings };
  };
}

const HAIKU_SYSTEM =
  'あなたは早押しクイズの回答者です。問題文(途中で切れている場合もある)の答えと、その読み(ひらがな/カタカナ)を返します。出力は1行のJSONのみ: {"title":"答え","yomi":"よみ"}';

export function createHaikuAnswerer(): Answerer {
  const run = promisify(execFile);
  return async (shown) => {
    // ツール・MCP・設定を読まないようにして、トークンと起動時間を抑える
    const { stdout } = await run(
      "claude",
      ["-p", "--model", "haiku", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
        "--output-format", "json", "--system-prompt", HAIKU_SYSTEM, `問題: ${shown}`],
      { cwd: process.env.TMPDIR ?? "/tmp" },
    );
    const res = JSON.parse(stdout) as { result: string };
    const a = JSON.parse(res.result.match(/\{.*\}/s)?.[0] ?? "{}") as { title?: string; yomi?: string };
    // 「アイザック・ニュートン」なら「ニュートン」だけの読みも候補にする
    const parts = (a.yomi ?? "").split(/[\s・]+/).filter(Boolean);
    const readings = [...new Set([...parts.map((_, i) => parts.slice(i).join("")), ...parts])];
    return { title: a.title ?? "", readings };
  };
}
