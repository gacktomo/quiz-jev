# quiz-jev

早押しクイズ(みんはや形式)を [TypeSafe](https://docs.typesafe.ai/) の Jev に解かせる CLI。

- `game.ts` 問題文を1文字ずつ流す / 回答を1文字ずつ4択で選ばせる
- `jev.ts` Jev による判定(押すか、4択のどれか)
- `answer.ts` 押した後に答えの読みを決める回答役(`--answer vec` / `haiku`)
- `cli.ts` 上をつなぐ本体

```sh
cp .dev.vars.example .dev.vars   # API キーを入れる
npm start                        # Jev ボットが回答
npm start -- --human             # 自分で遊ぶ(Enter で早押し、1-4 で選択)
npm start -- --speed 150         # 読み上げ速度(ms/文字、既定 75)
npm start -- --model jev-1.13.0   # モデル指定(既定 jev-latest)
npm start -- --answer vec         # 押した後の答え方: jev(既定) / vec / haiku
npm test
```

Node.js 23.6 以上(TypeScript を直接実行)。依存パッケージなし。`--answer vec` の検索サーバーだけ Python を使い、[mise](https://mise.jdx.dev/) で管理する。

## 回答方式(`--answer`)

早押しの判断はどれも Jev。押した後の答え方だけが変わる。

| | 答え方 | 必要なもの |
|---|---|---|
| `jev` | Jev が1文字ずつ4択を選ぶ | なし |
| `vec` | ベクトル検索で Wikipedia の記事を集め、Jev が選んだ記事の読みで答える | `vec/server.py` |
| `haiku` | Claude Haiku が答えと読みを出し、その読みで答える | Claude Code にログイン済みの `claude` |

`vec` / `haiku` で読みが選択肢と合わない文字は、`jev` と同じく Jev に選ばせる。

`--model gemini-decision-2` など Gemini Decision を使うときは `GEMINI_API_KEY` を `.dev.vars` に入れる。Gemini は1文字ずつでも十分当たるので、`--answer vec` を指定しても `jev` で答える。

### `vec` の準備(約3.5GB)

[日本語 Wikipedia(2023-04)の multilingual-e5-small 埋め込みと faiss インデックス](https://huggingface.co/datasets/hotchpotch/wikipedia-passages-jawiki-embeddings)を使う。

```sh
mkdir -p vec/data && cd vec/data
curl -L -o index.faiss https://huggingface.co/datasets/hotchpotch/wikipedia-passages-jawiki-embeddings/resolve/main/faiss_indexes/passages-c400-jawiki-20230403/multilingual-e5-small-passage/index_IVF2048_PQ96.faiss
for i in 0 1 2 3 4 5 6 7; do curl -L -o p$i.parquet https://huggingface.co/datasets/singletongue/wikipedia-utils/resolve/main/passages-c400-jawiki-20230403/train-0000$i-of-00008.parquet; done
cd ../..
mise install                                     # Python 3.13 と vec/.venv(mise.toml)
mise exec -- pip install -r vec/requirements.txt
mise exec -- python vec/server.py                # 127.0.0.1:8765、起動に数分
```

## 比較動画を作る

2つの CLI を同時に走らせて出力を記録し、各問題の出題を揃えた縦長動画(1080x1920)にする。Google Chrome と ffmpeg が必要。

```bash
npm install
node video/record.ts rec.json "Jev 1.14|" "Gemini Decision 2|--model gemini-decision-2"
node video/render.ts rec.json media/jev-vs-gemini.mp4
```

- CLI の引数は `|` の後ろに書く。`--buzz <閾値>` で押す閾値を、`--quiz <file.json>` で問題を変えられる。
- JAQKET の問題は `python3 video/jaqket-quiz.py <dev1_questions.json> 10 > quiz.json` で作る(読みを取るため vec/server.py を起動しておく)。
- `render.ts` は途中で同名の `.html` も書き出す。ブラウザで開くとそのまま再生される。
