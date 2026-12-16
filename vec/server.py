# 日本語 Wikipedia のベクトル検索サーバー(--answer vec 用)。準備は README を参照。
#   GET /search?q=<問題文>&k=<件数>  → {"titles": [...]}  近い順、記事名の重複なし
#   GET /yomi?title=<記事名>         → {"readings": [...]} 記事名の読みの候補
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import faiss
import pyarrow.compute as pc
import pyarrow.parquet as pq
from sentence_transformers import SentenceTransformer

D = Path(__file__).parent / "data"
KANA = re.compile(r"^[ぁ-ゖァ-ヺー・ 　]+$")
# 冒頭の「夏目 漱石(なつめ そうせき、…」から括弧内の先頭のかなを取る
LEAD = re.compile(r"^([^()（）]{1,40})[(（]([ぁ-ゖァ-ヺー 　]+)[、,)）]")


def readings(*names: str) -> list[str]:
    """「サー・アイザック・ニュートン」→ ["サーアイザックニュートン", "アイザックニュートン", "ニュートン", …]"""
    out: list[str] = []
    for name in names:
        parts = [p for p in re.split(r"[・ 　]", name) if p]
        for i in range(len(parts)):
            for r in ("".join(parts[i:]), parts[i]):
                if r not in out:
                    out.append(r)
    return out


titles: list[str] = []
yomi: dict[str, list[str]] = {}
for i in range(8):
    t = pq.read_table(D / f"p{i}.parquet", columns=["title", "section", "text"])
    titles += t.column("title").to_pylist()
    lead = t.filter(pc.equal(t["section"], "__LEAD__"))
    for title, text in zip(lead.column("title").to_pylist(), lead.column("text").to_pylist()):
        if title in yomi:
            continue
        names = [title] if KANA.match(title) else []
        if m := LEAD.match(text):
            names.append(m.group(2))
            if KANA.match(m.group(1)):
                names.append(m.group(1))
        yomi[title] = readings(*names)

index = faiss.read_index(str(D / "index.faiss"))
assert index.ntotal == len(titles), (index.ntotal, len(titles))
faiss.extract_index_ivf(index).nprobe = 32
model = SentenceTransformer("intfloat/multilingual-e5-small")
print(f"ready: {len(titles)} passages, {len(yomi)} articles", flush=True)


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if u.path == "/yomi":
            body = {"readings": yomi.get(qs["title"][0], [])}
        else:
            k = int(qs.get("k", ["1000"])[0])
            v = model.encode(["query: " + qs["q"][0]], normalize_embeddings=True)
            _, ids = index.search(v, k * 3)  # 1記事に複数の断片があるので多めに取って重複を除く
            out: list[str] = []
            for i in ids[0]:
                if i >= 0 and titles[i] not in out:
                    out.append(titles[i])
                    if len(out) >= k:
                        break
            body = {"titles": out}
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
