/* 한 파일 실행기 전체 과정: 별도 폴더(build/pack)에 프로그램을 만든 뒤 exe 하나(dist/CS근무표.exe)로 묶는다. */
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const root = path.join(__dirname, "..");
const pack = path.join(root, "build", "pack");
fs.rmSync(pack, { recursive: true, force: true });
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
const env = { ...process.env, CS_OUT: pack };
execFileSync(process.execPath, [path.join(__dirname, "build.js")], { env, stdio: "inherit" });
// 배포 파일에 이름이나 데이터가 섞였으면 여기서 멈춘다 (이름 목록이 있는 PC 에서만)
if (fs.existsSync(path.join(root, "..", "cs-shift-schedule-private", "names.txt"))) execFileSync(process.execPath, [path.join(__dirname, "check-private.js"), pack], { stdio: "inherit" });
execFileSync(process.execPath, [path.join(__dirname, "build-single.js")], { env, stdio: "inherit" });
fs.rmSync(pack, { recursive: true, force: true });
