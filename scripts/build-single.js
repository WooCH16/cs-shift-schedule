/* 한 파일짜리 실행기 만들기: dist/CS근무표.exe
   dist/CS근무표-win32-x64 폴더(npm run build 결과)를 zip 으로 묶어 C# 실행기 안에 넣는다.
   윈도우에 기본으로 있는 csc.exe(.NET Framework 4)와 PowerShell 만 쓴다 — 내려받는 것 없음. */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const appDir = path.join(process.env.CS_OUT || path.join(root, "dist"), "CS근무표-win32-x64");
const work = path.join(root, "build", "single-work");
const zip = path.join(work, "app.zip");
const src = path.join(work, "launcher.cs");
const outTmp = path.join(work, "launcher.exe");
const out = path.join(root, "dist", "CS근무표.exe");
const csc = path.join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");

if (!fs.existsSync(path.join(appDir, "CS근무표.exe"))) { console.error("먼저 npm run build 를 하세요:", appDir); process.exit(1); }
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

// 1) 프로그램 폴더 → zip (.NET ZipFile: 한글 파일 이름은 UTF-8 로 기록)
execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
  "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:CS_SRC, $env:CS_ZIP, [IO.Compression.CompressionLevel]::Optimal, $false)"],
  { env: { ...process.env, CS_SRC: appDir, CS_ZIP: zip }, stdio: "inherit" });

// 2) 빌드 번호를 넣은 실행기 소스
const d = new Date(), p2 = n => String(n).padStart(2, "0");
const build = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
fs.writeFileSync(src, "\uFEFF" + fs.readFileSync(path.join(__dirname, "launcher.cs"), "utf8").replace("__BUILD__", build), "utf8");

// 3) 컴파일 (zip 은 리소스로, 아이콘은 exe 아이콘으로)
execFileSync(csc, ["/nologo", "/target:winexe", "/optimize+", "/codepage:65001", `/out:${outTmp}`,
  `/win32icon:${path.join(root, "build", "icon.ico")}`, `/resource:${zip},app.zip`,
  "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll",
  src], { stdio: "inherit" });

fs.copyFileSync(outTmp, out);
fs.rmSync(work, { recursive: true, force: true });
console.log(`만들어진 파일: ${out} (${(fs.statSync(out).size / 1048576).toFixed(0)}MB, 빌드 ${build})`);
