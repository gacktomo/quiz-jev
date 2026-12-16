/**
 * record.ts の記録を、スマホ向け縦長動画(1080x1920)にする。各問題の出題時刻を両者で揃えて上下2段で再生する。
 *   node video/render.ts <rec.json> <out.mp4> ["見出しの下の説明"]
 * 途中で <out>.html(ブラウザで開くとそのまま再生する)を書き出し、Chrome で 10fps でコマ撮りして ffmpeg で mp4 にする。
 * 必要なもの: Google Chrome(別のブラウザは CHROME=<実行ファイル>)、ffmpeg、npm install 済みの playwright-core。
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const [recPath, outPath, sub = "押すかの判断も、答えを1文字ずつ4択で選ぶのも、それぞれのモデル。実際の実行ログを再生。"] = process.argv.slice(2);
const html = resolve(outPath.replace(/\.mp4$/, "") + ".html");
writeFileSync(html, page(readFileSync(recPath, "utf8"), sub));

const frames = mkdtempSync(join(tmpdir(), "quiz-frames-"));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
const tab = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
await tab.goto("file://" + html + "#manual");
const end: number = await tab.evaluate(() => (window as any).END);
let n = 0;
for (let t = 0; t <= end; t += 100) {
  await tab.evaluate((t) => (window as any).renderAt(t), t);
  await tab.screenshot({ path: join(frames, `f${String(n++).padStart(5, "0")}.png`) });
}
await browser.close();
execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "10", "-i", join(frames, "f%05d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", outPath]);
rmSync(frames, { recursive: true });
console.log(`${outPath} (${(n / 10).toFixed(1)}秒)  ${html}`);

function page(rec: string, sub: string) {
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><title>早押しクイズ対決</title>
<style>
  html,body{margin:0;width:540px;height:960px;overflow:hidden;background:#0d1117;color:#c9d1d9;font-family:-apple-system,"Hiragino Sans",sans-serif}
  header{padding:16px 18px 8px}
  h1{margin:0;font-size:22px;color:#f0f6fc;letter-spacing:.02em}
  .sub{margin-top:4px;font-size:11.5px;color:#8b949e;line-height:1.5}
  .qbar{display:flex;justify-content:space-between;align-items:baseline;padding:4px 18px 10px}
  #qno{font-size:18px;font-weight:700;color:#e3b341}
  #clock{font-family:"SF Mono",Menlo,monospace;font-size:13px;color:#8b949e}
  .pane{margin:0 12px 10px;border:1px solid #30363d;border-radius:12px;overflow:hidden;background:#010409;height:383px;display:flex;flex-direction:column}
  .bar{display:flex;justify-content:space-between;align-items:center;padding:9px 14px;background:#161b22;border-bottom:1px solid #30363d}
  .name{font-size:16px;font-weight:700;color:#f0f6fc}
  .score{font-size:15px;font-weight:700;color:#e3b341}
  pre{flex:1;margin:0;padding:10px 14px;font-family:"SF Mono",Menlo,monospace;font-size:13.5px;line-height:1.55;white-space:pre-wrap;word-break:break-all;overflow:hidden}
  .ok{color:#3fb950;font-weight:700}.ng{color:#f85149;font-weight:700}.buzz{color:#d2a8ff;font-weight:700}.q{color:#f0f6fc}
  #final{position:absolute;inset:0;background:#0d1117ee;display:none;flex-direction:column;align-items:center;justify-content:center;gap:22px}
  #final .t{font-size:24px;font-weight:700;color:#f0f6fc}
  #final .row{display:flex;justify-content:space-between;width:400px;font-size:20px}
  #final .row b{font-size:34px;color:#e3b341}
  #final .note{font-size:13px;color:#8b949e;text-align:center;line-height:1.7}
</style></head><body>
<header><h1>早押しクイズ対決</h1><div class="sub">${sub}</div></header>
<div class="qbar"><div id="qno">&nbsp;</div><div id="clock"></div></div>
<div id="panes"></div>
<div id="final"><div class="t">結果</div><div id="rows"></div><div class="note" id="note"></div></div>
<script>
const REC = ${rec};
const HOLD = 1200, LEAD = 800; // 各問題の後に止める時間 / 最初の問題までの間(ms)
// 各実行の出力を問題ごとに分ける
for (const r of REC) {
  const segs = [];
  let cur = null;
  for (const [t, text] of r.events) {
    for (const piece of text.split(/(?=\\n第\\d+問)/)) {
      if (/^\\n第\\d+問/.test(piece)) { cur = { start: t, events: [] }; segs.push(cur); }
      if (cur) cur.events.push([t, piece.replace(/^\\n/, cur.events.length ? "\\n" : "")]);
    }
  }
  segs.forEach((s, k) => {
    s.end = k + 1 < segs.length ? segs[k + 1].start : r.end;
    const all = s.events.map(([, x]) => x).join("");
    s.ok = /✅/.test(all);
    s.pos = Number((all.match(/早押し! \\((\\d+)\\//) || [])[1] ?? Infinity);
  });
  r.segs = segs;
  r.label = r.label.trim();
  // CLI の結果行に出る閾値を表示名に添える
  const th = r.events.map(([, x]) => x).join("").match(/閾値 ([\\d.]+)/);
  if (th) r.label += \` (閾値 \${th[1]})\`;
}
// 揃えた出題時刻: 前の問題で遅い方が終わってから次を出す
const nq = Math.max(...REC.map((r) => r.segs.length));
const starts = [LEAD];
for (let k = 0; k < nq; k++) starts.push(starts[k] + Math.max(...REC.map((r) => (r.segs[k] ? r.segs[k].end - r.segs[k].start : 0))) + HOLD);
const END = starts[nq];
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const color = (s) => esc(s)
  .replace(/^(第\\d+問.*)$/gm, '<span class="q">$1</span>')
  .replace(/^(.*✅.*)$/gm, '<span class="ok">$1</span>')
  .replace(/^(.*❌.*)$/gm, '<span class="ng">$1</span>')
  .replace(/^(早押し!.*)$/gm, '<span class="buzz">$1</span>')
  .replace(/ ○$/gm, ' <span class="ok">○</span>').replace(/ ×$/gm, ' <span class="ng">×</span>')
  .replace(/\\n結果:.*$/s, "");
const panes = REC.map((r) => {
  const el = document.createElement("section");
  el.className = "pane";
  el.innerHTML = \`<div class="bar"><span class="name">\${esc(r.label)}</span><span class="score"></span></div><pre></pre>\`;
  document.getElementById("panes").append(el);
  return { r, pre: el.querySelector("pre"), score: el.querySelector(".score") };
});
// 結果画面: 正解数と、どちらが先に押したか(押した文字位置で比べる)
const [A, B] = REC;
const first = [0, 0];
for (let k = 0; k < nq; k++) { const a = A.segs[k]?.pos, b = B?.segs[k]?.pos; if (a < b) first[0]++; else if (b < a) first[1]++; }
const short = (r) => r.label.replace(/\\(.*?\\)/g, "").trim();
document.getElementById("rows").innerHTML = REC.map((r) => \`<div class="row"><span>\${esc(short(r))}</span><b>\${r.segs.filter((s) => s.ok).length} / \${r.segs.length}</b></div>\`).join("");
if (B) document.getElementById("note").innerHTML = \`先に押した問題<br>\${esc(short(A))}: \${first[0]}問 / \${esc(short(B))}: \${first[1]}問(同時 \${nq - first[0] - first[1]}問)\`;
function renderAt(t) {
  const k = Math.max(0, starts.findIndex((s, i) => t >= s && t < (starts[i + 1] ?? Infinity)));
  const live = t >= LEAD && t < END;
  document.getElementById("qno").textContent = live ? \`第\${k + 1}問 / \${nq}\` : "";
  document.getElementById("clock").textContent = live ? \`\${((t - starts[k]) / 1000).toFixed(1)}s\` : "";
  for (const p of panes) {
    let text = "", ok = 0, done = 0;
    p.r.segs.forEach((s, j) => {
      const shown = s.events.filter(([et]) => starts[j] + (et - s.start) <= t).map(([, x]) => x).join("");
      if (j === k) text = shown;
      ok += /✅/.test(shown); done += /[✅❌]/.test(shown);
    });
    p.pre.innerHTML = color(text);
    p.pre.scrollTop = p.pre.scrollHeight;
    p.score.textContent = \`正解 \${ok} / \${done}\`;
  }
  document.getElementById("final").style.display = t >= END ? "flex" : "none";
}
window.END = END + 3500;
window.renderAt = renderAt;
if (location.hash !== "#manual") {
  const t0 = performance.now();
  const loop = () => { const t = performance.now() - t0; renderAt(t); if (t < window.END) requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
</script></body></html>`;
}
