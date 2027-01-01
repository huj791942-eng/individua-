#!/usr/bin/env python3
"""把 6.0 源码打成一个 zip，交给 Claude 接着修。只读项目，不改任何文件，不联网，只用 Python 自带的库（3.9 以上）。

  python3 pack_for_review.py --repo 项目目录 --base db9c3eb --out 输出目录 [--live 第8版的提交] [--evidence 目录] [--note 交接说明.txt] [--include "tests/data/*"]

包里有：base/（基准提交）、work/（现在的工作副本，含没提交的改动）、live/（线上版本，给了才有）、evidence/（给了才有）、清单.json。
默认不带：只收认得的代码和文本；密钥遮住；.env、数据库、文档、图片、大文件、数据目录里的内容都留在原处。
"""
import argparse, collections, datetime, fnmatch, hashlib, json, os, re, subprocess, sys, zipfile

CODE = {"js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx", "css", "scss", "py", "sh", "sql", "toml", "vue", "svelte", "prisma", "graphql"}
TEXT = {"json", "jsonc", "json5", "md", "txt", "html", "htm", "yml", "yaml", "lock", "svg", "xml", "ini", "cfg", "snap"}
NAMES = {"Dockerfile", "Makefile", "LICENSE", "Procfile", ".gitignore", ".npmrc", ".nvmrc", ".node-version", ".editorconfig", ".prettierrc", ".eslintrc", "_headers", "_redirects"}
SKIP_DIR = {".git", "node_modules", "dist", "build", "out", "coverage", ".next", ".open-next", ".wrangler", ".vercel", ".cache", ".turbo", "__pycache__", "venv", ".venv"}
# 这些目录里的代码照收，文字内容不收：可能是你的资料
PRIVATE_DIR = re.compile(r"^(data|datas|uploads?|private|secrets?|knowledge|knowledge[-_]?base|kb|vault|documents?|backups?|exports?|dumps?|snapshots?|logs?|runs?|memory|memories|journal)$|私|知识库|资料|备份|导出|日志|持仓", re.I)
SECRET_FILE = re.compile(r"(^|/)(\.env(\..+)?|\.dev\.vars(\..+)?|credentials?(\.\w+)?|id_(rsa|ed25519|ecdsa)|.+\.(pem|key|p12|pfx|keystore))$", re.I)
SAMPLE = re.compile(r"\.(example|sample|template)$", re.I)
MASK = "***HIDDEN***"
KNOWN = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)|\bsk-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}")
NAMED = re.compile(r"""((?:api[_-]?key|secret|token|passwd|password|credential|private[_-]?key|access[_-]?key|authorization)[\w-]*["']?\s*[:=]\s*)(["'`])((?:Bearer\s+)?[^"'`\s$<>{}()]{12,})\2""", re.I)
ENVLINE = re.compile(r"^(\s*(?:export\s+)?[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIALS?)[A-Z0-9_]*\s*=\s*)([^\s\"'#$<{][^\s#]{7,})", re.M)
URLPASS = re.compile(r"(\b[a-z][a-z0-9+.-]*://[^\s/:@\"']+:)([^\s/@\"'${}]{4,})(@)", re.I)


def looks_real(v):
    """占位符、变量名、纯单词不算密钥；有字母又有数字的长串才算。"""
    return not re.search(r"example|placeholder|your[-_]|xxxx|dummy|changeme|HIDDEN|process\.|import\.", v, re.I) and bool(re.search(r"\d", v)) and bool(re.search(r"[A-Za-z]", v))


def mask(s):
    """返回遮好的文本和命中的行号。行数不变，方便对照原文件。"""
    lines = set()

    def sub(pattern, group, check, text):
        def one(m):
            v = m.group(group)
            if MASK in v or not check(v):
                return m.group(0)
            lines.add(text.count("\n", 0, m.start(group)) + 1)
            i, j = m.start(group) - m.start(), m.end(group) - m.start()
            return m.group(0)[:i] + MASK + "\n" * v.count("\n") + m.group(0)[j:]
        return pattern.sub(one, text)

    always = lambda v: True
    out = sub(KNOWN, 0, always, s)
    out = sub(NAMED, 3, looks_real, out)
    out = sub(ENVLINE, 2, looks_real, out)
    return sub(URLPASS, 2, always, out), sorted(lines)


def why_not(path, size, chosen=False):
    parts, name = path.split("/"), path.split("/")[-1]
    ext = name.rsplit(".", 1)[-1].lower() if "." in name[1:] else ""
    if any(p in SKIP_DIR for p in parts[:-1]):
        return "依赖或构建产物"
    if SECRET_FILE.search(path) and not SAMPLE.search(name):
        return "密钥文件"
    if ext in CODE:
        return "太大" if size > 3_000_000 else None
    if not (ext in TEXT or name in NAMES or SAMPLE.search(name)):
        return "不是代码（文档、图片、数据库等）"
    if not chosen and any(PRIVATE_DIR.search(p) for p in parts[:-1]):
        return "数据或资料目录里的内容"
    return "太大" if size > (20_000_000 if chosen else 3_000_000) else None


def git(repo, *a, **k):
    r = subprocess.run(["git", "-C", repo, *a], stdout=subprocess.PIPE, stderr=subprocess.PIPE, **k)
    if r.returncode:
        raise SystemExit("git 出错：%s\n%s" % (" ".join(a), r.stderr.decode("utf8", "replace").strip()))
    return r.stdout


def commit_files(repo, sha):
    items = []
    for row in git(repo, "ls-tree", "-r", "-z", "-l", "--full-tree", sha).decode("utf8", "surrogateescape").split("\0"):
        if row:
            meta, path = row.split("\t", 1)
            mode, kind, blob, size = meta.split()
            if kind == "blob" and mode != "120000":
                items.append((path, int(size), blob))
    return [(p, n, lambda b=b: git(repo, "cat-file", "blob", b)) for p, n, b in items]


