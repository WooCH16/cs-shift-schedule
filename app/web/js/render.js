/* 화면 그리기 — buildView() 결과만 받아 DOM 을 만든다. */
(function () {
  const { getWeekSchedule, buildView, fmt } = window.ScheduleService;
  const GAP = 2;        // 블록 위아래 틈(px)
  const LANE_W = 40;    // 칸 하나 최소 너비(px)
  const DAY_PAD = 12;   // 요일 칸 좌우 여백 합(px)
  const DAY_MIN = 150;  // 근무가 적은 날도 이 너비는 유지

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const $ = id => document.getElementById(id);

  function renderHeader(view) {
    $("draft").textContent = view.weekLabel;
    $("info").innerHTML = ["미소지기 주간 근무 시간표", view.period, `총 ${view.headcount}명`]
      .map(t => `<span>${esc(t)}</span>`).join("");
    $("legend").innerHTML = view.hasHandover ? `<span><span class="swap">⇄</span>맞교대 연계</span>` : "";
  }

  function renderAxis(view, hour) {
    const { start, end } = view.hours;
    const axis = $("axis");
    axis.innerHTML = "";
    for (let h = start; h <= end; h++) {
      const s = document.createElement("span");
      s.textContent = fmt(h * 60);
      s.style.top = (h - start) * hour + "px";
      axis.appendChild(s);
    }
  }

  function renderBlock(b, axisStart, hour) {
    const px = min => (min / 60) * hour;
    const el = document.createElement("div");
    el.className = `block g${[1, 2, 3].includes(b.group) ? b.group : 0}` + (b.handover ? " has-swap" : "");
    el.style.top = px(b.start - axisStart * 60) + GAP + "px";
    el.style.height = px(b.end - b.start) - GAP * 2 + "px";
    el.dataset.employeeId = b.employeeId;
    el.title = [b.name, b.no && `${b.no}번`, b.hired && `입사 ${b.hired}`, `${b.inText}~${b.outText}`]
      .filter(Boolean).join(" · ");

    el.innerHTML =
      (b.handover ? `<div class="swap-ico">⇄</div>` : "") +
      `<div class="nm">${esc(b.name)}</div>` +
      `<div class="tm">${b.inText}~<br>${b.outText}</div>`;
    return el;
  }

  function renderBoard(view, hour) {
    const board = $("board");
    board.innerHTML = "";
    /* 겹치는 사람이 많은 날일수록 넓게. 다 안 들어가면 옆으로 스크롤 */
    const mins = view.days.map(d => Math.max(DAY_MIN, d.lanes.length * LANE_W + DAY_PAD));
    board.style.gridTemplateColumns = view.days
      .map((d, i) => `minmax(${mins[i]}px, ${Math.max(d.lanes.length, 3)}fr)`)
      .join(" ");
    board.style.minWidth = mins.reduce((a, b) => a + b, 0) + view.days.length + 2 + "px"; // + 세로 구분선

    for (const d of view.days) {
      const col = document.createElement("div");
      col.className = "day";
      col.dataset.date = d.date;
      col.innerHTML =
        `<div class="day-head"><div class="dh-top"><b>${esc(d.label)}</b><em>근무 ${d.count}명</em></div></div>`;

      const body = document.createElement("div");
      body.className = "day-body";
      for (const lane of d.lanes) {
        const l = document.createElement("div");
        l.className = "lane";
        for (const b of lane) l.appendChild(renderBlock(b, view.hours.start, hour));
        body.appendChild(l);
      }
      col.appendChild(body);
      board.appendChild(col);
    }
  }

  /* 엑셀표 — 원본 엑셀 근무표와 같은 줄·칸 구조 */
  function renderExcel(view) {
    const t = view.table;
    const n = t.dates.length;
    const cols =
      `<col class="c-no"><col class="c-name"><col class="c-hired">` +
      t.dates.map(() => `<col class="c-time"><col class="c-time">`).join("");

    const head =
      `<tr><th class="hd-name" rowspan="2" colspan="3">이름/요일</th>` +
      t.dates.map(d => `<th class="day-start" colspan="2">${esc(d.label)}</th>`).join("") + `</tr>` +
      `<tr>` + t.dates.map(() => `<th class="in day-start">출근</th><th class="out">퇴근</th>`).join("") + `</tr>`;

    const section =
      `<tr class="section"><td colspan="2">미소지기</td><td>입사일</td>` +
      Array.from({ length: n }, () => `<td class="in day-start"></td><td class="out"></td>`).join("") + `</tr>`;

    /* 맨 위: 점장 · MGR (직원 근무 만들기에서 만든 근무) */
    const staff = t.staff.map((r, k) => {
      const again = k > 0 && t.staff[k - 1].role === r.role;
      let span = 1;                                          // 바로 아래로 이어진 같은 직책만 한 칸으로 묶는다
      while (t.staff[k + span] && t.staff[k + span].role === r.role) span++;
      const cells = r.cells.map((c, i) => {
        const at = c ? ` data-date="${t.dates[i].date}"` : "", mark = c && r.role !== "점장" && c.in ? (c.kind === "Night" ? " s-night" : c.kind === "Day" ? " s-day" : "") : "";
        return `<td class="in day-start${mark}"${at}${c ? ` data-f="in"` : ""}>${c && c.in ? esc(c.in) : ""}</td><td class="out"${at}${c ? ` data-f="out"` : ""}>${c && c.out ? esc(c.out) : ""}</td>`;
      }).join("");
      return `<tr class="staff" data-id="${r.id}">${again ? "" : `<td class="role" colspan="2" rowspan="${span}">${esc(r.role)}</td>`}<td class="name">${esc(r.name)}</td>${cells}</tr>`;
    }).join("");

    let prevGroup = null;
    const body = t.rows.map(r => {
      const first = prevGroup !== null && r.group !== prevGroup;
      prevGroup = r.group;
      const cells = r.cells.map((c, i) => {
        const at = `data-date="${t.dates[i].date}"`;   // 눌러서 고치는 칸 (excel-edit.js)
        return `<td class="in day-start" ${at} data-f="in">${c ? esc(c.in) : ""}</td><td class="out" ${at} data-f="out">${c ? esc(c.out) : ""}</td>`;
      }).join("");
      return `<tr class="${first ? "grp-start" : ""}" data-id="${esc(r.id)}"><td class="no">${r.no ?? ""}</td><td class="name">${esc(r.name)}</td>` +
        `<td class="hired">${esc(r.hired)}</td>${cells}</tr>`;
    }).join("");

    $("excel-view").innerHTML =
      `<div class="xl-week">${esc(t.weekLabel)}</div>` +
      `<table class="xl"><colgroup>${cols}</colgroup><thead>${head}</thead><tbody>${staff}${section}${body}</tbody></table>`;
  }

  /* 오른쪽 위 버튼: 타임블록 ↔ 엑셀표. 주소 끝 #excel 로 새로고침해도 유지 */
  function applyMode() {
    const excel = location.hash === "#excel";
    document.body.classList.toggle("view-excel", excel);
    const btn = $("view-toggle");
    btn.textContent = excel ? "타임블록" : "엑셀표";
    btn.setAttribute("aria-pressed", String(excel));
  }
  $("view-toggle").addEventListener("click", () => {
    if (location.hash === "#excel") history.replaceState(null, "", location.pathname + location.search);
    else history.replaceState(null, "", "#excel");
    applyMode();
  });
  window.addEventListener("hashchange", applyMode);

  /* 엑셀표 화면 오른쪽 위: 다운로드 → .xlsx */
  let currentView = null;
  $("download-btn").addEventListener("click", async () => {
    if (!currentView) return;
    const btn = $("download-btn");
    btn.disabled = true;
    btn.textContent = "만드는 중…";
    try {
      await window.ExcelExport.download(currentView.table);
    } catch (err) {
      await ask("엑셀 파일을 만들지 못했습니다.\n" + err.message, { cancel: null });
    } finally {
      btn.disabled = false;
      btn.textContent = "다운로드";
    }
  });

  function render(view) {
    currentView = view;
    const root = document.documentElement;
    root.style.setProperty("--start", view.hours.start);
    root.style.setProperty("--end", view.hours.end);
    const hour = parseFloat(getComputedStyle(root).getPropertyValue("--hour"));

    renderHeader(view);
    renderAxis(view, hour);
    renderBoard(view, hour);
    renderExcel(view);
    applyMode();
  }

  /* 주 넘기기: 주소 ?week=2026-12-14 로 보여 줄 주를 정한다 (저장본의 '지금 주'는 안 바꿈) */
  const addDays = (date, n) => {
    const [y, m, d] = date.split("-").map(Number);
    const dt = new Date(y, m - 1, d + n);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  };
  function shownWeek() {
    const q = new URLSearchParams(location.search).get("week");
    return /^\d{4}-\d{2}-\d{2}$/.test(q || "") ? q : window.ScheduleStore.load().week.start;
  }
  function show(week) {
    const url = new URL(location.href);
    if (week === window.ScheduleStore.load().week.start) url.searchParams.delete("week");
    else url.searchParams.set("week", week);
    history.replaceState(null, "", url);
    getWeekSchedule(week).then(buildView).then(render);
  }
  $("week-prev").addEventListener("click", () => show(addDays(shownWeek(), -7)));
  $("week-next").addEventListener("click", () => show(addDays(shownWeek(), 7)));

  const refresh = () => getWeekSchedule(shownWeek()).then(buildView).then(render);
  window.ScheduleView = { refresh };   // 엑셀표에서 고친 뒤 다시 그리기
  refresh();
})();
