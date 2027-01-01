// 打包脚本：在假项目上真跑一遍，看密钥和私人内容会不会漏出去
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
const PY = process.env.PYTHON ?? "python3", SCRIPT = new URL("../handoff/pack_for_review.py", import.meta.url).pathname;
const j = (...x) => x.join(""); // 假密钥拼出来写，免得扫描器把这个文件当成泄露
const FAKE = { openai: j("sk-", "proj-Ab12Cd34Ef56Gh78Ij90"), gh: j("ghp", "_A1b2C3d4E5f6G7h8I9j0K1l2"), pw: "Tr0ub4dor3xyz", named: "9f8e7d6c5b4a39281706", env: "q1w2e3r4t5y6u7i8", old: "zx81cv92bn03mq14" };
function project() {
  const root = mkdtempSync(join(tmpdir(), "hy-pack-")), repo = join(root, "repo"), git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" }).trim();
  const put = (p, s) => { mkdirSync(dirname(join(repo, p)), { recursive: true }); writeFileSync(join(repo, p), s); };
  mkdirSync(repo); git("init", "-q");
  put("src/app.ts", `export const a = 1;\nconst apiKey = "${FAKE.old}";\n`); put("package.json", "{}"); git("add", "-A"); git("commit", "-qm", "第8版"); const live = git("rev-parse", "HEAD");
  put("src/app.ts", `export const a = 2;\nconst k = "${FAKE.openai}";\nconst db = "postgres://me:${FAKE.pw}@host/db";\nconst secretKey = process.env.SECRET_KEY;\nconst token = "placeholder-token-1";\n`);
  put("src/data/load.ts", `export const load = () => 1; // password: "${FAKE.named}"\n`); put("tests/data/ok.json", '{"合成":1}'); put("knowledge/我的笔记.md", "私人原文ABC"); put("持仓/now.json", '{"NVDA":"私人原文ABC"}');
  put("notes.pdf", "%PDF 私人原文ABC"); put("app.sqlite", "私人原文ABC"); put("dump.sql", "INSERT INTO t VALUES ('私人原文ABC');\n".repeat(60)); put("migrations/0001.sql", "CREATE TABLE grants(id TEXT);\nINSERT INTO v VALUES (1);\n");
  put(".env", `OPENAI_API_KEY=${FAKE.env}\n`); put(".env.example", `OPENAI_API_KEY=${FAKE.env}\nMODE=test\n`); put("certs/a.pem", "x"); git("add", "-A", "-f"); git("commit", "-qm", "6.0 候选"); const base = git("rev-parse", "HEAD");
  put("src/fix.ts", `// 没提交的修复\nexport const gh = "${FAKE.gh}";\nconst pem = \`-----BEGIN ${"PRIVATE"} KEY-----\nAAAA\nBBBB\n-----END ${"PRIVATE"} KEY-----\`;\nexport const last = 5;\n`); put(".gitignore", "ignored.ts\n"); put("ignored.ts", "私人原文ABC");
  return { root, repo, base, live, git, out: join(root, "out") };
}
const run = (p, ...a) => spawnSync(PY, [SCRIPT, "--repo", p.repo, "--base", p.base.slice(0, 7), "--out", p.out, ...a], { encoding: "utf8" });
const open = (p) => JSON.parse(execFileSync("python3", ["-c", "import sys,json,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({n:z.read(n).decode('utf8') for n in z.namelist()}))", join(p.out, readdirSync(p.out)[0])], { encoding: "utf8" }));

test("源码、没提交的修复、线上版本都在；密钥和私人内容一个都不漏；项目原封不动", () => {
  const p = project(); try {
    const note = join(p.root, "note.txt"), ev = join(p.root, "ev"); writeFileSync(note, `测试命令 npm test，密钥 ${FAKE.openai}`); mkdirSync(join(ev, "runs"), { recursive: true }); writeFileSync(join(ev, "runs/r1.json"), '{"request":"公开原句"}');
    const before = p.git("status", "--porcelain"), r = run(p, "--live", p.live, "--note", note, "--evidence", ev, "--include", "tests/data/*"); assert.equal(r.status, 0, r.stderr);
    const z = open(p), all = Object.values(z).join("\n"), m = JSON.parse(z["清单.json"]);
    for (const [k, v] of Object.entries(FAKE)) assert.ok(!all.includes(v), `漏了 ${k}`);
    assert.ok(!all.includes("私人原文ABC")); assert.ok(!all.includes("AAAA\nBBBB")); assert.ok(!/我的笔记|notes\.pdf|now\.json/.test(all), "没带的文件名也不能进包"); assert.ok(!Object.keys(z).some((n) => /(^|\/)\.env$|\.pem$|\.sqlite$|dump\.sql|ignored/.test(n)));
    for (const n of ["base/src/app.ts", "work/src/fix.ts", "live/src/app.ts", "base/migrations/0001.sql", "base/src/data/load.ts", "base/tests/data/ok.json", "base/.env.example", "evidence/runs/r1.json", "交接说明.txt"]) assert.ok(z[n], `缺 ${n}`);
    assert.ok(!z["base/src/fix.ts"]); assert.match(z["base/src/app.ts"], /process\.env\.SECRET_KEY/); assert.match(z["base/src/app.ts"], /placeholder-token-1/); assert.match(z["live/src/app.ts"], /a = 1/);
    assert.equal(z["work/src/fix.ts"].split("\n")[6], "export const last = 5;", "遮住以后行号不能变"); assert.equal(m.base, p.base); assert.equal(m.uncommitted, true); assert.ok(m.masked.some((x) => x.file === "base/src/app.ts" && x.lines.join() === "2,3"));
    assert.equal(p.git("status", "--porcelain"), before); assert.equal(p.git("rev-parse", "HEAD"), p.base); assert.match(r.stdout, /我的笔记/);
  } finally { rmSync(p.root, { recursive: true }); }
});
test("找不到基准提交、输出放进项目里：说清楚，不留半个包", () => {
  const p = project(); try {
    const a = spawnSync(PY, [SCRIPT, "--repo", p.repo, "--base", "db9c3eb", "--out", p.out], { encoding: "utf8" }); assert.notEqual(a.status, 0); assert.match(a.stderr, /db9c3eb/); assert.ok(!existsSync(p.out) || !readdirSync(p.out).length);
    const b = spawnSync(PY, [SCRIPT, "--repo", p.repo, "--base", p.base, "--out", join(p.repo, "x")], { encoding: "utf8" }); assert.notEqual(b.status, 0); assert.match(b.stderr, /不能放在项目里/);
  } finally { rmSync(p.root, { recursive: true }); }
});