def work_files(repo):
    out = []
    for p in sorted(set(git(repo, "ls-files", "-z", "-co", "--exclude-standard").decode("utf8", "surrogateescape").split("\0"))):
        full = os.path.join(repo, p)
        if p and os.path.isfile(full) and not os.path.islink(full):
            out.append((p, os.path.getsize(full), lambda f=full: open(f, "rb").read()))
    return out


def dir_files(root):
    out = []
    for d, dirs, names in os.walk(root):
        dirs[:] = [x for x in dirs if x not in SKIP_DIR]
        for n in names:
            full = os.path.join(d, n)
            if not os.path.islink(full):
                out.append((os.path.relpath(full, root).replace(os.sep, "/"), os.path.getsize(full), lambda f=full: open(f, "rb").read()))
    return sorted(out, key=lambda x: x[0])


def main():
    ap = argparse.ArgumentParser(description="把 6.0 源码打包给 Claude")
    ap.add_argument("--repo", required=True); ap.add_argument("--base", default="db9c3eb"); ap.add_argument("--live"); ap.add_argument("--evidence"); ap.add_argument("--note"); ap.add_argument("--include", action="append", default=[], help="资料目录里确实是合成或公开样例的文件，按路径放行"); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    repo = os.path.realpath(git(a.repo, "rev-parse", "--show-toplevel").decode().strip()); outdir = os.path.realpath(os.path.expanduser(a.out))
    if outdir == repo or outdir.startswith(repo + os.sep):
        raise SystemExit("输出目录不能放在项目里面，换一个，比如桌面。")
    full = lambda c: git(repo, "rev-parse", "--verify", c + "^{commit}").decode().strip()
    base, live, head = full(a.base), full(a.live) if a.live else None, full("HEAD")
    os.makedirs(outdir, exist_ok=True)
    target = os.path.join(outdir, "衡研6.0源码包_%s.zip" % datetime.datetime.now().strftime("%Y%m%d_%H%M%S"))
    parts = [("base", commit_files(repo, base)), ("work", work_files(repo))]
    if live: parts.append(("live", commit_files(repo, live)))
    if a.evidence: parts.append(("evidence", dir_files(a.evidence)))
    left, masked, files, local = collections.Counter(), [], {}, []
    if os.path.exists(target): raise SystemExit("已经有同名的包了，过一秒再试：" + target)
    try:
        with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED) as z:
            def put(name, data):
                name = name.encode("utf8", "replace").decode("utf8"); files[name] = hashlib.sha256(data).hexdigest(); z.writestr(name, data)
            for part, items in parts:
                for path, size, read in items:
                    why = why_not(path, size, chosen=part == "evidence" or any(fnmatch.fnmatch(path, g) for g in a.include))
                    if not why:
                        raw = read()
                        try: text = raw.decode("utf8")
                        except UnicodeDecodeError: text, why = None, "不是文本"
                        if text is not None and "\0" in text: why = "不是文本"
                        if text is not None and path.lower().endswith(".sql") and len(re.findall(r"^\s*INSERT\s+INTO", text, re.I | re.M)) > 50: why = "数据库导出"
                    if why:
                        left["%s：%s" % (part, why)] += 1; local.append("%s/%s  %s" % (part, path, why)); continue
                    clean, lines = mask(text)
                    if lines: masked.append({"file": "%s/%s" % (part, path), "lines": lines})
                    put("%s/%s" % (part, path), clean.encode("utf8") if lines else raw)
            if a.note:
                put("交接说明.txt", mask(open(a.note, encoding="utf8").read())[0].encode("utf8"))
            z.writestr("清单.json", json.dumps({"contract": "hengyan.handoff/1", "base": base, "live": live, "head": head, "uncommitted": bool(git(repo, "status", "--porcelain").strip()),
                "log": git(repo, "log", "--format=%h %ad %s", "--date=short", "-40", head).decode("utf8", "replace").splitlines(), "base_in_head": subprocess.run(["git", "-C", repo, "merge-base", "--is-ancestor", base, head]).returncode == 0,
                "counts": {p: sum(1 for f in files if f.startswith(p + "/")) for p, _ in parts}, "left_out": dict(left), "masked": masked, "sha256": files}, ensure_ascii=False, indent=1))
        # 打完再从头查一遍：还能找到密钥就作废
        with zipfile.ZipFile(target) as z:
            again = [n for n in z.namelist() if n != "清单.json" and mask(z.read(n).decode("utf8"))[1]]
        if again: raise SystemExit("复查发现还有像密钥的内容，这个包作废：\n  " + "\n  ".join(again))
    except BaseException:
        if os.path.exists(target): os.remove(target)
        raise
    print("包：%s（%.1f MB）" % (target, os.path.getsize(target) / 1e6)); print("基准提交 %s；工作副本%s没提交的改动" % (base[:7], "有" if git(repo, "status", "--porcelain").strip() else "没有"))
    for p, _ in parts: print("  %s：%d 个文件" % (p, sum(1 for f in files if f.startswith(p + "/"))))
    print("遮住密钥 %d 个文件；没带 %d 个：" % (len(masked), sum(left.values())))
    for k, v in sorted(left.items()): print("  %s %d" % (k, v))
    for m in masked: print("  遮住 %s 第 %s 行" % (m["file"], "、".join(map(str, m["lines"]))))
    print("没带的文件名只显示在这里，不进包：")
    for x in [x for x in local if "依赖或构建产物" not in x][:60]: print("  " + x)


if __name__ == "__main__":
    main()
