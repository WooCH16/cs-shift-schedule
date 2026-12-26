/* 개인정보 검사 — 올리려는 파일에 사람 이름 등이 하나라도 있으면 실패한다.
   찾을 말 목록은 저장소 밖(../cs-shift-schedule-private/names.txt)에만 둔다. 목록이 없으면 검사할 수 없으니 실패로 본다.
   node scripts/check-private.js [더 볼 파일이나 폴더…]   (저장소에 올라갈 파일은 항상 본다) */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const list = path.join(root, "..", "cs-shift-schedule-private", "names.txt");
if (!fs.existsSync(list)) { console.error("이름 목록이 없어 검사할 수 없어요:", list); process.exit(1); }
const words = fs.readFileSync(list, "utf8").split(/\r?\n/).map(t => t.trim()).filter(Boolean);
if (words.length < 5) { console.error("이름 목록이 너무 짧아요"); process.exit(1); }
const needles = words.flatMap(w => ["NFC", "NFD"].flatMap(f => ["utf8", "utf16le"].map(e => [w, Buffer.from(w.normalize(f), e)]))
  .concat([[w, Buffer.from(JSON.stringify(w).slice(1, -1).replace(/[^\x00-\x7f]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")))]]));

const walk = p => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap(f => walk(path.join(p, f))) : [p]);
let files = [];
try { files = execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean).map(f => path.join(root, f)).filter(f => fs.existsSync(f)); }
catch { console.error("git 저장소가 아니에요"); process.exit(1); }
const repoCount = files.length;
for (const extra of process.argv.slice(2)) files.push(...walk(path.resolve(extra)));

const JSON_OK = ["package.json", "package-lock.json", "latest.json", "vk_swiftshader_icd.json"];   // 이것 말고 다른 json 은 데이터로 본다
const bad = [];
for (const f of files) {
  const rel = path.relative(root, f), buf = fs.readFileSync(f);
  if (/처음데이터|근무데이터|근무표데이터/.test(path.basename(f).normalize("NFC")) || /\.(xlsx|pdf|jpg)$/i.test(f) || (/\.json$/i.test(f) && !JSON_OK.includes(path.basename(f)))) bad.push(`${rel}: 데이터 파일은 올릴 수 없음`);
  for (const [w, n] of needles) if (buf.includes(n) || rel.normalize("NFC").includes(w)) { bad.push(`${rel}: 목록의 ${words.indexOf(w) + 1}번째 말`); break; }
}
if (bad.length) { console.error(`개인정보가 있어서 멈춤 (${bad.length}개 파일)\n` + bad.join("\n")); process.exit(1); }
console.log(`개인정보 검사 통과: 저장소 파일 ${repoCount}개 + 빌드 파일 ${files.length - repoCount}개, 찾은 말 ${words.length}가지 중 0`);
