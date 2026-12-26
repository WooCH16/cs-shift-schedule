/* 근무자 관리 — 이름 목록만 보이고, 이름을 누르면 그 사람의 상세 정보 창이 열린다.
   상세 정보: 기본 정보 · 근무 한도(자동 스케줄용) · 이번 주 근무 · 요일별 가능 시간대 · 불가능 날짜 · 메모.
   고친 내용은 ScheduleStore 로 저장되고 타임블록·엑셀표·다운로드에 그대로 쓰인다. */
(function () {
  const Store = window.ScheduleStore;
  const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];   // 화면에는 월요일부터
  const HISTORY_MAX = 100;
  /* 묶음 번호 → 분류 이름 (번호는 그대로 저장되고, 엑셀표 굵은 선도 번호로 나뉜다) */
  const GROUP_NAMES = { 1: "선임 미소지기", 2: "일반 미소지기", 3: "단기 미소지기" };
  const groupName = g => GROUP_NAMES[g] || `묶음 ${g}`;
  const RULE_LABEL = { weekDays: "주 근무일", dayHours: "하루 근무 시간" };

  let data = Store.load();
  let history = [];   // 되돌리기용 이전 상태
  let future = [];    // 다시 하기용
  let filter = "";

  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  const dates = () => data.days.map(d => d.date);

  /* ── 저장·되돌리기 ── */
  function commit(mutate) {
    const before = clone(data);
    const draft = clone(data);
    mutate(draft);
    const next = Store.save(draft);
    if (JSON.stringify(next) === JSON.stringify(before)) return false;   // 바뀐 게 없으면 기록 안 함
    history.push(before);
    if (history.length > HISTORY_MAX) history.shift();
    future = [];
    data = next;
    render();
    return true;
  }
  function undo() {
    if (!history.length) return;
    future.push(clone(data));
    data = Store.save(history.pop());
    render();
    toast("되돌렸습니다");
  }
  function redo() {
    if (!future.length) return;
    history.push(clone(data));
    data = Store.save(future.pop());
    render();
    toast("다시 했습니다");
  }

  /* ── 시간 글자 맞추기: "9" → "9:00", "930" → "9:30", "09.30" → "9:30" ── */
  function tidyTime(text) {
    let t = String(text ?? "").trim().replace(/[.;\s]/g, ":").replace(/시$/, "");
    if (t === "") return "";
    if (/^\d{1,2}$/.test(t)) t = t + ":00";
    else if (/^\d{3,4}$/.test(t)) t = t.slice(0, -2) + ":" + t.slice(-2);
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) return t;
    return `${Number(m[1])}:${m[2]}`;
  }
  /* ── 이름 목록 ── */
  function render() {
    const list = $("name-list");
    list.textContent = "";
    let prevGroup = null;
    data.employees.forEach((e, r) => {
      if (e.group !== prevGroup) {
        const head = document.createElement("div");
        head.className = "grp-head";
        head.textContent = groupName(e.group);
        list.appendChild(head);
        prevGroup = e.group;
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "name-card";
      b.dataset.row = r;
      b.draggable = true;
      b.textContent = e.name || "(이름 없음)";
      b.title = "눌러서 상세 정보 · 끌어서 순서 바꾸기";
      list.appendChild(b);
    });
    applyFilter();
    updateChrome();
  }
  function applyFilter() {
    for (const b of $("name-list").querySelectorAll(".name-card")) {
      b.hidden = !!filter && !data.employees[Number(b.dataset.row)].name.includes(filter);
    }
    for (const h of $("name-list").querySelectorAll(".grp-head")) {
      let n = h.nextElementSibling, any = false;
      while (n && n.classList.contains("name-card")) { if (!n.hidden) any = true; n = n.nextElementSibling; }
      h.hidden = !any;
    }
  }

  /* 목록 밖 부분 (주차 정보·저장 상태·버튼) */
  function updateChrome() {
    if (document.activeElement !== $("week-label")) $("week-label").value = data.weekLabel;
    if (document.activeElement !== $("week-start")) $("week-start").value = data.week.start;
    $("undo-btn").disabled = !history.length;
    $("redo-btn").disabled = !future.length;
    $("empty").hidden = data.employees.length > 0;
    $("save-state").textContent = Store.isCustomized()
      ? `자동 저장됨 · 근무자 ${data.employees.length}명`
      : `근무자 ${data.employees.length}명`;
  }

  /* ── 날짜 글자 ── */
  const wdOf = date => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d).getDay(); };
  const md = date => { const [, m, d] = date.split("-").map(Number); return `${m}/${d}`; };

  /* ── 상세 정보 창 ──
     창 안에서 고친 내용은 draft 에만 담고, 저장을 눌러야 한 번에 반영된다 (되돌리기 한 번으로 취소 가능). */
  const dlg = $("emp-dlg");
  let dlgId = null;     // 고치는 근무자 id (줄 번호는 순서 바꾸기·되돌리기로 바뀌므로 id 로 찾는다)
  let draft = null;     // 창 안의 글자 그대로: {name, hired, group, rules:{k:""}, avail}  (이번 주 근무는 여기서 고치지 않는다)
  let draftStart = "";  // 열 때의 draft (바뀌었는지 비교용)

  function toDraft(e) {
    const d = {
      name: e.name, hired: hiredToIso(e.hired), group: String(e.group),
      rules: {}, avail: clone(e.avail),
    };
    for (const k of Object.keys(RULE_LABEL)) d.rules[k] = e.rules[k] === null ? "" : String(e.rules[k]);
    return d;
  }
  /* 입사일: 저장은 원본 표기 "24.11.22" 그대로, 창에서는 날짜 칸(2024-11-22)으로 보여 준다.
     읽을 수 없는 예전 글자는 그대로 두었다가 날짜를 새로 고르지 않으면 그대로 저장한다. */
  function hiredToIso(h) {
    const m = /^\s*(\d{2}|\d{4})[.\-\/]\s*(\d{1,2})[.\-\/]\s*(\d{1,2})\.?\s*$/.exec(String(h ?? ""));
    if (!m) return String(h ?? "");
    const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
    return realDate(y, Number(m[2]), Number(m[3])) ? ymd(y, Number(m[2]), Number(m[3])) : String(h);
  }
  const isoToHired = v => /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(2, 4)}.${v.slice(5, 7)}.${v.slice(8, 10)}` : v.trim();
  const isDirty = () => draft !== null && JSON.stringify(draft) !== draftStart;

  function openEmp(id) {
    const e = data.employees.find(x => x.id === id);
    if (!e) return;
    dlgId = id;
    draft = toDraft(e);
    draftStart = JSON.stringify(draft);
    $("cond-err").textContent = "";
    $("off-text").value = "";
    $("off-text").classList.remove("bad");
    const [wy, wm] = data.week.start.split("-").map(Number);
    offMonth = { y: wy, m: wm };
    renderDlg();
    setOffMonth(wy, wm);
    dlg.showModal();
    dlg.querySelector(".emp-cols").scrollTop = 0;
  }
  /* 닫기 — 저장 안 한 내용이 있으면 물어본다 */
  async function closeEmp(force) {
    if (!force && isDirty() && !(await ask("저장하지 않은 내용이 있어요. 저장하지 않고 닫을까요?", { ok: "닫기" }))) return;
    draft = null;
    dlgId = null;
    dlg.close();
  }

  /* 하루 근무 시간을 비워 두면 쓰는 값 (선임·일반 7, 단기 4)을 흐리게 보여 준다 */
  function hoursHint() {
    dlg.querySelector('[data-rule="dayHours"]').placeholder = String(Store.defaultHours(draft.group));
  }

  function renderDlg() {
    $("emp-title").textContent = draft.name.trim() || "(이름 없음)";
    $("f-name").value = draft.name;
    $("f-hired").value = /^\d{4}-\d{2}-\d{2}$/.test(draft.hired) ? draft.hired : "";
    $("f-hired").title = draft.hired && !/^\d{4}-/.test(draft.hired) ? `지금 값: ${draft.hired} (날짜를 고르면 바뀌어요)` : "눌러서 날짜 고르기";
    const gs = Object.keys(GROUP_NAMES);
    if (!gs.includes(draft.group)) gs.push(draft.group);            // 예전 데이터의 4 이상 묶음도 보이게
    $("f-group").innerHTML = gs.map(g => `<option value="${g}">${groupName(g)}</option>`).join("");
    $("f-group").value = draft.group;
    for (const inp of dlg.querySelectorAll("[data-rule]")) inp.value = draft.rules[inp.dataset.rule];
    hoursHint();

    // 요일별 가능 시간대
    const wk = $("cond-week");
    wk.textContent = "";
    for (const wd of WEEK_ORDER) {
      const v = draft.avail.week[wd];
      const mode = v === "off" ? "off" : Array.isArray(v) ? "time" : "any";
      const row = document.createElement("div");
      row.className = "cw-row mode-" + mode;
      row.dataset.wd = wd;
      row.innerHTML = `<b class="cw-day${wd === 0 ? " sun" : wd === 6 ? " weekend" : ""}">${WEEKDAYS[wd]}</b>
        <div class="seg">
          <button type="button" data-mode="any">언제든</button>
          <button type="button" data-mode="time">시간 지정</button>
          <button type="button" data-mode="off">불가</button>
        </div>
        <div class="cw-ranges"></div>`;
      row.querySelector(`[data-mode="${mode}"]`).setAttribute("aria-pressed", "true");
      const box = row.querySelector(".cw-ranges");
      if (mode === "time") {
        v.forEach((rg, i) => {
          const span = document.createElement("span");
          span.className = "rg";
          span.innerHTML = `<input class="dlg-in t" data-k="from" data-i="${i}" placeholder="9:00"> ~ <input class="dlg-in t" data-k="to" data-i="${i}" placeholder="18:00"><button type="button" class="rg-del" data-i="${i}" title="이 시간 빼기">✕</button>`;
          span.querySelector('[data-k="from"]').value = rg.from;
          span.querySelector('[data-k="to"]').value = rg.to;
          box.appendChild(span);
        });
        box.insertAdjacentHTML("beforeend", `<button type="button" class="row-btn rg-add">+ 시간</button>`);
      } else {
        box.innerHTML = mode === "off" ? `<span class="cw-note">이 요일은 근무 불가</span>` : "";
      }
      wk.appendChild(row);
    }

    renderOffTags();

    $("cond-note").value = draft.avail.note;
    refreshWarnings();
  }

  /* ── 불가능 날짜: 달력에서 누르거나 끌어서, 또는 글자로 적어서 태그로 등록 ── */
  let offMonth = { y: 2026, m: 12 };
  const pad = n => String(n).padStart(2, "0");
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const realDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
  function setOffMonth(y, m) {
    if (m < 1) { y--; m = 12; } else if (m > 12) { y++; m = 1; }
    offMonth = { y, m };
    $("off-month").textContent = `${y}년 ${m}월`;
    renderOffTags();
  }
  /* "3, 15 병원, 20~24 가족 여행, 1/5" → [{start, end, note}] (달을 안 적으면 고른 달) */
  function parseOffText(text) {
    const items = [], errs = [];
    const RE = /^(?:(\d{1,2})\s*[\/.월]\s*)?(\d{1,2})\s*일?\s*(?:[~\-]\s*(?:(\d{1,2})\s*[\/.월]\s*)?(\d{1,2})\s*일?)?\s*(.*)$/;
    for (const raw of text.split(/[,，、\n]/)) {
      const tok = raw.trim();
      if (!tok) continue;
      const m = RE.exec(tok);
      if (!m) { errs.push(`"${tok}"`); continue; }
      const sm = m[1] ? Number(m[1]) : offMonth.m, sd = Number(m[2]);
      const y = m[1] && sm < offMonth.m ? offMonth.y + 1 : offMonth.y;   // 12월에 "1/5" = 다음 해 1월
      const em = m[3] ? Number(m[3]) : sm, ed = m[4] ? Number(m[4]) : sd;
      const ey = em < sm ? y + 1 : y;                       // 12/30~1/2 처럼 해를 넘기는 기간
      if (!realDate(y, sm, sd) || !realDate(ey, em, ed)) { errs.push(`"${tok}" (없는 날짜)`); continue; }
      const start = ymd(y, sm, sd), end = ymd(ey, em, ed);
      if (end < start) { errs.push(`"${tok}" (끝이 시작보다 빠름)`); continue; }
      items.push({ start, end, note: m[5].trim() });
    }
    return { items, errs };
  }
  function addOffText() {
    const inp = $("off-text");
    const { items, errs } = parseOffText(inp.value);
    const off = draft.avail.off;
    const skipped = [];
    items.forEach(it => {
      const dup = off.find(o => o.start <= it.start && it.end <= o.end);
      if (dup) { if (it.note && !dup.note && dup.start === it.start && dup.end === it.end) dup.note = it.note; else skipped.push(offLabel(it)); return; }
      off.push(it);
    });
    off.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    inp.value = errs.length ? errs.map(e => e.replace(/^"|"( .*)?$/g, "")).join(", ") : "";
    inp.classList.toggle("bad", errs.length > 0);
    $("cond-err").textContent = [
      errs.length ? `읽지 못한 날짜: ${errs.join(", ")} (예: 15, 20~24, 1/5)` : "",
      skipped.length ? `이미 등록됨: ${skipped.join(", ")}` : "",
    ].filter(Boolean).join(" · ");
    renderOffTags();
    refreshWarnings();
    inp.focus();
  }
  function offLabel(o) {
    const one = d => `${md(d)} (${WEEKDAYS[wdOf(d)]})`;
    return o.start === o.end ? one(o.start) : `${md(o.start)}~${md(o.end)}`;
  }
  function renderOffTags() {
    renderCal();
    const box = $("off-tags");
    box.textContent = "";
    const first = ymd(offMonth.y, offMonth.m, 1), last = ymd(offMonth.y, offMonth.m, new Date(offMonth.y, offMonth.m, 0).getDate());
    if (!draft.avail.off.length) { box.innerHTML = `<span class="cw-note">등록된 불가능 날짜가 없어요.</span>`; return; }
    draft.avail.off.forEach((o, i) => {
      const tag = document.createElement("span");
      const inMonth = o.start <= last && o.end >= first;
      tag.className = "off-tag" + (inMonth ? "" : " other");
      tag.dataset.i = i;
      tag.title = (inMonth ? "" : "다른 달 · ") + "눌러서 사유 적기 · ✕를 누르면 빠져요";
      tag.innerHTML = `<b></b><span class="off-note"></span><button type="button" class="off-del" data-i="${i}" title="이 날짜 빼기">✕</button>`;
      tag.querySelector("b").textContent = offLabel(o);
      tag.querySelector(".off-note").textContent = o.note || "+ 사유";
      tag.querySelector(".off-note").classList.toggle("empty", !o.note);
      box.appendChild(tag);
    });
  }

  /* 태그를 누르면 그 자리에서 사유를 적는다 (Enter·바깥 클릭 = 적용, Esc = 취소) */
  function editNote(i) {
    const tag = $("off-tags").querySelector(`.off-tag[data-i="${i}"]`);
    if (!tag || tag.querySelector("input")) return;
    const o = draft.avail.off[i];
    const inp = document.createElement("input");
    inp.className = "off-note-in";
    inp.value = o.note;
    inp.placeholder = "사유";
    inp.size = Math.max(6, o.note.length + 2);
    tag.querySelector(".off-note").replaceWith(inp);
    inp.focus();
    let done = false;
    const finish = keep => {
      if (done) return;
      done = true;
      if (keep) o.note = inp.value.trim();
      renderOffTags();
      refreshWarnings();
    };
    inp.addEventListener("keydown", ev => {
      if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); finish(false); }
    });
    inp.addEventListener("blur", () => finish(true));
  }

  /* ── 달력 ── */
  const addDays = (date, n) => {
    const [y, m, d] = date.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  };
  const isOff = date => draft.avail.off.some(o => o.start <= date && date <= o.end);
  /* [s, e] 날짜를 불가능 목록에서 빼기 — 걸친 기간은 앞·뒤로 잘라 남긴다 (사유도 유지) */
  function removeRange(s, e) {
    const out = [];
    for (const o of draft.avail.off) {
      if (o.end < s || o.start > e) { out.push(o); continue; }
      if (o.start < s) out.push({ ...o, end: addDays(s, -1) });
      if (o.end > e) out.push({ ...o, start: addDays(e, 1) });
    }
    draft.avail.off = out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  }
  function addRange(s, e) {
    removeRange(s, e);
    draft.avail.off.push({ start: s, end: e, note: "" });
    draft.avail.off.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  }
  function renderCal() {
    const cal = $("off-cal");
    cal.textContent = "";
    const { y, m } = offMonth;
    ["일", "월", "화", "수", "목", "금", "토"].forEach((w, i) => {
      const h = document.createElement("span");
      h.className = "cal-head" + (i === 0 ? " sun" : i === 6 ? " sat" : "");
      h.textContent = w;
      cal.appendChild(h);
    });
    const firstWd = new Date(y, m - 1, 1).getDay();
    for (let i = 0; i < firstWd; i++) cal.appendChild(document.createElement("span"));
    const last = new Date(y, m, 0).getDate();
    const week = dates();
    for (let d = 1; d <= last; d++) {
      const date = ymd(y, m, d);
      const wd = (firstWd + d - 1) % 7;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cal-day" + (wd === 0 ? " sun" : wd === 6 ? " sat" : "")
        + (isOff(date) ? " off" : "") + (week.includes(date) ? " this-week" : "");
      b.dataset.date = date;
      b.textContent = d;
      const o = draft.avail.off.find(x => x.start <= date && date <= x.end);
      b.title = o ? `불가: ${offLabel(o)}${o.note ? " " + o.note : ""} — 누르면 취소` : (week.includes(date) ? "이번 근무 주 · " : "") + "누르면 불가로 등록";
      cal.appendChild(b);
    }
  }

  /* 누르기 = 하루 켜고 끄기, 끌기 = 기간 (불가 날짜에서 시작해 끌면 그 기간을 지운다) */
  let calDrag = null;   // { from, to, adding }
  function paintDrag() {
    const [s, e] = calDrag.from <= calDrag.to ? [calDrag.from, calDrag.to] : [calDrag.to, calDrag.from];
    for (const b of $("off-cal").querySelectorAll(".cal-day")) {
      const on = b.dataset.date >= s && b.dataset.date <= e;
      b.classList.toggle("sel-add", on && calDrag.adding);
      b.classList.toggle("sel-del", on && !calDrag.adding);
    }
  }
  $("off-cal").addEventListener("pointerdown", ev => {
    const b = ev.target.closest(".cal-day");
    if (!b || ev.button !== 0) return;
    ev.preventDefault();
    calDrag = { from: b.dataset.date, to: b.dataset.date, adding: !isOff(b.dataset.date) };
    paintDrag();
  });
  window.addEventListener("pointermove", ev => {
    if (!calDrag) return;
    const b = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".cal-day");
    if (b && b.dataset.date !== calDrag.to) { calDrag.to = b.dataset.date; paintDrag(); }
  });
  window.addEventListener("pointerup", () => {
    if (!calDrag) return;
    const [s, e] = calDrag.from <= calDrag.to ? [calDrag.from, calDrag.to] : [calDrag.to, calDrag.from];
    if (calDrag.adding) addRange(s, e); else removeRange(s, e);
    calDrag = null;
    $("cond-err").textContent = "";
    renderOffTags();
    refreshWarnings();
  });
  $("off-cal").addEventListener("click", ev => {        // 키보드(Enter·Space)로 누른 경우
    const b = ev.target.closest(".cal-day");
    if (!b || ev.detail !== 0) return;
    const d = b.dataset.date;
    if (isOff(d)) removeRange(d, d); else addRange(d, d);
    renderOffTags();
    refreshWarnings();
    $("off-cal").querySelector(`[data-date="${d}"]`)?.focus();
  });
  $("off-tags").addEventListener("click", ev => {
    if (ev.target.closest(".off-del, input")) return;
    const tag = ev.target.closest(".off-tag");
    if (tag) editNote(Number(tag.dataset.i));
  });

  /* 제목·"저장 안 됨" 표시 다시 쓰기 */
  function refreshWarnings() {
    $("emp-dirty").hidden = !isDirty();
    $("emp-title").textContent = draft.name.trim() || "(이름 없음)";
  }

  /* 창 안 입력 → draft */
  dlg.addEventListener("input", ev => {
    const t = ev.target;
    (t.closest(".rg") || t).querySelectorAll(".bad").forEach(x => x.classList.remove("bad"));
    t.classList.remove("bad");
    const i = Number(t.dataset.i), k = t.dataset.k;
    if (t.id === "f-name") draft.name = t.value;
    else if (t.id === "f-hired") draft.hired = t.value;
    else if (t.id === "f-group") { draft.group = t.value; hoursHint(); }
    else if (t.dataset.rule) draft.rules[t.dataset.rule] = t.value;
    else if (t.id === "cond-note") draft.avail.note = t.value;
    else if (t.closest(".cw-row")) draft.avail.week[t.closest(".cw-row").dataset.wd][i][k] = t.value;
    refreshWarnings();
  });
  dlg.addEventListener("change", ev => {
    const t = ev.target;
    if (!t.matches("input.t")) return;
    t.value = tidyTime(t.value);
    draft.avail.week[t.closest(".cw-row").dataset.wd][Number(t.dataset.i)][t.dataset.k] = t.value;
    refreshWarnings();
  });

  dlg.addEventListener("click", ev => {
    const t = ev.target;
    if (t === dlg) { closeEmp(false); return; }             // 바깥 어두운 곳을 누르면 닫기
    if (!draft) return;                                     // 저장·닫기 버튼으로 방금 닫힌 경우
    const row = t.closest(".cw-row");
    const wd = row && row.dataset.wd;
    const week = draft.avail.week;
    if (t.matches(".seg button")) {
      const mode = t.dataset.mode;
      if (mode === "any") delete week[wd];
      else if (mode === "off") week[wd] = "off";
      else if (!Array.isArray(week[wd])) week[wd] = [{ from: "9:00", to: "18:00" }];
      renderDlg();
      if (mode === "time") $("cond-week").querySelector(`.cw-row[data-wd="${wd}"] input`).focus();
    } else if (t.matches(".rg-add")) {
      const rs = week[wd];
      const last = rs[rs.length - 1];
      rs.push(last ? { from: last.to, to: "" } : { from: "9:00", to: "18:00" });
      renderDlg();
      const ins = $("cond-week").querySelectorAll(`.cw-row[data-wd="${wd}"] input[data-k="to"]`);
      ins[ins.length - 1].focus();
    } else if (t.matches(".rg-del") && row) {
      week[wd].splice(Number(t.dataset.i), 1);
      if (!week[wd].length) delete week[wd];                // 시간이 하나도 없으면 '언제든'
      renderDlg();
    } else if (t.matches(".off-del")) {
      draft.avail.off.splice(Number(t.dataset.i), 1);
      renderOffTags();
      refreshWarnings();
    }
  });
  dlg.addEventListener("cancel", ev => { ev.preventDefault(); closeEmp(false); });   // Esc

  $("f-hired").addEventListener("click", ev => { try { ev.target.showPicker(); } catch (_) { /* 지원 안 하는 브라우저는 기본 동작 */ } });
  $("off-add").addEventListener("click", addOffText);
  $("off-text").addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); addOffText(); } });
  $("off-prev").addEventListener("click", () => setOffMonth(offMonth.y, offMonth.m - 1));
  $("off-next").addEventListener("click", () => setOffMonth(offMonth.y, offMonth.m + 1));
  // ✕ · 취소: 묻지 않고 바로 닫는다 (저장 안 한 내용은 버림)
  $("emp-close").addEventListener("click", () => closeEmp(true));
  $("emp-cancel").addEventListener("click", () => closeEmp(true));
  $("emp-form").addEventListener("submit", ev => ev.preventDefault());   // Enter 로 창이 닫히지 않게

  /* 저장: 틀린 칸이 있으면 표시하고 멈춘다 */
  function saveEmp() {
    const errs = [];
    const mark = sel => { const el = dlg.querySelector(sel); if (el) el.classList.add("bad"); };

    const name = draft.name.trim();
    if (!name) { errs.push("이름"); mark("#f-name"); }
    const group = Math.round(Number(draft.group));
    if (!(group >= 1)) { errs.push("분류"); mark("#f-group"); }

    const rules = Store.normalizeRules(draft.rules);
    for (const k of Object.keys(RULE_LABEL)) {
      if (String(draft.rules[k]).trim() !== "" && rules[k] === null) { errs.push(RULE_LABEL[k]); mark(`[data-rule="${k}"]`); }
    }

    const out = { week: {}, off: [], note: draft.avail.note };
    for (const wd of WEEK_ORDER) {
      const v = draft.avail.week[wd];
      if (v === "off") { out.week[wd] = "off"; continue; }
      if (!Array.isArray(v)) continue;
      const rs = [];
      v.forEach((rg, i) => {
        const from = tidyTime(rg.from), to = tidyTime(rg.to);
        if (from === "" && to === "") return;                 // 빈 줄은 무시
        const a = Store.parseTime(from), z = Store.parseTime(to);
        if (a === null || z === null || z <= a) {
          errs.push(`${WEEKDAYS[wd]}요일 가능 시간`);
          mark(`.cw-row[data-wd="${wd}"] input[data-i="${i}"][data-k="from"]`);
          mark(`.cw-row[data-wd="${wd}"] input[data-i="${i}"][data-k="to"]`);
        } else rs.push({ from, to });
      });
      if (rs.length) out.week[wd] = rs;
    }
    out.off = draft.avail.off.map(o => ({ ...o }));       // 태그는 등록할 때 이미 확인했다
    if ($("off-text").value.trim()) { errs.push("불가능 날짜 입력칸에 등록 안 한 글자 (Enter로 등록하거나 지워 주세요)"); mark("#off-text"); }

    if (errs.length) {
      $("cond-err").textContent = "고쳐 주세요: " + errs.join(", ");
      const first = dlg.querySelector(".bad");
      if (first) first.focus();
      return;
    }
    const r = data.employees.findIndex(x => x.id === dlgId);
    if (r < 0) { closeEmp(true); toast("근무자를 찾지 못했어요 (다른 탭에서 지워졌을 수 있어요)"); return; }
    const avail = Store.normalizeAvail(out);
    const changed = commit(d => {
      const e = d.employees[r];
      const moved = e.group !== group;
      Object.assign(e, { name, hired: isoToHired(draft.hired), group, rules, avail });
      if (moved) {                                            // 분류가 바뀌면 그 분류 맨 끝으로 옮긴다
        d.employees.splice(r, 1);
        let at = -1;
        d.employees.forEach((x, i) => { if (x.group === group) at = i + 1; });
        if (at < 0) { at = d.employees.findIndex(x => x.group > group); if (at < 0) at = d.employees.length; }
        d.employees.splice(at, 0, e);
      }
    });
    closeEmp(true);
    toast(changed ? `${name}의 정보를 저장했어요` : "바뀐 내용이 없어요");
  }
  $("emp-save").addEventListener("click", saveEmp);

  $("emp-copy").addEventListener("click", async () => {
    if (isDirty() && !(await ask("저장하지 않은 내용은 복제되지 않아요. 저장된 내용으로 복제할까요?", { ok: "복제" }))) return;
    const r = data.employees.findIndex(x => x.id === dlgId);
    if (r < 0) return;
    const id = newId();
    commit(d => { const c = clone(d.employees[r]); c.id = id; c.name = c.name + " (복사)"; d.employees.splice(r + 1, 0, c); });
    closeEmp(true);
    openEmp(id);
    toast("복제했어요 · 지금 보는 것이 복사본이에요");
  });
  $("emp-delete").addEventListener("click", async () => {
    const e = data.employees.find(x => x.id === dlgId);
    if (!e) return;
    if (!(await ask(`${e.name} 근무자를 삭제할까요?\n근무와 조건도 함께 사라집니다. (되돌리기로 살릴 수 있어요)`, { ok: "삭제", danger: true }))) return;
    const r = data.employees.findIndex(x => x.id === e.id);
    if (r < 0) return;
    commit(d => { d.employees.splice(r, 1); });
    closeEmp(true);
    toast(`${e.name}을(를) 삭제했어요`);
  });

  /* ── 끌어서 순서 바꾸기 ── */
  const newId = () => "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const lastGroup = d => d.employees.length ? d.employees[d.employees.length - 1].group : 1;

  let dragFrom = null;
  function setupDrag(list) {
    const clear = () => list.querySelectorAll(".drop-before,.drop-after").forEach(x => x.classList.remove("drop-before", "drop-after"));
    list.addEventListener("dragstart", ev => {
      const c = ev.target.closest(".name-card");
      if (!c) return;
      dragFrom = Number(c.dataset.row);
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", String(dragFrom));
      c.classList.add("dragging");
    });
    list.addEventListener("dragover", ev => {
      if (dragFrom === null) return;
      const c = ev.target.closest(".name-card");
      if (!c) return;
      ev.preventDefault();
      clear();
      const rect = c.getBoundingClientRect();
      c.classList.add(ev.clientX < rect.left + rect.width / 2 ? "drop-before" : "drop-after");
    });
    list.addEventListener("drop", ev => {
      if (dragFrom === null) return;
      const c = ev.target.closest(".name-card");
      if (!c) return;
      ev.preventDefault();
      const target = Number(c.dataset.row);
      let to = target + (c.classList.contains("drop-after") ? 1 : 0);
      const from = dragFrom;
      if (to > from) to--;
      if (to === from) return;
      // 다른 묶음 사이로 옮기면 그 묶음으로 들어간다
      const group = data.employees[target].group;
      commit(d => { const [x] = d.employees.splice(from, 1); x.group = group; d.employees.splice(to, 0, x); });
    });
    list.addEventListener("dragend", () => {
      dragFrom = null;
      list.querySelectorAll(".dragging").forEach(x => x.classList.remove("dragging"));
      clear();
    });
  }

  /* ── 백업·원본 ── */
  const THREE_KEY = "cs-shift-schedule:three:v1";   // 직원 근무표도 같은 백업 파일에 담는다
  function exportJson() {
    const three = JSON.parse(Store.DB.getItem(THREE_KEY) || "null");
    const blob = new Blob([JSON.stringify(three ? { ...data, three } : data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `근무데이터_${(data.weekLabel || "백업").replace(/[\\/:*?"<>|\s]/g, "")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try { parsed = Store.normalize(JSON.parse(reader.result)); }
      catch (err) { toast("백업 파일을 읽지 못했어요: " + err.message); return; }
      const three = parsed.three;
      delete parsed.three;
      if (three) Store.DB.setItem(THREE_KEY, JSON.stringify(three));
      commit(d => { Object.keys(d).forEach(k => delete d[k]); Object.assign(d, parsed); });
      toast(`백업을 불러왔어요 · 근무자 ${data.employees.length}명`);
    };
    reader.readAsText(file, "utf-8");
  }
  async function resetAll() {
    if (!(await ask("근무자와 근무를 모두 지우고 처음 상태로 되돌릴까요?\n직원 근무는 그대로 둡니다. (되돌리기로 다시 살릴 수 있어요)", { ok: "모두 지우기", danger: true }))) return;
    history.push(clone(data));
    future = [];
    data = Store.reset();
    render();
    toast("처음 상태로 되돌렸어요");
  }

  /* ── 알림 ── */
  let toastTimer = null;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
  }

  /* ── 이벤트 연결 ── */
  const list = $("name-list");
  list.addEventListener("click", ev => {
    const c = ev.target.closest(".name-card");
    if (c) openEmp(data.employees[Number(c.dataset.row)].id);
  });
  setupDrag(list);

  $("add-btn").addEventListener("click", () => {
    filter = ""; $("search").value = "";
    const id = newId();
    commit(d => {
      const group = lastGroup(d);
      d.employees.push({ id, name: "새 근무자", hired: "", group, shifts: {}, rules: { weekDays: Store.DEFAULT_DAYS[group] ?? null } });
    });
    openEmp(id);
    $("f-name").select();
  });
  $("search").addEventListener("input", ev => { filter = ev.target.value.trim(); applyFilter(); });
  $("week-label").addEventListener("change", ev => {
    const v = ev.target.value.trim();
    commit(d => { d.weekLabel = v; });
  });
  $("week-start").addEventListener("change", ev => {
    const v = ev.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { ev.target.value = data.week.start; return; }
    // 근무는 날짜마다 저장돼 있으니 옮기지 않는다 — 보여 줄 주만 바꾼다
    commit(d => { d.week.start = v; d.weekLabel = Store.autoLabel(v); });
    toast(`${Store.autoLabel(v)}로 바꿨어요`);
  });
  $("undo-btn").addEventListener("click", undo);
  $("redo-btn").addEventListener("click", redo);
  $("export-btn").addEventListener("click", exportJson);
  $("import-btn").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", ev => { if (ev.target.files[0]) importJson(ev.target.files[0]); ev.target.value = ""; });
  $("reset-btn").addEventListener("click", resetAll);

  document.addEventListener("keydown", ev => {
    if (!(ev.ctrlKey || ev.metaKey)) return;
    if (dlg.open) return;                                     // 상세 창이 열려 있으면 브라우저 기본 되돌리기
    const t = ev.target;
    if (t.matches && t.matches("input, textarea")) return;    // 위쪽 입력칸(검색·주차 이름)도 기본 동작
    const k = ev.key.toLowerCase();
    if (k === "z" && !ev.shiftKey) { ev.preventDefault(); undo(); }
    if (k === "y" || (k === "z" && ev.shiftKey)) { ev.preventDefault(); redo(); }
  });

  // 다른 탭에서 고치면 목록을 맞춘다 (열린 상세 창의 입력 중인 내용은 그대로 둔다)
  window.addEventListener("storage", () => { data = Store.load(); render(); });

  render();
})();
