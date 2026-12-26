/* CS근무표 — 윈도우 프로그램 (Electron)
   - 화면은 app/web 안의 HTML·JS·CSS 를 그대로 쓴다 (npm run sync 로 원본 폴더에서 복사).
   - 데이터(DB)는 이 PC 의 %APPDATA%\CS근무표\근무표데이터.json 한 파일에만 저장한다.
   - 화면에서 인터넷으로 나가는 요청은 모두 막는다 (http·https·ws·ftp 등). 막힌 요청은 blocked.log 에 남긴다.
   - 새 버전 확인과 내려받기만 updater.js 가 GitHub 에서 한다. 데이터는 보내지 않는다. */
const { app, BrowserWindow, Menu, ipcMain, session, shell, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const updater = require("./updater");

const WEB_DIR = path.join(__dirname, "app", "web");
const START_PAGE = path.join(WEB_DIR, "index.html");

/* ── 인터넷 연결 끄기 (Chromium 의 배경 통신까지) ──
   프로그램이 뜨기 전에 네트워크 층에서 막는다:
   - 모든 주소 이름 찾기(DNS)를 '없음'으로 → 어떤 서버 이름도 접속 불가
   - 모든 연결을 이 PC 의 닫힌 포트(127.0.0.1:9)로 보내는 프록시 → IP 로 직접 가는 것도 불가
   (맞춤법 사전 자동 내려받기처럼 화면 밖에서 일어나는 요청까지 막힌다) */
const SWITCHES = [
  ["host-resolver-rules", "MAP * ~NOTFOUND"],
  ["proxy-server", "http://127.0.0.1:9"],
  ["proxy-bypass-list", "<-loopback>"],
  ["disable-background-networking"], ["disable-component-update"], ["disable-domain-reliability"],
  ["no-pings"], ["dns-prefetch-disable"],
  ["disable-features", "AutofillServerCommunication,MediaRouter,OptimizationHints,SpellcheckService"],
];
for (const [k, v] of SWITCHES) v === undefined ? app.commandLine.appendSwitch(k) : app.commandLine.appendSwitch(k, v);

/* 데이터 폴더를 바꿔 쓰고 싶을 때 (시험용·휴대용): 환경변수 CS_DATA_DIR */
if (process.env.CS_DATA_DIR) app.setPath("userData", path.resolve(process.env.CS_DATA_DIR));

/* ── 프로그램은 하나만 ── (두 개가 동시에 같은 파일을 쓰지 않게) */
if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

/* ── 로컬 파일 DB ──
   { "키": "문자열 값" } 모양의 JSON 한 파일. 쓸 때는 임시 파일에 쓴 뒤 바꿔 끼워서 깨지지 않게 한다. */
const dataDir = () => app.getPath("userData");
const dbFile = () => path.join(dataDir(), "근무표데이터.json");
const backupDir = () => path.join(dataDir(), "자동백업");
const KEEP_BACKUPS = 30;
let db = {};

function writeAtomic(file, text) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, file);
}
function saveDb() { writeAtomic(dbFile(), JSON.stringify(db)); }

/* 실행 파일 옆에 '처음데이터.json'(근무자 관리 → 백업 내보내기 파일)이 있으면, DB 에 아직 없는 것만 채운다.
   이미 쓰던 근무자·근무·직원 근무가 있으면 절대 덮지 않는다 */
function firstRunImport() {
  const candidates = [
    ...(process.env.CS_SEED_DIR ? [path.join(process.env.CS_SEED_DIR, "처음데이터.json")] : []),   // 한 파일 실행기 옆
    path.join(path.dirname(process.execPath), "처음데이터.json"),                                     // 폴더판 옆
  ];
  for (const f of candidates) {
    try {
      if (!fs.existsSync(f)) continue;
      const text = fs.readFileSync(f, "utf8");
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.employees)) continue;
      const { three, ...main } = parsed;                      // 백업 파일에는 직원 근무표가 함께 들어 있다
      const has = k => Object.prototype.hasOwnProperty.call(db, k), before = Object.keys(db).length;
      if (!has("cs-shift-schedule:data:v1")) db["cs-shift-schedule:data:v1"] = JSON.stringify(main);
      if (three && !has("cs-shift-schedule:three:v1")) db["cs-shift-schedule:three:v1"] = JSON.stringify(three);
      let added = Object.keys(db).length !== before;
      if (three && three.times) {                              // 직원 출퇴근 시각만 나중에 더해진 파일: 없을 때만 넣는다
        const mine = JSON.parse(db["cs-shift-schedule:three:v1"]);
        if (!mine.times) { db["cs-shift-schedule:three:v1"] = JSON.stringify({ ...mine, times: three.times }); added = true; }
      }
      if (!added) return null;
      return f;
    } catch (err) { console.error("처음데이터 읽기 실패:", f, err); }
  }
  return null;
}

function openDb() {
  fs.mkdirSync(dataDir(), { recursive: true });
  if (fs.existsSync(dbFile())) {
    try { db = JSON.parse(fs.readFileSync(dbFile(), "utf8")) || {}; }
    catch (err) {
      // 파일이 깨졌으면 지우지 않고 옆에 남겨 두고 새로 시작한다
      const broken = dbFile().replace(/\.json$/, `.깨짐-${Date.now()}.json`);
      fs.renameSync(dbFile(), broken);
      dialog.showErrorBox("데이터 파일을 읽지 못했어요", `깨진 파일은 ${broken} 로 옮겨 두었어요.\n자동백업 폴더에서 이전 데이터를 불러올 수 있어요.`);
      db = {};
    }
  }
  if (fs.existsSync(dbFile())) dailyBackup();            // 무엇이든 채우기 전에 먼저 백업
  const from = firstRunImport();
  if (from || !fs.existsSync(dbFile())) saveDb();
  if (from) console.log("처음데이터를 불러옴:", from);
  dailyBackup();
}

