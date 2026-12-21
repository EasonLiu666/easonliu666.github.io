#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""上传 tools/ 到 GitHub 仓库 EasonLiu666/easonliu666.github.io（REST Contents API）。
仿照 nana-memorial 的成功做法：curl + api.github.com，绕过 git push。
Python 只负责 base64/JSON 处理，网络一律走 curl（避开代理 SSL 问题）。
用法： python3 upload_to_github.py
"""
import base64
import json
import os
import subprocess
import sys
import time

REPO = "EasonLiu666/easonliu666.github.io"
BRANCH = "master"
ROOT = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.join(ROOT, "tools")
API = "https://api.github.com/repos/%s/contents" % REPO


def curl(args, timeout=30):
    cmd = ["curl", "-s", "-m", str(timeout)] + args
    p = subprocess.run(cmd, capture_output=True)
    return p.stdout.decode("utf-8", "replace"), p.returncode


def token():
    p = subprocess.run(["gh", "auth", "token"], capture_output=True)
    t = p.stdout.decode().strip()
    if not t:
        print("[ERROR] gh token not found. Run: gh auth login")
        sys.exit(1)
    return t


def api_get(url, tok):
    out, _ = curl(["-H", "Authorization: token " + tok,
                   "-H", "Accept: application/vnd.github+json", url], 20)
    try:
        return json.loads(out)
    except Exception:
        return {"_raw": out[:200]}


def api_put(url, tok, payload):
    # payload 写临时文件，避免命令行超长 / 转义问题
    tmp = os.path.join(ROOT, ".payload.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
    out, _ = curl(["-o", os.path.join(ROOT, ".resp.tmp"), "-w", "%{http_code}",
                   "-X", "PUT", "-H", "Authorization: token " + tok,
                   "-H", "Accept: application/vnd.github+json",
                   "-H", "Content-Type: application/json",
                   "-d", "@" + tmp, url], 60)
    try:
        resp = open(os.path.join(ROOT, ".resp.tmp"), encoding="utf-8").read()
    except Exception:
        resp = ""
    for p in (tmp, os.path.join(ROOT, ".resp.tmp")):
        try: os.remove(p)
        except Exception: pass
    return out.strip(), resp


def main():
    tok = token()
    print("[1/4] check API + repo ...")
    meta = api_get("https://api.github.com/repos/" + REPO, tok)
    if "_raw" in meta or meta.get("message") == "Not Found":
        print("[ERROR] repo %s not found / API unreachable." % REPO)
        print("       raw:", meta.get("_raw", meta.get("message")))
        sys.exit(1)
    print("      repo OK:", meta.get("full_name"), "private=", meta.get("private"))

    print("[2/4] upload files ...")
    files = sorted(n for n in os.listdir(TOOLS) if os.path.isfile(os.path.join(TOOLS, n)))
    ok = 0
    for name in files:
        path = os.path.join(TOOLS, name)
        with open(path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        url = API + "/" + name
        cur = api_get(url + "?ref=" + BRANCH, tok)
        sha = cur.get("sha") if isinstance(cur, dict) else None
        payload = {"message": "update " + name if sha else "add " + name,
                   "content": b64, "branch": BRANCH}
        if sha:
            payload["sha"] = sha
        code, resp = api_put(url, tok, payload)
        if code in ("200", "201"):
            ok += 1
            print("      OK  ", name)
        else:
            print("      FAIL", name, "HTTP", code, resp[:150])
    print("      uploaded %d/%d" % (ok, len(files)))

    print("[3/4] enable Pages ...")
    tmp = os.path.join(ROOT, ".pages.tmp")
    with open(tmp, "w") as f:
        json.dump({"source": {"branch": BRANCH, "path": "/"}, "build_type": "legacy"}, f)
    out, _ = curl(["-o", os.path.join(ROOT, ".pages.resp"), "-w", "%{http_code}",
                   "-X", "POST", "-H", "Authorization: token " + tok,
                   "-H", "Accept: application/vnd.github+json",
                   "-H", "Content-Type: application/json",
                   "-d", "@" + tmp,
                   "https://api.github.com/repos/" + REPO + "/pages"], 30)
    print("      pages HTTP", out.strip())
    for p in (tmp, os.path.join(ROOT, ".pages.resp")):
        try: os.remove(p)
        except Exception: pass

    print("[4/4] verify ...")
    time.sleep(8)
    for u in ["https://easonliu666.github.io/tools/",
              "https://easonliu666.github.io/tools/index.html"]:
        code, _ = curl(["-o", "/dev/null", "-w", "%{http_code}", "-m", "20", u], 25)
        print(" ", code.strip(), u)
    print("DONE")


if __name__ == "__main__":
    main()
