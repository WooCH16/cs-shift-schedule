/* 근무 만들기 — 1주일 또는 1달 근무를 근무자 상세 정보(가능 시간대·불가능 날짜·근무 한도)에 맞춰 자동으로 짠다.
   평일·주말마다 정한 오픈/마감 출근 시간과 인원이 매일 되풀이되는 기준이다.
   만든 결과는 미리 보기로만 보여 주고, '근무표에 적용'을 눌러야 그 기간 근무만 바뀐다 (적용 전 상태는 따로 보관). */
(function () {
  const Store = window.ScheduleStore;
  const P = window.ShiftPlanner;
  const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
  const BACKUP_KEY = "cs-shift-schedule:before-make:v1";

  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const md = date => { const [, m, d] = date.split("-").map(Number); return `${m}/${d}`; };
  const fmtH = h => (Number.isInteger(h) ? h : h.toFixed(1)) + "시간";

  let data = Store.load();
  let plan = clone(data.plan);   // 화면에서 고치는 출근 시간·인원
  let result = null;   // { mode, dates, shifts, unfilled, hours, shortfalls, total }
  let seed = 1;

  const dates = () => data.days.map(d => d.date);
  const iso = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  const addDays = (date, n) => { const [y, m, d] = date.split("-").map(Number); return iso(new Date(y, m - 1, d + n)); };

  /* 만들 기간: 주(월요일 시작)와 달 */
  let weekStart = Store.mondayOf(data.week.start);
  let month = (() => { const [y, m, d] = addDays(weekStart, 3).split("-").map(Number); return { y, m }; })();
  const monthDates = ({ y, m }) => Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => iso(new Date(y, m - 1, i + 1)));
  const rangeOf = mode => mode === "week" ? Store.weekDates(weekStart) : monthDates(month);
  const periodName = mode => mode === "week"
    ? `${Store.autoLabel(weekStart)} (${md(weekStart)}~${md(addDays(weekStart, 6))})`
    : `${month.y}년 ${month.m}월`;
  function renderPeriods() {
    $("wk-label").textContent = periodName("week");
    $("mo-label").textContent = periodName("month");
  }

  /* "9" → "9:00", "930" → "9:30" */
  function tidyTime(text) {
    let t = String(text ?? "").trim().replace(/[.;\s]/g, ":").replace(/시$/, "");
    if (t === "") return "";
    if (/^\d{1,2}$/.test(t)) t = t + ":00";
    else if (/^\d{3,4}$/.test(t)) t = t.slice(0, -2) + ":" + t.slice(-2);
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    return m ? `${Number(m[1])}:${m[2]}` : t;
  }
  // 출근 시간: 7시간 뒤 퇴근이 30:00(다음 날 6시) 안이어야
  const startOk = t => { const m = P.parseTime(t); return m !== null && m + 7 * 60 <= 30 * 60; };
  const countOk = v => /^\d+$/.test(String(v).trim()) && Number(v) <= 50;

  /* ── 출근 시간 · 인원 (평일 / 주말) ── */
  const setTbl = $("sh-set");
  function renderSet() {
    for (const row of setTbl.tBodies[0].rows) {
      const p = plan[row.dataset.k];
      for (const inp of row.querySelectorAll("input")) {
        if (document.activeElement !== inp) inp.value = p[inp.dataset.f];
        inp.classList.toggle("bad", !(inp.matches(".t") ? startOk(p[inp.dataset.f]) : countOk(p[inp.dataset.f])));
      }
    }
    renderMax();
  }

  /* ── 요일별 하루 최대 인원 (비우면 제한 없음) ── */
  const maxTbl = $("sh-max");
  const isWe = wd => wd === 0 || wd === 6;
  const needOf = wd => { const p = plan[isWe(wd) ? "weekend" : "weekday"]; return (Number(p.openCount) || 0) + (Number(p.closeCount) || 0); };
  const maxVal = wd => (plan.max && plan.max[wd] != null && String(plan.max[wd]).trim() !== "" ? String(plan.max[wd]).trim() : "");
  const maxOk = wd => maxVal(wd) === "" || (countOk(maxVal(wd)) && Number(maxVal(wd)) >= needOf(wd));
  function renderMax() {
    for (const inp of maxTbl.querySelectorAll("input")) {
      const wd = Number(inp.dataset.wd);
      if (document.activeElement !== inp) inp.value = maxVal(wd);
      inp.classList.toggle("bad", !maxOk(wd));
      inp.title = maxOk(wd) ? "" : `오픈+마감 인원(${needOf(wd)}명)보다 작을 수 없어요`;
    }
  }
  maxTbl.addEventListener("change", ev => {
    const inp = ev.target;
    if (!inp.matches("input")) return;
    plan.max = plan.max || {};
    plan.max[inp.dataset.wd] = inp.value.trim() === "" ? null : inp.value.trim();
    if (allOk()) { data.plan = Store.normalizePlan(plan); data = Store.save(data); }
    renderSet();
    staleResult();
  });
  setTbl.addEventListener("change", ev => {
    const inp = ev.target;
    if (!inp.matches("input")) return;
    const p = plan[inp.closest("tr").dataset.k];
    p[inp.dataset.f] = inp.matches(".t") ? tidyTime(inp.value) : inp.value.trim();
    inp.value = p[inp.dataset.f];
    // 모두 올바를 때만 저장 (틀린 값은 빨갛게 남겨 둔다)
    if (allOk()) { data.plan = Store.normalizePlan(plan); data = Store.save(data); }
    renderSet();
    staleResult();
  });
  const allOk = () => ["weekday", "weekend"].every(k =>
    startOk(plan[k].open) && startOk(plan[k].close) && countOk(plan[k].openCount) && countOk(plan[k].closeCount)) &&
    [0, 1, 2, 3, 4, 5, 6].every(maxOk);

  /* ── 만들기 ── */
  function staleResult() {
    if (!result) return;
    result = null;
    $("result").hidden = true;
  }

  function make(mode, newSeed) {
    if (!allOk()) {
      toast("빨간 칸을 고쳐 주세요 (출근 시간은 예: 8:00, 인원은 0~50, 최대 인원은 오픈+마감 인원 이상)");
      document.querySelector("#sh-set input.bad, #sh-max input.bad").focus();
      return;
    }
    if (!data.employees.length) { toast("근무자가 없어요. 근무자 관리에서 먼저 추가해 주세요"); return; }
    seed = newSeed;
    const ds = rangeOf(mode);
    const planObj = Store.normalizePlan(plan);
    const inRange = new Set(ds);
    // 달의 앞뒤에 걸친 주는 주 전체(월~일)로 짠다 — 달 밖 날짜는 계산에만 쓰고 적용하지 않는다.
    // (그 날짜에 이미 근무가 있으면 그 근무를 그대로 두고 계산에 넣는다)
    // 이렇게 해야 12/28~31(월~목)처럼 잘린 주에 그 주 근무일이 평일로 몰리지 않는다.
    const weekAll = [...new Set(ds.map(P.weekOf))].flatMap(m => Store.weekDates(m));
    const hasShift = d => data.employees.some(e => e.shifts[d]);
    const planDates = weekAll.filter(d => inRange.has(d) || !hasShift(d));
    const planSet = new Set(planDates);
    const slots = P.slotsOf(planObj, planDates);
    if (!slots.length) { toast("인원이 모두 0명이에요"); return; }
    // 계산에 넣는 기존 근무: 같은 주의 남은 날 + 바로 앞날·뒷날 ('마감 다음 날 오픈 금지'를 경계에서도 지킨다)
    const touched = new Set([...weekAll, P.addDays(weekAll[0], -1), P.addDays(weekAll[weekAll.length - 1], 1)]);
    const fixed = Object.fromEntries(data.employees.map(e => [e.id,
      Object.fromEntries(Object.entries(e.shifts).filter(([d]) => touched.has(d) && !planSet.has(d)))]));
    const r = P.plan({ employees: data.employees, slots, dates: planDates, fixed, seed, planObj });
    // 보여 주고 적용하는 것은 만드는 기간(ds) 안만
    const shifts = Object.fromEntries(Object.entries(r.shifts).map(([id, sh]) => [id, Object.fromEntries(Object.entries(sh).filter(([d]) => inRange.has(d)))]));
    result = {
      ...r, mode, dates: ds, shifts,
      total: slots.filter(s => inRange.has(s.date)).length,
      unfilled: r.unfilled.filter(u => inRange.has(u.date)),
      gaps: r.gaps.filter(g => inRange.has(g.date)),
      mids: r.extraDates.filter(d => inRange.has(d)).length,
      hours: Object.fromEntries(Object.entries(shifts).map(([id, sh]) => [id, Object.values(sh).reduce((a, x) => a + P.hoursOf(x), 0)])),
    };
    renderResult();
  }

  /* 요일별 하루 인원 (1달이면 평균) — "월 5 · 화 4 · … · 토 11 · 일 9" */
  function perWeekday(r) {
    const sum = {}, cnt = {};
    for (const d of r.dates) {
      const wd = P.wdOf(d), n = Object.values(r.shifts).filter(sh => sh[d]).length;
      sum[wd] = (sum[wd] || 0) + n; cnt[wd] = (cnt[wd] || 0) + 1;
    }
    return [1, 2, 3, 4, 5, 6, 0].filter(wd => cnt[wd]).map(wd => {
      const v = sum[wd] / cnt[wd], cap = plan.max && plan.max[wd] != null && plan.max[wd] !== "" ? `/${plan.max[wd]}` : "";
      return `${WEEKDAYS[wd]} ${Number.isInteger(v) ? v : v.toFixed(1)}${cap}`;
    }).join(" · ");
  }

  function renderResult() {
    const r = result;
    const filled = r.total - r.unfilled.length;
    $("summary").innerHTML =
      `<b>${esc(periodName(r.mode))} · 필요 ${r.total}칸 중 ${filled}칸 채움</b>` +
      (r.unfilled.length ? `<span class="bad">못 채운 칸 ${r.unfilled.length}</span>` : `<span class="good">모두 채움</span>`) +
      (r.mids ? `<span class="mk-mid">주 근무일 채우려고 미들 ${r.mids}번 넣음</span>` : "") +
      (r.gaps.length ? `<span class="bad">아무도 없는 시간 ${r.gaps.length}곳</span>` : "") +
      (r.forced.length ? `<span class="warn">조건 밖으로 넣음 ${r.forced.length}번 (주황 칸)</span>` : "") +
      (r.shortfalls.length ? `<span class="warn">주 근무일 못 채움 ${r.shortfalls.length}건</span>` : "") +
      `<span class="mk-days">하루 인원 ${perWeekday(r)}</span>`;

    const issues = $("issues");
    issues.textContent = "";
    r.unfilled.forEach(u => {
      const li = document.createElement("li");
      li.className = "bad";
      li.textContent = `${md(u.date)} (${WEEKDAYS[P.wdOf(u.date)]}) ${u.kind === "open" ? "오픈" : "마감"} ${u.in} 출근${u.who === "top10" ? " (순번 10번 안)" : ""} — ${u.why}`;
      issues.appendChild(li);
    });
    r.gaps.forEach(g => {
      const li = document.createElement("li");
      li.className = "bad";
      li.textContent = `${md(g.date)} (${WEEKDAYS[P.wdOf(g.date)]}) ${g.from}~${g.to} 아무도 근무하지 않음 — 더 넣을 사람이 없음 (주 근무일을 다 씀)`;
      issues.appendChild(li);
    });
    r.forced.forEach(f => {
      const li = document.createElement("li");
      li.className = "forced";
      li.textContent = `${f.name} — ${md(f.date)} (${WEEKDAYS[P.wdOf(f.date)]}) ${f.shift.in}~${f.shift.out}: 가능 시간대·불가 요일 밖이지만 주 근무일을 채우려고 넣음`;
      issues.appendChild(li);
    });
    const forcedSet = new Set(r.forced.map(f => f.id + "|" + f.date));
    r.shortfalls.forEach(s => {
      const li = document.createElement("li");
      li.className = "warn";
      li.textContent = `${s.name} — ${md(s.week)}~${md(addDays(s.week, 6))} 주 ${s.days}일 (주 근무일 ${s.want}일) — ${s.why}`;
      issues.appendChild(li);
    });

    const ds = r.dates;
    const month = r.mode === "month";
    const dayCls = d => (P.wdOf(d) === 0 ? " sun" : P.wdOf(d) === 6 ? " sat" : "") + (P.wdOf(d) === 1 ? " wk-start" : "");
    let cols, head;
    if (month) {
      // 1달: 날짜마다 한 칸 (출근 위, 퇴근 아래)
      cols = `<col class="c-no"><col class="c-name">` + ds.map(() => `<col class="c-day">`).join("") + `<col class="c-sum">`;
      head = `<tr><th colspan="2">이름</th>` +
        ds.map(d => `<th class="day-start${dayCls(d)}">${Number(d.slice(8))}<small>${WEEKDAYS[P.wdOf(d)]}</small></th>`).join("") +
        `<th class="day-start">합계</th></tr>`;
    } else {
      // 1주일: 엑셀표와 같은 모양
      cols = `<col class="c-no"><col class="c-name"><col class="c-hired">` + ds.map(() => `<col><col>`).join("") + `<col class="c-sum">`;
      head = `<tr><th class="hd-name" rowspan="2" colspan="3">이름/요일</th>` +
        ds.map(d => `<th class="day-start${dayCls(d)}" colspan="2">${md(d)} (${WEEKDAYS[P.wdOf(d)]})</th>`).join("") +
        `<th class="day-start" rowspan="2">합계</th></tr>` +
        `<tr>` + ds.map(() => `<th class="in day-start">출근</th><th class="out">퇴근</th>`).join("") + `</tr>`;
    }
    let prev = null;
    const body = data.employees.map(e => {
      const first = prev !== null && e.group !== prev;
      prev = e.group;
      const sh = r.shifts[e.id] || {};
      const fc = d => forcedSet.has(e.id + "|" + d) ? " forced" : "";   // 조건 밖으로 넣은 근무 = 주황
      const cells = ds.map(d => month
        ? `<td class="day-start${dayCls(d)}${fc(d)}">${sh[d] ? `${esc(sh[d].in)}<br>${esc(sh[d].out)}` : ""}</td>`
        : sh[d]
          ? `<td class="in day-start${fc(d)}">${esc(sh[d].in)}</td><td class="out${fc(d)}">${esc(sh[d].out)}</td>`
          : `<td class="in day-start"></td><td class="out"></td>`).join("");
      const days = Object.keys(sh).length;
      return `<tr class="${first ? "grp-start" : ""}"><td class="no">${e.no}</td><td class="name">${esc(e.name)}</td>` +
        (month ? "" : `<td class="hired">${esc(e.hired)}</td>`) +
        `${cells}<td class="sum day-start">${days ? `${fmtH(r.hours[e.id])} · ${days}일` : "-"}</td></tr>`;
    }).join("");
    const t = $("preview");
    t.classList.toggle("mk-month", month);
    t.innerHTML = `<colgroup>${cols}</colgroup><thead>${head}</thead><tbody>${body}</tbody>`;

    $("result").hidden = false;
    $("apply-btn").hidden = false;
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  $("make-week").addEventListener("click", () => make("week", 1));
  $("make-month").addEventListener("click", () => make("month", 1));
  $("remake-btn").addEventListener("click", () => result && make(result.mode, seed + 1));
  const movePeriod = fn => () => { fn(); renderPeriods(); staleResult(); };
  $("wk-prev").addEventListener("click", movePeriod(() => { weekStart = addDays(weekStart, -7); }));
  $("wk-next").addEventListener("click", movePeriod(() => { weekStart = addDays(weekStart, 7); }));
  $("mo-prev").addEventListener("click", movePeriod(() => { month = month.m === 1 ? { y: month.y - 1, m: 12 } : { y: month.y, m: month.m - 1 }; }));
  $("mo-next").addEventListener("click", movePeriod(() => { month = month.m === 12 ? { y: month.y + 1, m: 1 } : { y: month.y, m: month.m + 1 }; }));

  /* ── 적용·되돌리기 ── */
  $("apply-btn").addEventListener("click", async () => {
    if (!result) return;
    const ds = result.dates;
    const msg = `${periodName(result.mode)} — ${md(ds[0])}부터 ${md(ds[ds.length - 1])}까지의 근무를 방금 만든 근무로 모두 바꿀까요?` +
      `\n(그 밖의 날짜 근무는 그대로 둡니다)` +
      (result.unfilled.length ? `\n못 채운 칸 ${result.unfilled.length}개는 빈 채로 들어갑니다.` : "") +
      `\n'적용 전으로 되돌리기'로 되돌릴 수 있어요.`;
    if (!(await ask(msg, { ok: "적용" })) || !result) return;
    Store.DB.setItem(BACKUP_KEY, JSON.stringify(Store.load()));
    const inRange = new Set(ds);
    data.employees.forEach(e => {
      const keep = Object.fromEntries(Object.entries(e.shifts).filter(([d]) => !inRange.has(d)));
      e.shifts = { ...keep, ...clone(result.shifts[e.id] || {}) };
    });
    // 지금 보이는 주가 이 기간 밖이면, 이 기간 첫 주를 보이게
    if (!ds.includes(data.week.start)) {
      data.week.start = Store.mondayOf(ds[0]);
      data.weekLabel = Store.autoLabel(data.week.start);
    }
    data.plan = Store.normalizePlan(plan);
    data = Store.save(data);
    $("apply-btn").hidden = true;
    renderAll();
    toast("근무표에 적용했어요 · 타임블록·엑셀표에서 ‹ › 로 주를 넘겨 볼 수 있어요");
  });
  $("restore-btn").addEventListener("click", async () => {
    const raw = Store.DB.getItem(BACKUP_KEY);
    if (!raw) return;
    if (!(await ask("근무 만들기로 적용하기 전의 근무표로 되돌릴까요?", { ok: "되돌리기" }))) return;
    try { data = Store.save(JSON.parse(raw)); }
    catch (err) { toast("되돌리지 못했어요: " + err.message); return; }
    Store.DB.removeItem(BACKUP_KEY);
    plan = clone(data.plan);
    result = null;
    $("result").hidden = true;
    renderAll();
    toast("적용 전 근무표로 되돌렸어요");
  });
  function updateRestore() { $("restore-btn").hidden = !Store.DB.getItem(BACKUP_KEY); }

  /* ── 알림 ── */
  let toastTimer = null;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
  }

  function renderAll() {
    $("week-info").textContent = `근무자 ${data.employees.length}명`;
    renderPeriods();
    renderSet();
    updateRestore();
  }

  // 다른 탭(근무자 관리)에서 고치면 다시 읽는다
  window.addEventListener("storage", ev => {
    if (ev.key && ev.key !== "cs-shift-schedule:data:v1" && ev.key !== BACKUP_KEY) return;
    data = Store.load();
    plan = clone(data.plan);
    staleResult();
    renderAll();
  });

  renderAll();
})();