/* 하루 한 번, 켤 때 DB 파일을 자동백업 폴더에 복사 (최근 30개만 남김) */
function dailyBackup() {
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const target = path.join(backupDir(), `근무표데이터-${day}.json`);
    if (!fs.existsSync(target)) fs.copyFileSync(dbFile(), target);
    const old = fs.readdirSync(backupDir()).filter(f => /^근무표데이터-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    old.slice(0, Math.max(0, old.length - KEEP_BACKUPS)).forEach(f => fs.unlinkSync(path.join(backupDir(), f)));
  } catch (err) { console.error("자동백업 실패:", err); }
}

ipcMain.on("db:get", (ev, key) => { ev.returnValue = Object.prototype.hasOwnProperty.call(db, key) ? db[key] : null; });
ipcMain.on("db:set", (ev, key, value) => {
  const before = db[key];
  db[key] = String(value);
  try { saveDb(); ev.returnValue = { ok: true }; }
  catch (err) { if (before === undefined) delete db[key]; else db[key] = before; ev.returnValue = { ok: false, error: err.message }; }
});
ipcMain.on("db:remove", (ev, key) => {
  const before = db[key];
  delete db[key];
  try { saveDb(); ev.returnValue = { ok: true }; }
  catch (err) { if (before !== undefined) db[key] = before; ev.returnValue = { ok: false, error: err.message }; }
});

/* 업데이트 직전의 데이터를 따로 남긴다 */
function backupBeforeUpdate(version) {
  fs.mkdirSync(backupDir(), { recursive: true });
  if (fs.existsSync(dbFile())) fs.copyFileSync(dbFile(), path.join(backupDir(), `업데이트전-${app.getVersion()}에서-${version}.json`));
}

/* ── 바깥으로 나가는 요청 막기 ── */
const ALLOWED = /^(file|blob|data|devtools|chrome-extension|chrome):/i;
function blockNetwork(ses) {
  ses.webRequest.onBeforeRequest((details, cb) => {
    if (ALLOWED.test(details.url)) return cb({});
    try { fs.appendFileSync(path.join(dataDir(), "blocked.log"), `${new Date().toISOString()} ${details.url}\n`); } catch {}
    cb({ cancel: true });
  });
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));      // 위치·카메라·알림 등 모두 거절
  ses.setSpellCheckerEnabled(false);                                    // 맞춤법 사전 내려받기 방지
  try { ses.setSpellCheckerLanguages([]); } catch {}
  try { ses.setSpellCheckerDictionaryDownloadURL("http://127.0.0.1:9/"); } catch {}
  ses.setProxy({ proxyRules: "http://127.0.0.1:9", proxyBypassRules: "<-loopback>" });
  ses.on("will-download", (_e, item) => {                               // 엑셀·백업 파일 저장: 저장 위치를 묻는다
    item.setSaveDialogOptions({ title: "파일 저장", defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
  });
}

app.on("web-contents-created", (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (ev, url) => {
    let ok = false;
    try { const u = new URL(url); ok = u.protocol === "file:" && path.resolve(decodeURIComponent(u.pathname.replace(/^\/([A-Za-z]:)/, "$1"))).startsWith(WEB_DIR); }
    catch {}
    if (!ok) ev.preventDefault();
  });
});

function buildMenu() {
  return Menu.buildFromTemplate([
    { label: "파일", submenu: [
      { label: "처음 화면", accelerator: "Alt+Home", click: () => win && win.loadFile(START_PAGE) },
      { label: "데이터 폴더 열기", click: () => shell.openPath(dataDir()) },
      { type: "separator" },
      { label: "업데이트 확인", click: async () => {
        const s = await updater.check();
        if (s.status === "latest" || s.status === "offline") dialog.showMessageBox(win, { message: s.status === "latest" ? `최신 버전이에요 (${app.getVersion()})` : "업데이트를 확인하지 못했어요. 인터넷 연결을 확인해 주세요.", buttons: ["확인"] });
      } },
      { label: `버전 ${app.getVersion()}`, enabled: false },
      { type: "separator" },
      { label: "끝내기", role: "quit" },
    ] },
    { label: "편집", submenu: [
      { label: "실행 취소", role: "undo" }, { label: "다시 실행", role: "redo" }, { type: "separator" },
      { label: "잘라내기", role: "cut" }, { label: "복사", role: "copy" }, { label: "붙여넣기", role: "paste" }, { label: "모두 선택", role: "selectAll" },
    ] },
    { label: "보기", submenu: [
      { label: "뒤로", accelerator: "Alt+Left", click: () => win && win.webContents.navigationHistory.canGoBack() && win.webContents.navigationHistory.goBack() },
      { label: "새로고침", role: "reload" },
      { type: "separator" },
      { label: "크게", role: "zoomIn" }, { label: "작게", role: "zoomOut" }, { label: "원래 크기", role: "resetZoom" },
      { type: "separator" },
      { label: "전체 화면", role: "togglefullscreen" },
      { label: "개발자 도구", role: "toggleDevTools" },
    ] },
  ]);
}

app.whenReady().then(() => {
  openDb();
  blockNetwork(session.defaultSession);
  Menu.setApplicationMenu(buildMenu());
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600,
    title: "CS근무표",
    icon: path.join(__dirname, "build", "icon.png"),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.loadFile(START_PAGE);
  updater.start({ send: s => { if (win && !win.isDestroyed()) win.webContents.send("update:state", s); }, backup: backupBeforeUpdate });
});

app.on("window-all-closed", () => app.quit());
