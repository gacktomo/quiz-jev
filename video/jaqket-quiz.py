# JAQKET から、答えの読みがかなだけで取れる問題を選んで CLI の --quiz 用 JSON を出す。
# 読みは vec/server.py の /yomi から取るので、先にサーバーを起動しておく。
#   python3 video/jaqket-quiz.py <dev1_questions.json> <問数> > quiz.json
import json, sys, urllib.parse, urllib.request

path, n = sys.argv[1], int(sys.argv[2])
qs = [json.loads(l) for l in open(path)]
seed = 7  # 同じ問題を選び直せるよう固定のシャッフル
def rand():
    global seed
    seed = (seed * 1103515245 + 12345) % 2**31
    return seed / 2**31
for i in range(len(qs) - 1, 0, -1):
    j = int(rand() * (i + 1)); qs[i], qs[j] = qs[j], qs[i]
kana = {chr(c) for c in range(0x3041, 0x3097)} | {chr(c) for c in range(0x30A1, 0x30FB)} | {"ー"}
out = []
for q in qs:
    if len(out) >= n: break
    r = json.load(urllib.request.urlopen("http://127.0.0.1:8765/yomi?title=" + urllib.parse.quote(q["answer_entity"])))
    y = (r["readings"] or [None])[0]
    if y and all(c in kana for c in y): out.append({"text": q["question"], "answer": y})
print(json.dumps(out, ensure_ascii=False, indent=1))
