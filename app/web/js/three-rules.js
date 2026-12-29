/* 직원 근무 '조건 설정' 창. open(조건, 이름들, 보이는 달) → 저장하면 { rules, offs:[지정 휴무로 더할 것] }, 취소하면 null.
   맨 위 입력창에 문장을 쓰면 알아들은 조건과 비슷한 조건을 보여 주고, '넣기'를 누르면 아래 칸이나 '추가한 조건'에 들어간다 (three-talk.js).
   조건의 뜻과 검사는 three-planner.js (defaultRules · ruleProblems) 에 있고, 여기는 칸을 그리고 읽기만 한다. */
window.ThreeRules = (function () {
  const T = window.ThreePlanner, K = window.ThreeTalk;
  const DAYS = [[1, "월"], [2, "화"], [3, "수"], [4, "목"], [5, "금"], [6, "토"], [0, "일"]];
  const KIND = ["Day", "Night", "Middle"];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const opts = (list, v) => list.map(([x, t]) => `<option value="${x}"${String(x) === String(v) ? " selected" : ""}>${esc(t)}</option>`).join("");
  const nums = (a, b, u = "") => Array.from({ length: b - a + 1 }, (_, i) => [a + i, a + i + u]);
  let dlg = null, names = [], ctx = {}, more = [], offs = [];

  function draw(R) {
    const who = names.map((n, p) => [p, n]), pick = (k, l, v, label) => `<select class="dlg-in" data-v="${k}" aria-label="${label}">${opts(l, v)}</select>`;
    const line = (k, on, html) => `<label class="c-line"><input type="checkbox" data-on="${k}"${on ? " checked" : ""}><span>${html}</span></label>`;
    const seat = (k, t, dflt) => line(k, R[k] >= 0, `${t} ${pick(k, who, R[k] >= 0 ? R[k] : dflt, t)}`);
    more = R.more;
    dlg.querySelector(".c-body").innerHTML = `<div class="c-more"></div>` +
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
    drawMore();
    sync();
  }
  /* 추가한 조건: 글을 누르면 입력창으로 돌아가 고칠 수 있고, ✕ 는 빼기 */
  function drawMore() {
    const l = [...more.map((m, i) => [T.moreText(m, names), `data-m="${i}"`]), ...offs.map((o, i) => [`${T.md(o.date)} ${names[o.who]} 휴무`, `data-o="${i}"`])];
    dlg.querySelector(".c-more").innerHTML = l.length ? `<h3>추가한 조건</h3><ul class="t3-chips">${l.map(([t, k]) => `<li><button type="button" class="c-edit" ${k} aria-label="${esc(t)} 고치기">${esc(t)}</button><button type="button" class="c-del" ${k} aria-label="${esc(t)} 빼기">✕</button></li>`).join("")}</ul>` : "";
  }
  /* 입력창: 쓰는 동안 알아들은 것과 비슷한 조건을 보여 준다 */
  const box = () => dlg.querySelector(".c-say");
  function hear(done = "") {
    const text = box().value, l = text.trim() ? K.parse(text, names, ctx) : [], at = l.find(x => !x.ops) || l[l.length - 1];
    dlg.piece = at ? at.src : "";                              // 추천은 못 알아들은 토막(없으면 마지막 토막)에 대한 것이고, 누르면 그 토막만 바뀐다
    dlg.querySelector(".c-hear").innerHTML = done ? `<li class="done">넣었어요: ${esc(done)}</li>` : l.map(x => (x.ops ? `<li>${esc(x.text)}</li>` : `<li class="bad">${esc(x.error)}</li>`)).join("");
    dlg.querySelector(".c-like").innerHTML = done || !dlg.asking ? "" : K.suggest(dlg.piece, names, ctx).map(s => `<button type="button" tabindex="-1">${esc(s)}</button>`).join("");
    dlg.querySelector(".c-add").disabled = !l.some(x => x.ops);
  }
  /* 알아들은 것을 칸에 넣는다. 못 알아들은 토막은 입력창에 남긴다 → 다 넣었으면 true */
  function add() {
    const l = K.parse(box().value, names, ctx), ok = l.filter(x => x.ops), left = l.filter(x => !x.ops);
    if (ok.length) {
      const ops = ok.flatMap(x => x.ops), top = dlg.querySelector(".c-body");
      offs = [...offs, ...ops.filter(o => o.t === "off").map(({ date, who }) => ({ date, who }))].filter((o, i, a) => a.findIndex(x => x.date === o.date && x.who === o.who) === i);
      draw(K.apply(read(), ops));
      top.scrollTop = 0;
      box().value = left.map(x => x.src).join(", ");
      dlg.querySelector(".t3-err").textContent = "";
    }
    hear(left.length ? "" : ok.map(x => x.text).join(", "));
    return !left.length;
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
      first: on("first") ? v("first") : -1, last: on("last") ? v("last") : -1, mid: on("mid") ? v("mid") : -1, more,
    };
  }
  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "ask-dlg t3-cond";
    dlg.innerHTML = `<form method="dialog" class="ask-form"><h2>조건 설정</h2>
      <div class="c-talk"><input type="text" class="dlg-in c-say" maxlength="200" autocomplete="off" spellcheck="false" aria-label="조건을 문장으로 입력"><button type="button" class="tool-btn c-add">넣기</button></div>
      <ul class="c-hear" aria-live="polite"></ul><div class="c-like"></div><div class="c-body"></div><p class="t3-err" role="alert"></p>
      <div class="ask-foot"><button type="button" class="tool-btn c-reset">기본값으로</button><button type="submit" value="no" class="tool-btn" formnovalidate>취소</button><button type="button" class="primary-btn c-save">저장</button></div></form>`;
    document.body.appendChild(dlg);
    const err = dlg.querySelector(".t3-err");
    dlg.addEventListener("close", () => { if (!dlg.open) dlg.finish(); });
    dlg.addEventListener("change", ev => { if (ev.target !== box()) { err.textContent = ""; sync(); } });
    dlg.querySelector(".c-reset").addEventListener("click", () => { err.textContent = ""; draw(T.defaultRules(names.length)); });
    box().addEventListener("input", () => { dlg.asking = true; hear(); });
    box().addEventListener("click", () => { dlg.asking = true; hear(); });
    dlg.querySelector(".c-add").addEventListener("click", () => { add(); box().focus(); });
    dlg.querySelector(".c-like").addEventListener("mousedown", ev => ev.preventDefault());        // 누르는 동안 입력창의 커서를 뺏지 않게
    dlg.querySelector(".c-like").addEventListener("click", ev => {
      if (!ev.target.matches("button")) return;
      const v = box().value, i = dlg.piece ? v.lastIndexOf(dlg.piece) : 0;
      box().value = v.slice(0, i) + ev.target.textContent + v.slice(i + dlg.piece.length);
      box().focus();
      hear();
    });
    dlg.querySelector(".c-body").addEventListener("click", ev => {
      const { m, o } = ev.target.dataset;
      if (!ev.target.matches(".c-edit, .c-del")) return;
      if (ev.target.matches(".c-edit")) { box().value = ev.target.textContent; box().focus(); }
      if (m !== undefined) more = more.filter((_, i) => i !== Number(m)); else offs = offs.filter((_, i) => i !== Number(o));
      drawMore();
      err.textContent = "";
      hear();
    });
    dlg.querySelector(".c-save").addEventListener("click", () => {
      if (box().value.trim() && !add()) { err.textContent = "입력창에 알아듣지 못한 말이 남아 있어요. 고치거나 지워 주세요"; return; }
      const R = read(), l = Number.isInteger(R.capMax) && R.capMax >= 1 && R.capMax <= 31 ? T.ruleProblems(R, names) : ["Day·Night 최대 개수는 1~31 사이로 적어 주세요"];
      if (l.length) { err.textContent = l.join("\n"); err.scrollIntoView({ block: "nearest" }); return; }
      dlg.result = { rules: R, offs };
      dlg.close();
      dlg.finish();                                            // close 신호는 창이 가려져 있으면 늦게 올 수 있어서 기다리지 않는다
    });
    dlg.querySelector("form").addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.matches("input")) { ev.preventDefault(); if (ev.isComposing) return; if (ev.target !== box()) dlg.querySelector(".c-save").click(); else if (box().value.trim()) add(); } });
  }
  function open(R, who, ym) {
    if (!dlg) build();
    names = who;
    ctx = { ym };
    offs = [];
    dlg.result = null;
    dlg.asking = false;
    box().value = "";
    box().placeholder = `예: ${names[1]} 화요일 휴무, 금요일 Night 2명`;
    dlg.querySelector(".t3-err").textContent = "";
    draw(R);
    hear();
    dlg.showModal();
    dlg.querySelector(".c-body").scrollTop = 0;
    return new Promise(done => { dlg.finish = () => done(dlg.result); });
  }
  return { open };
})();
