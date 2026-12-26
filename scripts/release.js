/* 새 버전 올리기:  npm run release -- 1.1.1 "바뀐 내용"
   버전 바꾸기 → 빌드 → 개인정보 검사 → 커밋·태그 → GitHub 릴리즈(exe + latest.json).
   올라가면 쓰는 사람들 화면 맨 위에 '새 업데이트가 있습니다'가 뜬다. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { cwd: root, stdio: "inherit", ...o });
const read = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: "utf8" }).trim();
const die = t => { console.error(t); process.exit(1); };

const [version, notes] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || "") || !notes) die('쓰는 법: npm run release -- 1.1.1 "바뀐 내용"');
if (read("git", ["tag", "-l", "v" + version])) die(`v${version} 은 이미 있어요`);
const pkgFile = path.join(root, "package.json"), pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
const n = v => v.split(".").map(Number).reduce((a, x) => a * 1000 + x, 0);
if (read("git", ["tag", "-l"]) && n(version) <= n(pkg.version)) die(`지금 버전(${pkg.version})보다 높아야 해요`);

pkg.version = version;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
run(process.execPath, ["scripts/sync-web.js"]);
run(process.execPath, ["scripts/single.js"]);

// GitHub 는 한글 파일 이름을 바꿔 버려서 영문 이름으로 올린다. 업데이트할 때는 쓰던 이름 그대로 바뀐다
const up = path.join(root, "build", "release");
fs.rmSync(up, { recursive: true, force: true });
fs.mkdirSync(up, { recursive: true });
const exe = path.join(up, "CS-Schedule.exe"), manifest = path.join(up, "latest.json");
fs.copyFileSync(path.join(root, "dist", "CS근무표.exe"), exe);
const buf = fs.readFileSync(exe);
fs.writeFileSync(manifest, JSON.stringify({ version, file: "CS-Schedule.exe", size: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") }, null, 2));
run(process.execPath, ["scripts/check-private.js", up]);

run("git", ["add", "-A"]);
if (read("git", ["status", "--porcelain"])) run("git", ["commit", "-m", `v${version}: ${notes}`, ...(process.env.CS_COMMIT_TRAILER ? ["-m", process.env.CS_COMMIT_TRAILER] : [])]);
run("git", ["tag", "v" + version]);
run("git", ["push", "origin", "HEAD", "v" + version]);
// 파일을 다 올린 뒤에 공개한다 (올리는 중에 업데이트가 뜨지 않게)
run("gh", ["release", "create", "v" + version, exe, manifest, "--title", "v" + version, "--notes", notes, "--draft"]);
run("gh", ["release", "edit", "v" + version, "--draft=false", "--latest"]);
fs.rmSync(up, { recursive: true, force: true });
console.log(`v${version} 을 올렸어요`);
