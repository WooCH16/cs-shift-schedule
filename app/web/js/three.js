/* 직원 근무 만들기 화면 — 입력 → 만들기 → 보고(미리보기) → 승인하고 저장.
   저장 전에는 근무표가 바뀌지 않는다. 고칠 때는 바뀌는 날만 '기존 → 변경'으로 보여 준다.
   자리: A = 점장, B·C = MGR.
   저장본(DB 키 하나): { ym, names:[3], prev:{날짜:[3]}, fixed:{날짜:[3]}, offs:{ym:[{date,who}]}, months:{ym:{날짜:[3]}} }
     prev  = 저장된 달이 없는 전월 날짜에 손으로 넣은 근무
     relax = {ym:[조건]} 사용자가 그 달만 풀기로 고른 조건
     fixed = 이미 정해진 날 — 만들기를 눌러도 바뀌지 않는다 */
(function () {
  const T = window.ThreePlanner, DB = window.ScheduleStore.DB;
  const KEY = "cs-shift-schedule:three:v1";
  const ROLES = ["점장", "MGR", "MGR"];
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const RULES = names => [
    "일~금: 매일 Day 1명, Night 1명, X 1명",
    `토요일: 전원 근무 (${names[0]} Middle, ${names[1]}·${names[2]} Day·Night)`,
    "Night 다음 날 Day 금지 (전월 말일 → 1일 포함)",
    "주 5일: 월~일 한 주마다 1인당 휴무 정확히 2일",
    "연속 근무 최대 5일, 5일 연속 근무하면 바로 다음 2일 휴무",
    `매월 1일 ${names[2]} Day, 매월 말일 ${names[1]} Night`,
    "지정 휴무 준수",
    "한 달에 한 사람의 Day, Night는 각각 13개 이하",
    "전월·다음 달 날짜는 참고 표시(합계 제외), 주 5일은 해당 주 전체 기준",
  ];

  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const okRow = r => Array.isArray(r) && r.length === 3 && r.every(k => T.KINDS.includes(k));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* ── 저장본 ── */
  function load() {
    let s = {};
    try { s = JSON.parse(DB.getItem(KEY)) || {}; } catch (err) { console.warn("직원 근무 데이터를 읽지 못함:", err); }
    const now = new Date();
    const out = {
      ym: /^\d{4}-(0[1-9]|1[0-2])$/.test(s.ym) ? s.ym : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
      names: [0, 1, 2].map(i => String((s.names || [])[i] || "").trim() || "근무자 " + "ABC"[i]),
      prev: {}, fixed: {}, offs: {}, relax: {}, months: {},
    };
    for (const [d, r] of Object.entries(s.prev || {})) if (Array.isArray(r)) out.prev[d] = [0, 1, 2].map(i => (T.KINDS.includes(r[i]) ? r[i] : ""));
    for (const [d, r] of Object.entries(s.fixed || {})) if (okRow(r)) out.fixed[d] = r;
    for (const [m, l] of Object.entries(s.offs || {})) out.offs[m] = l.filter(o => o && T.monthDates(m).includes(o.date) && [0, 1, 2].includes(o.who));
    if (s.times) out.times = s.times;                      // 엑셀표의 출퇴근 시각 (staff-shifts.js 가 쓴다)
    for (const [m, l] of Object.entries(s.relax || {})) out.relax[m] = l.filter(k => T.RULE_NAMES[k]);
    for (const [m, days] of Object.entries(s.months || {})) if (T.monthDates(m).every(d => okRow(days[d]))) out.months[m] = days;
    return out;
  }
  let S = load();
  const save = () => { DB.setItem(KEY, JSON.stringify(S)); S = load(); };

  let draft = null;        // 승인 전 근무표 { 날짜:[3] }
  let seed = 1, asList = false, impossible = null, tip = null;

  const saved = () => S.months[S.ym] || null;
  const shown = () => draft || saved();
  const fromMonth = d => (S.months[d.slice(0, 7)] || {})[d];
  const known = d => fromMonth(d) || S.fixed[d] || null;                      // 저장했거나 이미 정해진 근무
  const at = d => known(d) || (okRow(S.prev[d]) ? S.prev[d] : null);     // 이번 달 밖 날짜의 근무
  const around = () => {
    const prev = {}, next = {}, last = T.monthDates(S.ym).pop();
    T.prev7(S.ym).forEach(d => { if (at(d)) prev[d] = at(d); });
    for (let i = 1; i <= 7; i++) { const d = T.addDays(last, i); if (known(d)) next[d] = known(d); }
    const fixed = Object.fromEntries(Object.entries(S.fixed).filter(([d]) => d.startsWith(S.ym)));
    return { prev, next, fixed };
  };
  const offs = () => S.offs[S.ym] || [];
  const relax = () => S.relax[S.ym] || [];
  const problems = days => T.check({ ym: S.ym, days, ...around(), offs: offs(), relax: relax(), names: S.names });
  const isNew = b => !b.known && !b.relaxed;      // 새로 어긴 것 (이미 정해진 날이나 풀어 준 조건은 아님)

  /* ── 입력 칸 ── */
  function renderInput() {
    const [y, m] = S.ym.split("-").map(Number);
    $("mo-label").textContent = `${y}년 ${m}월`;
    const ds = T.prev7(S.ym), cls = d => (T.wd(d) === 6 ? "sat" : T.wd(d) === 0 ? "sun" : "");
    const sel = (d, p) => {
      const v = (known(d) || S.prev[d] || [])[p] || "";
      return `<td><select class="dlg-in" data-d="${d}" data-p="${p}" aria-label="${T.md(d)} ${esc(S.names[p])}"${known(d) ? " disabled" : ""}>` +
        ["", ...T.KINDS].map(k => `<option${k === v ? " selected" : ""}>${k}</option>`).join("") + `</select></td>`;
    };
    $("prev").innerHTML =
      `<tr><th></th><th></th>${ds.map(d => `<th class="${cls(d)}">${T.md(d)} ${DOW[T.wd(d)]}</th>`).join("")}</tr>` +
      S.names.map((n, p) => `<tr><td class="role">${ROLES[p]}</td><td><input class="dlg-in" data-name="${p}" value="${esc(n)}" maxlength="12" aria-label="근무자 ${"ABC"[p]} 이름"></td>${ds.map(d => sel(d, p)).join("")}</tr>`).join("");
    $("off-date").innerHTML = T.monthDates(S.ym).filter(d => T.wd(d) !== 6).map(d => `<option value="${d}">${T.md(d)} (${DOW[T.wd(d)]})</option>`).join("");
    $("off-who").innerHTML = S.names.map((n, p) => `<option value="${p}">${esc(n)}</option>`).join("");
    $("offs").innerHTML = offs().map((o, i) => `<li>${T.md(o.date)} ${esc(S.names[o.who])}<button type="button" data-i="${i}" aria-label="빼기">✕</button></li>`).join("");
  }
  /* 이미 정해진 날 (한 달이 통째로 정해졌으면 보여 줄 필요 없음) */
  function renderFixed() {
    const ds = Object.keys(S.fixed).filter(d => d.startsWith(S.ym)).sort();
    $("fixed").innerHTML = ds.length && ds.length < T.monthDates(S.ym).length
      ? ds.map(d => `<li>${T.md(d)} 고정<button type="button" data-d="${d}" aria-label="고정 풀기">✕</button></li>`).join("") : "";
    $("fixed").innerHTML += relax().map(k => `<li>푼 조건: ${T.RULE_NAMES[k]}<button type="button" data-k="${k}" aria-label="다시 지키기">✕</button></li>`).join("");
  }
  $("fixed").addEventListener("click", ev => {
    const { d, k } = ev.target.dataset;
    if (!d && !k) return;
    if (d) delete S.fixed[d]; else S.relax[S.ym] = relax().filter(x => x !== k);
    save();
    impossible = null;
    render();
  });
  $("prev").addEventListener("change", ev => {
    const t = ev.target;
    if (t.dataset.name !== undefined) S.names[t.dataset.name] = t.value.trim();
    else {
      const r = S.prev[t.dataset.d] || ["", "", ""];
      r[t.dataset.p] = t.value;
      S.prev[t.dataset.d] = r;
    }
    save();
    impossible = null;
    if (t.dataset.name !== undefined) renderInput();   // 근무 칸은 다시 그리지 않아야 Tab 이동이 끊기지 않는다
    render();
  });
  const setOffs = l => { S.offs[S.ym] = l.sort((a, b) => (a.date < b.date ? -1 : 1)); save(); impossible = null; renderInput(); render(); };
  $("off-add").addEventListener("click", () => {
    const o = { date: $("off-date").value, who: Number($("off-who").value) };
    if (!offs().some(x => same(x, o))) setOffs([...offs(), o]);
    $("off-date").value = o.date;
  });
  $("offs").addEventListener("click", ev => {
    const i = ev.target.dataset.i;
    if (i !== undefined) setOffs(offs().filter((_, j) => j !== Number(i)));
  });

  /* ── 만들기 ── */
  function make(newSeed) {
    const empty = T.prev7(S.ym).filter(d => !at(d));
    if (empty.length) {
      toast(`전월 근무를 채워 주세요 (${empty.map(T.md).join(", ")})`);
      const el = [...$("prev").querySelectorAll("select")].find(x => !x.value);
      if (el) el.focus();
      return;
    }
    seed = newSeed;
    const btn = $("make-btn");
    btn.disabled = true;
    btn.textContent = "계산 중…";
    setTimeout(() => {      // '계산 중'이 먼저 보이게
      try {
        const r = T.plan({ ym: S.ym, ...around(), offs: offs(), relax: relax(), names: S.names, seed });
        tip = r.tip || null;
        impossible = r.impossible || null;
        draft = r.days || null;
      } catch (err) { toast("만들지 못했어요: " + err.message); console.error(err); }
      btn.disabled = false;
      render();
    }, 30);
  }
  /* 큰 버튼: 이 달이 아직 없으면 이 달, 있으면 그다음 비어 있는 달을 만든다 */
  const target = () => { let m = S.ym; while (S.months[m]) m = T.shiftMonth(m, 1); return m; };
  const monthNo = ym => Number(ym.slice(5));
  const newSeed = () => Math.floor(Math.random() * 1e9);
  $("make-btn").addEventListener("click", async () => {
    const m = target();
    if (m !== S.ym) { await goto(m); if (S.ym !== m) return; }
    make(newSeed());
  });
  $("remake-btn").addEventListener("click", () => make(newSeed()));

  /* ── 보고 ── */
  function diffRows() {
    const old = saved(), out = [];
    if (old && draft) for (const d of T.monthDates(S.ym)) draft[d].forEach((k, p) => { if (k !== old[d][p]) out.push([d, p, old[d][p], k]); });
    return out;
  }
  function renderReport() {
    const box = $("report"), days = shown();
    box.hidden = !draft && !impossible && !(days && problems(days).some(isNew));
    if (box.hidden) { box.innerHTML = ""; return; }
    if (impossible) {
      const { at: d, reasons, options } = impossible;
      box.innerHTML = `<div class="line"><span class="bad">조건을 모두 지키는 근무표가 없어요</span></div>` +
        `<ul>${reasons.map(t => `<li>부딪히는 조건: ${esc(t)}</li>`).join("")}` +
        (reasons.length ? "" : `<li>${d ? T.md(d) + "에서 더 넣을 수 있는 배치가 없음" : "맞는 배치가 없음"}</li>`) +
        (options.length ? options.map((o, i) => `<li>이렇게 하면 가능: ${esc(o.text)}${o.relax || o.off !== undefined ? ` <button type="button" class="tool-btn" data-opt="${i}">이렇게 만들기</button>` : ""}</li>`).join("") : "<li>조건을 하나만 풀어서는 안 돼요. 지정 휴무나 전월 근무를 확인해 주세요</li>") + `</ul>`;
      return;
    }
    const all = problems(days), bad = all.filter(isNew), old = all.filter(b => !isNew(b)), st = T.stats({ ym: S.ym, days, ...around() }), diff = diffRows();
    const each = f => S.names.map((n, p) => `${esc(n)} ${f(st[p])}`).join(" · ");
    box.innerHTML = `<div class="line">` +
      (bad.length ? `<span class="bad">조건을 어긴 곳 ${bad.length}</span>` : `<span class="good">${relax().length ? "푼 조건 말고는 모두 지킴" : "조건 모두 지킴"}</span>`) +
      `<span>5일 연속 근무: ${st.some(x => x.run5) ? each(x => x.run5 + "번") : "없음"}</span>` +
      `<span>Day·Night 차이: ${each(x => Math.abs(x.Day - x.Night) + "개")}</span>` +
      `<span>이틀 이상 이어진 휴무: ${each(x => `${x.pair}/${x.X}일`)}</span>` +
      (draft ? `<span class="acts"><button type="button" class="tool-btn" id="drop-btn">취소</button><button type="button" class="tool-btn" id="again-btn">다시 만들기</button><button type="button" class="primary-btn" id="ok-btn">승인하고 저장</button></span>` : "") +
      `</div>` + (all.length ? `<ul>${bad.map(b => `<li class="bad">${esc(b.text)}</li>`).join("")}${old.map(b => `<li>${b.known ? "이미 정해진 근무라 그대로 둠" : "이번 달만 푼 조건"}: ${esc(b.text)}</li>`).join("")}</ul>` : "") +
      (draft && tip ? `<ul><li>5일 연속이 이미 정해진 근무에서 이어져 반복돼요. '${esc(T.RULE_NAMES[tip])}'를 이번 달만 하루로 줄이면 없앨 수 있어요 <button type="button" class="tool-btn" data-relax="${tip}">줄이고 만들기</button></li></ul>` : "") +
      (draft && saved() ? (diff.length
        ? `<div class="t3-diff-box"><table class="t3-diff"><tr><th>날짜</th><th>근무자</th><th>기존 → 변경</th></tr>${diff.map(([d, p, a, b]) => `<tr><td>${T.md(d)} (${DOW[T.wd(d)]})</td><td>${esc(S.names[p])}</td><td>${a} → <b>${b}</b></td></tr>`).join("")}</table></div>`
        : `<ul><li>저장된 근무표와 같아요</li></ul>`) : "");
  }
  $("report").addEventListener("click", async ev => {
    const id = ev.target.id, opt = ev.target.dataset.opt !== undefined ? impossible.options[ev.target.dataset.opt] : null;
    const free = ev.target.dataset.relax || (opt && opt.relax);
    if (free) { S.relax[S.ym] = [...new Set([...relax(), free])]; save(); make(newSeed()); }
    else if (opt && opt.off !== undefined) { setOffs(offs().filter((_, i) => i !== opt.off)); make(newSeed()); }
    else if (id === "drop-btn") { draft = null; render(); }
    else if (id === "again-btn") make(seed + 1);
    else if (id === "ok-btn") {
      const bad = problems(draft).filter(isNew);
      if (bad.length && !(await ask(`조건을 어긴 곳이 ${bad.length}곳 있어요. 그래도 저장할까요?\n${bad.slice(0, 6).map(b => "• " + b.text).join("\n")}`, { ok: "저장", danger: true }))) return;
      const want = clone(draft);
      for (const d of Object.keys(S.fixed)) if (want[d]) S.fixed[d] = want[d];     // 고정된 날을 손으로 고쳤으면 고친 값으로
      try { S.months[S.ym] = want; save(); } catch (err) { S = load(); toast(err.message); return; }
      // 저장한 것을 다시 읽어 확인
      const back = saved(), good = back && T.monthDates(S.ym).every(d => same(back[d], want[d]));
      if (!good) { toast("저장한 내용이 달라요. 다시 저장해 주세요"); return; }
      draft = null;
      renderInput();
      render();
      const left = problems(back).filter(isNew).length;
      toast(left ? `저장했어요 · 조건을 어긴 곳 ${left}` : `저장하고 다시 읽어 확인했어요 · ${relax().length ? "푼 조건 말고는" : "조건"} 모두 지킴`);
    }
  });

  /* ── 캘린더 / 근무표 ── */
  function render() {
    renderReport();
    renderFixed();
    $("make-btn").textContent = `${monthNo(target())}월 근무 만들기`;
    $("remake-btn").hidden = !saved();
    $("remake-btn").textContent = `${monthNo(S.ym)}월 다시 만들기`;
    const days = shown(), view = $("view");
    $("view-btn").textContent = asList ? "캘린더" : "근무표";
    $("view-btn").setAttribute("aria-pressed", String(asList));
    $("dl-btn").disabled = !saved() || !!draft;     // 승인한 근무표만 내려받는다
    if (!days) { view.innerHTML = impossible ? "" : `<p class="t3-none">아직 만든 근무표가 없어요.</p>`; return; }
    const bad = new Set();
    problems(days).filter(isNew).forEach(b => (b.who === null ? [0, 1, 2] : [b.who]).forEach(p => bad.add(b.date + p)));
    const chg = new Set(diffRows().map(([d, p]) => d + p));
    const cell = (d, p) => {
      const k = days[d][p];
      return `<td class="k-${k}${bad.has(d + p) ? " viol" : chg.has(d + p) ? " chg" : ""}"><select class="t3-sel" data-d="${d}" data-p="${p}" aria-label="${T.md(d)} ${esc(S.names[p])}">` +
        T.KINDS.map(x => `<option${x === k ? " selected" : ""}>${x}</option>`).join("") + `</select></td>`;
    };
    view.innerHTML = asList ? listHtml(days, cell) : calHtml(days, cell);
  }
  function calHtml(days, cell) {
    const [y, m] = S.ym.split("-").map(Number), wcls = i => (i === 5 ? "sat" : i === 6 ? "sun" : "");
    const st = T.stats({ ym: S.ym, days });
    const row = (label, k, cls) => `<tr><td class="${cls}">${label}</td>${st.map(x => `<td>${x[k]}</td>`).join("")}</tr>`;
    return `<div class="t3-title">${y}년 ${m}월 근무 캘린더</div>` +
      `<div class="t3-legend"><span>범례</span>${T.KINDS.map(k => `<span class="k-${k}">${k}</span>`).join("")}</div>` +
      `<table class="t3-cal"><colgroup><col style="width:64px"><col style="width:80px">${"<col style=\"width:72px\">".repeat(7)}</colgroup>` +
      `<thead><tr><th>주차</th><th>근무자</th>${"월화수목금토일".split("").map((t, i) => `<th class="${wcls(i)}">${t}</th>`).join("")}</tr></thead>` +
      T.weeksOf(S.ym).map((week, w) => {
        const out = d => !d.startsWith(S.ym);
        return `<tbody><tr class="date"><td class="wk" rowspan="4">${w + 1}주차</td><td>날짜</td>${week.map((d, i) => `<td class="${wcls(i)}${out(d) ? " out" : ""}">${T.md(d)}</td>`).join("")}</tr>` +
          S.names.map((n, p) => `<tr><td>${esc(n)}</td>${week.map(d => {
            if (!out(d)) return cell(d, p);
            const r = at(d);
            return r ? `<td class="out k-${r[p]}">${r[p]}</td>` : `<td class="empty"></td>`;
          }).join("")}</tr>`).join("") + `</tbody>`;
      }).join("") + `</table>` +
      `<div class="t3-below"><table class="t3-sum"><thead><tr><th>구분</th>${S.names.map(n => `<th>${esc(n)}</th>`).join("")}</tr></thead><tbody>` +
      row("Day", "Day", "k-Day") + row("Night", "Night", "k-Night") + row("Middle", "Middle", "k-Middle") + row("X (휴무)", "X", "") + row("총 근무일", "work", "") +
      `</tbody></table><div class="t3-rules"><h2>근무 규칙</h2><ul>${RULES(S.names).map(t => `<li>${esc(t)}</li>`).join("")}</ul></div></div>`;
  }
  function listHtml(days, cell) {
    const ds = T.monthDates(S.ym), weeks = T.weeksOf(S.ym);
    return `<table class="t3-list"><colgroup>${[64, 64, 96, 96, 96, 64, 64].map(w => `<col style="width:${w}px">`).join("")}</colgroup>` +
      `<thead><tr><th>날짜</th><th>요일</th>${S.names.map(n => `<th>${esc(n)}</th>`).join("")}<th>주차</th><th>점검</th></tr></thead><tbody>` +
      ds.map(d => {
        const r = days[d], y = days[T.addDays(d, -1)] || at(T.addDays(d, -1)), n = k => r.filter(x => x === k).length;
        const ok = n("Day") === 1 && n("Night") === 1 && !r.some((k, p) => k === "Day" && y && y[p] === "Night");
        return `<tr><td>${T.md(d)}</td><td>${DOW[T.wd(d)]}</td>${[0, 1, 2].map(p => cell(d, p)).join("")}<td>${weeks.findIndex(w => w.includes(d)) + 1}</td><td class="${ok ? "" : "ng"}">${ok ? "OK" : "확인"}</td></tr>`;
      }).join("") + `</tbody></table>`;
  }
  $("view").addEventListener("change", ev => {
    const { d, p } = ev.target.dataset;
    if (!d) return;
    draft = clone(shown());
    draft[d][p] = ev.target.value;
    if (saved() && !diffRows().length) draft = null;      // 원래대로 돌아옴
    render();
    const el = $("view").querySelector(`[data-d="${d}"][data-p="${p}"]`);
    if (el) el.focus();
  });
  $("view-btn").addEventListener("click", () => { asList = !asList; render(); });

  /* ── 달 넘기기 · 나가기 ── */
  const leaveOk = async () => !draft || ask("승인하지 않은 근무표가 있어요. 버릴까요?", { ok: "버리기", danger: true });
  async function goto(ym) {
    if (!(await leaveOk())) return;
    draft = null;
    impossible = null;
    S.ym = ym;
    save();
    renderInput();
    render();
  }
  $("mo-prev").addEventListener("click", () => goto(T.shiftMonth(S.ym, -1)));
  $("mo-next").addEventListener("click", () => goto(T.shiftMonth(S.ym, 1)));
  $("home").addEventListener("click", async ev => {
    if (!draft) return;
    ev.preventDefault();
    if (await leaveOk()) location.href = ev.target.href;
  });

  $("dl-btn").addEventListener("click", async () => {
    try { await window.ThreeExcel.download(model()); }
    catch (err) { await ask("엑셀 파일을 만들지 못했습니다.\n" + err.message, { cancel: null }); }
  });
  const model = () => ({ ym: S.ym, names: S.names, days: saved(), at, rules: RULES(S.names) });

  /* ── 양식 붙여넣기: [입력] 부분을 읽어 칸을 채운다 ── */
  const WORD = { day: "Day", d: "Day", "오픈": "Day", night: "Night", n: "Night", "마감": "Night", middle: "Middle", m: "Middle", "미들": "Middle", x: "X", "휴무": "X", "휴": "X" };
  function parseForm(text) {
    const err = [], ym = /대상\s*월\s*[:：]\s*(\d{4})\s*년\s*(\d{1,2})\s*월/.exec(text);
    if (!ym || ym[2] < 1 || ym[2] > 12) return { err: ["대상 월을 찾지 못했어요 (예: 대상 월: 2027년 2월)"] };
    const out = { ym: `${ym[1]}-${ym[2].padStart(2, "0")}`, prev: {}, offs: [], names: null };
    const nm = /근무자\s*[:：]\s*(.+)/.exec(text);
    if (nm) {
      const l = nm[1].split(/[,，、]/).map(t => t.trim()).filter(Boolean);
      l.length === 3 ? (out.names = l) : err.push(`근무자는 3명이어야 해요 (찾은 사람 ${l.length}명)`);
    }
    const want = T.prev7(out.ym);
    for (const m of text.matchAll(/^[ \t\-•*]*(\d{1,2})\/(\d{1,2})[ \t]*(?:\(([일월화수목금토])\))?[ \t]*[:：]?[ \t]*([^\s\/]+)[ \t]*\/[ \t]*([^\s\/]+)[ \t]*\/[ \t]*([^\s\/]+)/gm)) {
      const d = want.find(x => T.md(x) === `${Number(m[1])}/${Number(m[2])}`), row = [m[4], m[5], m[6]].map(w => WORD[w.toLowerCase()]);
      if (!d) { err.push(`${m[1]}/${m[2]} 은 전월 마지막 7일이 아니에요`); continue; }
      if (m[3] && m[3] !== DOW[T.wd(d)]) err.push(`${T.md(d)} 은 ${DOW[T.wd(d)]}요일이에요 (적힌 요일: ${m[3]})`);
      if (row.some(k => !k)) err.push(`${T.md(d)} 근무를 읽지 못했어요: ${m[4]} / ${m[5]} / ${m[6]}`); else out.prev[d] = row;
    }
    const miss = want.filter(d => !out.prev[d] && !known(d));
    if (miss.length) err.push(`전월 근무가 빠졌어요: ${miss.map(T.md).join(", ")}`);
    const off = /지정\s*휴무\s*[:：]\s*(.*)/.exec(text), names = out.names || S.names;
    const list = off ? off[1].replace(/\(\s*예.*?\)/g, "").trim() : "";
    if (list && !/^없음/.test(list)) for (const t of list.split(/[,，、;]/).map(x => x.trim()).filter(Boolean)) {
      const m = /(\d{1,2})\/(\d{1,2})/.exec(t), rest = t.replace(/\d{1,2}\/\d{1,2}(\(.\))?/, "").replace(/휴무/, "").trim();
      const d = m && T.monthDates(out.ym).find(x => T.md(x) === `${Number(m[1])}/${Number(m[2])}`);
      let who = names.indexOf(rest);
      if (who < 0) who = ["A", "B", "C"].indexOf(rest.toUpperCase());
      if (!d || who < 0) err.push(`지정 휴무를 읽지 못했어요: ${t}`); else out.offs.push({ date: d, who });
    }
    return { ...out, err };
  }
  $("paste-btn").addEventListener("click", () => { $("paste-err").textContent = ""; $("paste-dlg").showModal(); $("paste-text").focus(); });
  $("paste-ok").addEventListener("click", async () => {
    const r = parseForm($("paste-text").value);
    if (r.err.length) { $("paste-err").textContent = r.err.join("\n"); return; }
    $("paste-dlg").close();
    if (!(await leaveOk())) return;
    draft = null;
    impossible = null;
    S.ym = r.ym;
    if (r.names && !r.names.every((n, i) => n === "근무자 " + "ABC"[i])) S.names = r.names;   // 양식의 '근무자 A' 는 자리 이름일 뿐
    Object.assign(S.prev, r.prev);
    S.offs[r.ym] = r.offs;
    save();
    $("paste-text").value = "";
    renderInput();
    render();
    toast(`${Number(r.ym.slice(5))}월 양식을 채웠어요`);
  });

  let toastTimer = 0;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
  }
  window.addEventListener("storage", () => { if (draft) return; S = load(); renderInput(); render(); });
  window.ThreePage = { model, parseForm };
  renderInput();
  render();
})();
