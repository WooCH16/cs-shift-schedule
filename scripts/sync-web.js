/* 화면 파일을 app/web 으로 복사한다.
   화면 원본 폴더의 위치는 저장소 밖(../cs-shift-schedule-private/web-source.txt)이나 환경변수 CS_WEB_SRC 에 적는다.
   적힌 곳이 없으면 저장소의 app/web 을 그대로 쓴다. */
const fs = require("node:fs");
const path = require("node:path");

const NOTE = path.join(__dirname, "..", "..", "cs-shift-schedule-private", "web-source.txt");
const SRC = process.env.CS_WEB_SRC || (fs.existsSync(NOTE) ? fs.readFileSync(NOTE, "utf8").trim() : "");
if (!SRC) { console.log("화면 원본 폴더가 따로 없어 app/web 을 그대로 씀"); process.exit(0); }
const DEST = path.join(__dirname, "..", "app", "web");
const TAKE = ["index.html", "make.html", "schedule.html", "staff.html", "three.html", "css", "js", "vendor"];

fs.rmSync(DEST, { recursive: true, force: true });
fs.mkdirSync(DEST, { recursive: true });
for (const name of TAKE) fs.cpSync(path.join(SRC, name), path.join(DEST, name), { recursive: true });

// 남은 외부 주소가 있으면 멈춘다 (vendor 안의 라이선스 문구는 제외)
const bad = [];
(function scan(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (f.name !== "vendor") scan(p); continue; }
    if (!/\.(html|js|css)$/.test(f.name)) continue;
    const m = fs.readFileSync(p, "utf8").match(/(src|href)\s*=\s*["']https?:\/\/[^"']+|https?:\/\/cdn[^"'\s)]*/g);
    if (m) bad.push(`${path.relative(DEST, p)}: ${m.join(", ")}`);
  }
})(DEST);
if (bad.length) { console.error("외부 주소가 남아 있어요:\n" + bad.join("\n")); process.exit(1); }
console.log("화면 파일 복사 완료:", DEST);
