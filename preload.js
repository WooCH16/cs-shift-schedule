/* 화면(JS)이 PC 안의 데이터 파일을 읽고 쓰는 통로. localStorage 와 같은 모양
   (getItem / setItem / removeItem) 이라 store.js 가 그대로 쓴다. */
const { contextBridge, ipcRenderer } = require("electron");

function check(r) {
  if (!r || !r.ok) throw new Error("데이터를 저장하지 못했어요: " + (r && r.error ? r.error : "알 수 없는 오류"));
}

contextBridge.exposeInMainWorld("desktopStorage", {
  getItem: key => ipcRenderer.sendSync("db:get", String(key)),
  setItem: (key, value) => check(ipcRenderer.sendSync("db:set", String(key), String(value))),
  removeItem: key => check(ipcRenderer.sendSync("db:remove", String(key))),
});

/* ── 맨 위 업데이트 알림 ── 어느 화면에서든 새 버전이 있으면 보인다 */
let bar = null;
function showUpdate(s) {
  const text = {
    available: `새 업데이트가 있습니다. (버전 ${s.version})`,
    downloading: `업데이트를 받는 중이에요… ${s.percent}%`,
    restarting: "업데이트하는 중이에요. 곧 다시 켜져요…",
    error: `업데이트하지 못했어요: ${s.message}`,
  }[s.status];
  if (!text) { if (bar) bar.remove(); bar = null; return; }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "update-bar";
    bar.setAttribute("role", "status");
    bar.style.cssText = "position:sticky;top:0;left:0;z-index:50;display:flex;align-items:center;justify-content:center;gap:14px;padding:9px 16px;background:#1f5fd6;color:#fff;font-size:14px;font-weight:700";
    const label = document.createElement("span"), btn = document.createElement("button");
    btn.type = "button";
    btn.style.cssText = "font:inherit;font-size:13px;border:none;border-radius:7px;padding:6px 16px;background:#fff;color:#1f5fd6;cursor:pointer";
    btn.addEventListener("click", () => ipcRenderer.send("update:install"));
    bar.append(label, btn);
    document.body.prepend(bar);
  }
  bar.firstChild.textContent = text;
  bar.lastChild.textContent = s.status === "error" ? "다시 시도" : "업데이트";
  bar.lastChild.hidden = s.status === "downloading" || s.status === "restarting";
}
ipcRenderer.on("update:state", (_e, s) => { if (document.body) showUpdate(s); });
window.addEventListener("DOMContentLoaded", async () => showUpdate(await ipcRenderer.invoke("update:get")));
