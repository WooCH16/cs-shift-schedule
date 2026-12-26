/* 업데이트 — GitHub 릴리즈의 새 버전을 알려 주고, 누르면 받아서 바꿔 끼운다.
   - 이 프로그램에서 인터넷을 쓰는 곳은 여기뿐이고, 정해진 GitHub 주소에서 '받기'만 한다. 근무 데이터는 보내지 않는다.
   - 바꾸는 것은 실행 파일(exe)뿐이다. 근무자·근무·직원 데이터는 %APPDATA% 에 따로 있어서 그대로 쓴다.
   - 받은 파일은 크기와 SHA-256 이 릴리즈 정보(latest.json)와 같을 때만 쓴다. */
const { app, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { spawn } = require("node:child_process");

const REPO = "https://github.com/WooCH16/cs-shift-schedule";
const HOSTS = ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"];
const EVERY = 6 * 60 * 60 * 1000;

/* 시험용: 이 PC 안의 주소(127.0.0.1)만 허용한다 */
const TEST = (() => { try { const u = new URL(process.env.CS_UPDATE_URL); return u.hostname === "127.0.0.1" ? u.href.replace(/\/?$/, "/") : null; } catch { return null; } })();
const manifestUrl = () => (TEST ? TEST + "latest.json" : `${REPO}/releases/latest/download/latest.json`);
const fileUrl = m => (TEST ? TEST + m.file : `${REPO}/releases/download/v${m.version}/${m.file}`);

let state = { status: "none", current: app.getVersion() }, manifest = null, notify = () => {}, beforeInstall = () => {};
const set = s => { state = { current: app.getVersion(), ...s }; notify(state); };
const launcher = () => (process.env.CS_LAUNCHER && fs.existsSync(process.env.CS_LAUNCHER) ? process.env.CS_LAUNCHER : null);

const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

/* 정해진 주소로만 간다. 다른 곳으로 넘기면(redirect) 멈춘다. idle 동안 아무것도 안 오면 끊는다.
   내장 fetch 는 큰 파일을 받는 중에 서버가 연결을 먼저 닫으면 프로그램째 죽는 문제가 있어(undici assert) 쓰지 않는다 */
async function get(url, idle) {
  for (let i = 0; i < 6; i++) {
    const u = new URL(url);
    if (TEST ? u.hostname !== "127.0.0.1" : u.protocol !== "https:" || !HOSTS.includes(u.hostname)) throw new Error("허용되지 않은 주소");
    const r = await new Promise((resolve, reject) => {
      const req = (u.protocol === "https:" ? https : http).get(u, { headers: { "User-Agent": "CS-Schedule-Updater" } }, resolve);
      req.setTimeout(idle, () => req.destroy(new Error("인터넷이 끊겼어요")));
      req.on("error", reject);
    });
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); url = new URL(r.headers.location, u).href; continue; }
    if (r.statusCode !== 200) { r.resume(); throw new Error("서버 응답 " + r.statusCode); }
    return r;
  }
  throw new Error("주소가 계속 바뀜");
}
async function getJson(url) {
  let text = "";
  for await (const chunk of (await get(url, 20000)).setEncoding("utf8")) {
    text += chunk;
    if (text.length > 10000) throw new Error("릴리즈 정보가 너무 큼");
  }
  return JSON.parse(text);
}

async function check() {
  if (["downloading", "restarting"].includes(state.status)) return state;
  try {
    const m = await getJson(manifestUrl());
    if (!/^\d+\.\d+\.\d+$/.test(m.version) || !/^[\w.-]+\.exe$/.test(m.file) || !/^[0-9a-f]{64}$/.test(m.sha256) || !(m.size > 0 && m.size < 1e9)) throw new Error("릴리즈 정보가 이상함");
    manifest = m;
    set(newer(m.version, app.getVersion()) ? { status: "available", version: m.version } : { status: "latest" });
  } catch (err) {
    console.warn("업데이트 확인 실패:", err.message);     // 인터넷이 없어도 프로그램은 그대로 쓴다
    if (state.status !== "available") set({ status: "offline" });
  }
  return state;
}

async function download(m, to) {
  let got = 0, shown = 0;
  const hash = crypto.createHash("sha256");
  const count = new Transform({
    transform(chunk, _enc, done) {
      got += chunk.length;
      if (got > m.size) return done(new Error("파일 크기가 다름"));
      hash.update(chunk);
      const p = Math.floor(got / m.size * 100);
      if (p !== shown) { shown = p; set({ status: "downloading", version: m.version, percent: p }); }
      done(null, chunk);
    },
  });
  await pipeline(await get(fileUrl(m), 60000), count, fs.createWriteStream(to));
  if (got !== m.size || hash.digest("hex") !== m.sha256) throw new Error("받은 파일이 원본과 다름");
}

async function install() {
  if (state.status === "downloading" || state.status === "restarting" || !manifest || !newer(manifest.version, app.getVersion())) return;
  const m = manifest, exe = launcher();
  if (!exe) { shell.openExternal(`${REPO}/releases/latest`); return; }   // 한 파일 실행기로 켠 것이 아니면 받는 곳을 연다
  const fresh = exe + ".new", old = exe + ".old";
  try {
    set({ status: "downloading", version: m.version, percent: 0 });
    await download(m, fresh);
    set({ status: "restarting", version: m.version });
    beforeInstall(m.version);                              // 데이터 백업
    fs.rmSync(old, { force: true });
    fs.renameSync(exe, old);
    try { fs.renameSync(fresh, exe); } catch (err) { fs.renameSync(old, exe); throw err; }
    app.releaseSingleInstanceLock();
    const env = { ...process.env };
    delete env.CS_LAUNCHER;
    delete env.CS_SEED_DIR;
    const child = spawn(exe, [], { detached: true, stdio: "ignore", cwd: path.dirname(exe), env });
    child.once("error", err => {
      try { fs.rmSync(exe, { force: true }); fs.renameSync(old, exe); } catch {}
      set({ status: "error", version: m.version, message: err.message });
    });
    child.once("spawn", () => { child.unref(); app.quit(); });
  } catch (err) {
    fs.rmSync(fresh, { force: true });
    const why = ["EACCES", "EPERM", "EROFS"].includes(err.code) ? "이 폴더에 쓸 수 없어요. 프로그램을 다른 폴더로 옮겨 주세요" : ["ENOTFOUND", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ERR_STREAM_PREMATURE_CLOSE"].includes(err.code) ? "인터넷이 끊겼어요" : err.message;
    set({ status: "error", version: m.version, message: why });
  }
}

function start({ send, backup }) {
  notify = send;
  beforeInstall = backup;
  if (launcher()) try { fs.rmSync(launcher() + ".old", { force: true }); fs.rmSync(launcher() + ".new", { force: true }); } catch {}
  ipcMain.handle("update:get", () => state);
  ipcMain.on("update:install", () => install());
  setTimeout(check, 1500);
  setInterval(check, EVERY);
}
module.exports = { start, check };
