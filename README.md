# quiz-jev

早押しクイズ(みんはや形式)を [TypeSafe](https://docs.typesafe.ai/) の Jev に解かせる CLI。

- `game.ts` 問題文を1文字ずつ流す / 回答を1文字ずつ4択で選ばせる
- `jev.ts` Jev による判定(押すか、4択のどれか)
- `cli.ts` 上をつなぐ本体

```sh
cp .dev.vars.example .dev.vars   # API キーを入れる
npm start                        # Jev ボットが回答
npm start -- --human             # 自分で遊ぶ(Enter で早押し、1-4 で選択)
npm start -- --speed 150         # 読み上げ速度(ms/文字、既定 75)
npm test
```

Node.js 23.6 以上(TypeScript を直接実行)。依存パッケージなし。
