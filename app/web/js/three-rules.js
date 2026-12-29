/* 직원 근무 '조건 설정' 창. open(조건, 이름들) → 저장하면 새 조건, 취소하면 null.
   조건의 뜻과 검사는 three-planner.js (defaultRules · ruleProblems) 에 있고, 여기는 칸을 그리고 읽기만 한다. */
window.ThreeRules = (function () {
  const T = window.ThreePlanner;
  const DAYS = [[1, "월"], [2, "화"], [3, "수"], [4, "목"], [5, "금"], [6, "토"], [0, "일"]];
  const KIND = ["Day", "Night", "Middle"];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const opts = (list, v) => list.map(([x, t]) => `<option value="${x}"${String(x) === String(v) ? " selected" : ""}>${esc(t)}</option>`).join("");
  const nums = (a, b, u = "") => Array.from({ length: b - a + 1 }, (_, i) => [a + i, a + i + u]);
  let dlg = null, names = [];

  function draw(R) {
    const who = names.map((n, p) => [p, n]), pick = (k, l, v, label) => `<select class="dlg-in" data-v="${k}" aria-label="${label}">${opts(l, v)}</select>`;
    const line = (k, on, html) => `<label class="c-line"><input type="checkbox" data-on="${k}"${on ? " checked" : ""}><span>${html}</span></label>`;
    const seat = (k, t, dflt) => line(k, R[k] >= 0, `${t} ${pick(k, who, R[k] >= 0 ? R[k] : dflt, t)}`);
    dlg.querySelector(".c-body").innerHTML =
      `<h3>요일별 인원</h3><table class="c-tbl"><tr><th></th>${DAYS.map(([g, t]) => `<th class="${g === 6 ? "sat" : g === 0 ? "sun" : ""}">${t}</th>`).join("")}</tr>` +
      [["D", "Day"], ["N", "Night"], ["M", "Middle"]].map(([f, t]) => `<tr><th>${t}</th>${DAYS.map(([g, d]) =>
        `<td><select class="dlg-in" data-g="${g}" data-f="${f}" aria-label="${d}요일 ${t} 인원">${opts(f === "M" ? [["auto", "자동"], ["all", "전원"], ...nums(0, 3, "명")] : nums(0, 3, "명"), R.need[g][f])}</select></td>`).join("")}</tr>`).join("") + `</table>` +
      `<h3>직원별 하는 근무</h3><table class="c-tbl c-who"><tr><th></th>${KIND.map(k => `<th>${k}</th>`).join("")}</tr>` +
      names.map((n, p) => `<tr><th>${esc(n)}</th>${KIND.map(k => `<td><input type="checkbox" data-p="${p}" data-k="${k}" aria-label="${esc(n)} ${k}"${R.no[p].includes(k) ? "" : " checked"}></td>`).join("")}</tr>`).join("") + `</table>` +
      `<h3>지킬 조건</h3><div class="c-lines">` +
      line("nd", R.nd, "Night 다음 날 Day 금지") +
      line("week", R.week, `한 주에 휴무 ${pick("weekOff", nums(1, 3, "일"), R.weekOff, "한 주 휴무")}`) +
      line("run", R.run, `연속 근무 최대 ${pick("runMax", nums(3, 6, "일"), R.runMax, "최대 연속 근무")}, 다 채우면 ${pick("runRest", nums(1, 2, "일"), R.runRest, "연속 근무 뒤 휴무")} 휴무`) +
      line("cap", R.cap, `한 달에 Day·Night 각각 최대 <input type="number" class="dlg-in" data-v="capMax" min="1" max="31" value="${R.capMax}" aria-label="Day·Night 최대 개수"> 개`) +
      seat("first", "매월 1일 Day", Math.min(2, names.length - 1)) + seat("last", "매월 말일 Night", 1) + seat("mid", "전원 근무일 Middle", 0) + `</div>`;
    sync();
  }
  /* 꺼 둔 조건의 숫자 칸은 못 누르게 */
  const sync = () => dlg.querySelectorAll(".c-line").forEach(l => l.querySelectorAll("[data-v]").forEach(x => { x.disabled = !l.querySelector("[data-on]").checked; }));
  function read() {
    const q = s => dlg.querySelector(s), on = k => q(`[data-on="${k}"]`).checked, v = k => Number(q(`[data-v="${k}"]`).value);
    const val = x => (/^\d+$/.test(x) ? Number(x) : x);
    return {
      need: Array.from({ length: 7 }, (_, g) => Object.fromEntries(["D", "N", "M"].map(f => [f, val(q(`[data-g="${g}"][data-f="${f}"]`).value)]))),
      no: names.map((_, p) => KIND.filter(k => !q(`[data-p="${p}"][data-k="${k}"]`).checked)),
      nd: on("nd"), week: on("week"), weekOff: v("weekOff"), run: on("run"), runMax: v("runMax"), runRest: v("runRest"), cap: on("cap"), capMax: v("capMax"),
      first: on("first") ? v("first") : -1, last: on("last") ? v("last") : -1, mid: on("mid") ? v("mid") : -1,
    };
  }
  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "ask-dlg t3-cond";
    dlg.innerHTML = `<form method="dialog" class="ask-form"><h2>조건 설정</h2><div class="c-body"></div><p class="t3-err" role="alert"></p>
      <div class="ask-foot"><button type="button" class="tool-btn c-reset">기본값으로</button><button type="submit" value="no" class="tool-btn" formnovalidate>취소</button><button type="button" class="primary-btn c-save">저장</button></div></form>`;
    document.body.appendChild(dlg);
    const err = dlg.querySelector(".t3-err");
    dlg.addEventListener("change", () => { err.textContent = ""; sync(); });
    dlg.querySelector(".c-reset").addEventListener("click", () => { err.textContent = ""; draw(T.defaultRules(names.length)); });
    dlg.querySelector(".c-save").addEventListener("click", () => {
      const R = read(), l = Number.isInteger(R.capMax) && R.capMax >= 1 && R.capMax <= 31 ? T.ruleProblems(R, names) : ["Day·Night 최대 개수는 1~31 사이로 적어 주세요"];
      if (l.length) { err.textContent = l.join("\n"); err.scrollIntoView({ block: "nearest" }); return; }
      dlg.result = R;
      dlg.close();
    });
    dlg.querySelector("form").addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.matches("input")) { ev.preventDefault(); dlg.querySelector(".c-save").click(); } });
  }
  function open(R, who) {
    if (!dlg) build();
    names = who;
    dlg.result = null;
    dlg.querySelector(".t3-err").textContent = "";
    draw(R);
    dlg.showModal();
    dlg.querySelector(".c-body").scrollTop = 0;
    return new Promise(done => dlg.addEventListener("close", () => done(dlg.result), { once: true }));
  }
  return { open };
})();
