/* 윈도우용 프로그램 폴더 만들기: dist/CS근무표-win32-x64/CS근무표.exe */
const path = require("node:path");
const fs = require("node:fs");

(async () => {
  const { packager } = await import("@electron/packager");
  const root = path.join(__dirname, "..");
  let [out] = await packager({
    dir: root,
    out: process.env.CS_OUT || path.join(root, "dist"),
    name: "CS근무표",
    executableName: "CS근무표",
    platform: "win32",
    arch: "x64",
    overwrite: true,
    icon: path.join(root, "build", "icon.ico"),
    asar: true,
    prune: true,
    appCopyright: "CS근무표",
    win32metadata: { FileDescription: "CS근무표", ProductName: "CS근무표", CompanyName: "local" },
    // 넣을 것만 적는다 — 개인 데이터 파일이 섞여 들어갈 수 없게
    ignore: f => f !== "" && !/^\/(main\.js|preload\.js|updater\.js|package\.json|build|build\/icon\.png|app|app\/web|app\/web\/.*)$/.test(f),
  });
  // packager 가 한글 이름을 풀어쓴 자모(NFD)로 만들므로, 보통 한글(NFC)로 이름을 바꾼다
  for (const f of fs.readdirSync(out)) {
    if (f.normalize("NFC") !== f) fs.renameSync(path.join(out, f), path.join(out, f.normalize("NFC")));
  }
  if (out.normalize("NFC") !== out) {
    fs.rmSync(out.normalize("NFC"), { recursive: true, force: true });
    fs.renameSync(out, out.normalize("NFC"));
    out = out.normalize("NFC");
  }
  console.log("만들어진 폴더:", out);
})().catch(err => { console.error(err); process.exit(1); });
