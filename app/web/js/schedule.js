/* 데이터 가져오기 + 화면용 모양으로 바꾸기.
   화면(render.js)은 buildView() 결과만 알고, 원본 데이터 모양은 모른다. */
window.ScheduleService = (function () {
  const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

  /* 주간 데이터를 가져온다. 근무자 관리에서 고친 저장본이 있으면 그것, 없으면 원본.
     나중에 서버를 붙이면 여기만 바꾼다.
     예) return fetch(`/api/schedules?week=${weekStart}`).then(r => r.json()); */
  function getWeekSchedule(weekStart) {
    const S = window.ScheduleStore;
    return Promise.resolve(S.viewWeek(S.load(), weekStart));
  }

  /* "7:30" → 450 (분). "25:00" 처럼 24시가 넘는 값도 그대로 받는다 */
  function toMin(t) {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + (m || 0);
  }
  /* 450 → "07:30", 1500 → "25:00" (원본 표기처럼 24시를 넘겨 적음) */
  function fmt(min) {
    const h = Math.floor(min / 60), m = min % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  /* "2026-12-07" → Date (시간대 영향 없게 직접 쪼갬) */
  function parseDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  const dayLabel = iso => {
    const d = parseDate(iso);
    return `${WEEKDAYS[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}`;
  };
  const dotDate = iso => iso.replaceAll("-", ".");

  /* 화면 표시 규칙: 출근 시각으로 블록 색을 고른다 (데이터가 아니라 보기 규칙) */
  function kindOf(startMin) {
    if (startMin < 12 * 60) return "day";   // 오전 출근
    if (startMin < 16 * 60) return "mid";   // 낮 출근
    return "night";                          // 오후·야간 출근
  }

  /* 겹치지 않는 근무끼리 한 칸에 쌓는다 (출근 빠른 순, 같으면 번호 순) */
  function packLanes(blocks) {
    const sorted = [...blocks].sort((a, b) =>
      a.start - b.start || (a.no ?? 0) - (b.no ?? 0));
    const lanes = [];
    for (const b of sorted) {
      const lane = lanes.find(l => l[l.length - 1].end <= b.start);
      if (lane) lane.push(b); else lanes.push([b]);
    }
    return lanes;
  }

  /* 원본 → 화면 모델 */
  function buildView(raw) {
    const allBlocks = [];

    const days = raw.days.map(day => {
      const blocks = [];
      for (const e of raw.employees) {
        const s = e.shifts[day.date];
        if (!s) continue;
        const start = toMin(s.in), end = toMin(s.out);
        blocks.push({
          employeeId: e.id,
          name: e.name,
          no: e.no,
          hired: e.hired,
          start, end,
          inText: fmt(start),
          outText: fmt(end),
          kind: kindOf(start),
          group: e.group,                    // 블록 색 = 분류 (1 선임 · 2 일반 · 3 단기)
          handover: Boolean(s.handoverFrom), // 원본 표에는 없음 — 데이터에 생기면 ⇄ 로 그림
        });
      }
      allBlocks.push(...blocks);
      return {
        date: day.date,
        label: dayLabel(day.date),
        count: blocks.length,
        lanes: packLanes(blocks),
      };
    });

    /* 시간축: 한 주 근무 중 가장 이른 출근 ~ 가장 늦은 퇴근 (정시로 맞춤) */
    /* 근무가 하나도 없으면 08:00~24:00 */
    const minStart = allBlocks.length ? Math.min(...allBlocks.map(b => b.start)) : 8 * 60;
    const maxEnd = allBlocks.length ? Math.max(...allBlocks.map(b => b.end)) : 24 * 60;

    return {
      weekLabel: raw.weekLabel,
      period: `${dotDate(raw.week.start)} ~ ${dotDate(raw.week.end)}`,
      headcount: raw.employees.length,
      hours: { start: Math.floor(minStart / 60), end: Math.ceil(maxEnd / 60) },
      hasHandover: allBlocks.some(b => b.handover),
      days,
      table: buildTable(raw),
    };
  }

  /* 엑셀표 모양: 사람 = 줄, 날짜마다 출근/퇴근 두 칸. 시간은 원본 표기 그대로 ("7:30") */
  function buildTable(raw) {
    const dates = raw.days.map(d => {
      const dt = parseDate(d.date);
      return { date: d.date, label: `${dt.getMonth() + 1}월 ${String(dt.getDate()).padStart(2, "0")}일` };
    });
    const rows = [...raw.employees]
      .sort((a, b) => (a.no ?? 0) - (b.no ?? 0))
      .map(e => ({
        id: e.id,
        no: e.no,
        name: e.name,
        hired: e.hired || "",
        group: e.group ?? 0,
        cells: dates.map(d => e.shifts[d.date] ? { in: e.shifts[d.date].in, out: e.shifts[d.date].out } : null),
      }));
    return { weekLabel: raw.weekLabel, dates, staff: window.StaffShifts.rows(dates.map(d => d.date)), rows };
  }

  return { getWeekSchedule, buildView, fmt };
})();
