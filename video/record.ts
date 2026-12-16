/**
 * 2つの CLI を同時に起動し、出力を時刻付きで JSON に記録する。
 *   node video/record.ts <out.json> "<表示名>|<cli の引数>" "<表示名>|<cli の引数>"
 *   例: node video/record.ts rec.json "Jev 1.14|--quiz q.json" "Gemini Decision 2|--model gemini-decision-2 --quiz q.json"
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const [outPath, ...panes] = process.argv.slice(2);
const root = new URL("..", import.meta.url).pathname;
const t0 = Date.now();
const result = await Promise.all(panes.map((spec) => new Promise((done) => {
  const [label, args = ""] = spec.split("|");
  const events: [number, string][] = [];
  const p = spawn("node", ["--env-file-if-exists=.dev.vars", "cli.ts", ...args.split(" ").filter(Boolean)], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  const rec = (d: Buffer) => events.push([Date.now() - t0, d.toString()]);
  p.stdout.on("data", rec);
  p.stderr.on("data", rec);
  p.on("close", () => {
    console.log(label, `${((Date.now() - t0) / 1000).toFixed(1)}s`, events.at(-1)?.[1].trim().split("\n").at(-1));
    done({ label, events, end: Date.now() - t0 });
  });
})));
writeFileSync(outPath, JSON.stringify(result));
