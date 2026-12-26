/* 근무 데이터 저장소.
   - 처음에는 schedule-data.js 의 빈 상태(SCHEDULE_DATA)에서 시작한다.
   - 근무자 관리에서 고친 내용은 저장소(DB)에 저장되고,
     · 윈도우 프로그램: PC 안의 파일 (window.desktopStorage, 인터넷 전송 없음)
     · 브라우저: 이 브라우저의 localStorage
     타임블록·엑셀표·다운로드가 모두 여기서 읽는다.
   - 저장본이 깨졌거나 모양이 이상하면 원본으로 돌아간다. */
window.ScheduleStore = (function () {
  const KEY = "cs-shift-schedule:data:v1";
  const DB = window.desktopStorage || window.localStorage;   // getItem / setItem / removeItem
  const TIME_RE = /^(\d{1,2}):([0-5]\d)$/;

  const clone = o => JSON.parse(JSON.stringify(o));
  /* 처음 상태: 분류별 기본 주 근무일을 넣어서 쓴다 */
  const seed = () => {
    const d = normalize(clone(window.SCHEDULE_DATA));
    if (!d.weekLabel) d.weekLabel = autoLabel(d.week.start);
    d.employees.forEach(e => { if (e.rules.weekDays === null) e.rules.weekDays = DEFAULT_DAYS[e.group] ?? null; });
    return d;
  };

  /* "2026-12-07" 부터 7일 */
  function weekDates(start) {
    const [y, m, d] = start.split("-").map(Number);
    return Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(y, m - 1, d + i);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    });
  }

  /* 주 이름 자동: 그 주 목요일이 속한 달의 몇째 주 → "12월 2주차" */
  function autoLabel(start) {
    const [y, m, d] = start.split("-").map(Number);
    const thu = new Date(y, m - 1, d + ((4 - new Date(y, m - 1, d).getDay() + 7) % 7));
    return `${thu.getMonth() + 1}월 ${Math.ceil(thu.getDate() / 7)}주차`;
  }
  /* 그 날짜가 든 주의 월요일 */
  function mondayOf(date) {
    const [y, m, d] = date.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  /* 시간 글자 하나가 쓸 수 있는 값인지 (원본 표기: "7:30", "25:00" 까지 허용) */
  function parseTime(t) {
    const m = TIME_RE.exec(String(t ?? "").trim());
    if (!m) return null;
    const min = Number(m[1]) * 60 + Number(m[2]);
    return min <= 30 * 60 ? min : null;
  }
  const validShift = s => s && parseTime(s.in) !== null && parseTime(s.out) !== null && parseTime(s.out) > parseTime(s.in);
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  /* 근무 조건 모양 맞추기
     avail = {
       week: { "0"~"6": "off" | [{from, to}, ...] },   // 요일 번호는 getDay() (0=일). 없는 요일 = 언제든 가능
       off:  [{start, end, note}],                       // 불가능 날짜 (하루면 start = end). 이번 주 밖 날짜도 그대로 둔다
       note: "",                                          // 자유 메모
     } */
  function normalizeAvail(a) {
    const out = { week: {}, off: [], note: "" };
    if (!a || typeof a !== "object") return out;
    const week = a.week && typeof a.week === "object" ? a.week : {};
    for (let wd = 0; wd < 7; wd++) {
      const v = week[wd];
      if (v === "off") out.week[wd] = "off";
      else if (Array.isArray(v)) {
        const ranges = v
          .filter(r => r && parseTime(r.from) !== null && parseTime(r.to) !== null && parseTime(r.to) > parseTime(r.from))
          .map(r => ({ from: String(r.from).trim(), to: String(r.to).trim() }))
          .sort((x, y) => parseTime(x.from) - parseTime(y.from));
        if (ranges.length) out.week[wd] = ranges;       // 빈 목록은 '언제든'으로 본다
      }
    }
    if (Array.isArray(a.off)) {
      out.off = a.off
        .filter(o => o && DATE_RE.test(o.start || ""))
        .map(o => {
          const end = DATE_RE.test(o.end || "") && o.end >= o.start ? o.end : o.start;
          return { start: o.start, end, note: String(o.note ?? "").trim() };
        })
        .sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0));
    }
    out.note = String(a.note ?? "");
    return out;
  }

  /* 근무 한도 — 비어 있으면(null) 정하지 않음
     rules = { weekDays: 한 주에 일하는 날 수, dayHours: 하루 근무 시간 }
     하루 근무 시간이 비어 있으면 선임·일반 7시간, 단기 4시간 */
  const RULE_KEYS = { weekDays: [0, 7], dayHours: [1, 16] };   // 값의 아래·위 한도
  const DEFAULT_DAYS = { 1: 3, 2: 2, 3: 3 };                     // 분류별 기본 주 근무일
  const defaultHours = group => (Number(group) === 3 ? 4 : 7);
  function normalizeRules(r) {
    const src = r && typeof r === "object" ? { ...r } : {};
    if (src.weekDays === undefined && src.weekMaxDays !== undefined) src.weekDays = src.weekMaxDays;   // 예전 '주 최대 근무일'
    const out = {};
    for (const [k, [lo, hi]] of Object.entries(RULE_KEYS)) {
      const raw = src[k];
      const n = raw === null || raw === undefined || String(raw).trim() === "" ? NaN : Number(raw);
      out[k] = Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 2) / 2 : null;   // 0.5 단위
    }
    if (out.weekDays !== null) out.weekDays = Math.round(out.weekDays);
    return out;
  }

  /* 근무 틀 (근무 만들기 기준) — 평일·주말마다 오픈/마감 출근 시간과 인원
     plan = { weekday: { open, openCount, close, closeCount }, weekend: { … } }
     미들은 따로 정하지 않는다: 주 근무일을 채우고 남는 사람이 12·13·14시 중 하나로 들어간다
     근무 길이는 선임·일반 7시간, 단기 4시간 (마감조 단기는 마감조와 같은 때 끝남) */
  const PLAN_DEFAULT = {
    weekday: { open: "8:00", openCount: 2, close: "16:00", closeCount: 2 },
    weekend: { open: "8:00", openCount: 6, close: "16:00", closeCount: 6 },
    // 요일별 하루 최대 인원 (키 = 0 일 ~ 6 토, null = 제한 없음)
    max: { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: null, 0: null },
  };
  const startOk = t => parseTime(t) !== null && parseTime(t) + 7 * 60 <= 30 * 60;   // 7시간 뒤가 30:00 안
  function normalizePlan(p) {
    const out = {};
    for (const k of ["weekday", "weekend"]) {
      const src = p && typeof p === "object" && p[k] && typeof p[k] === "object" ? p[k] : {};
      const def = PLAN_DEFAULT[k];
      const cnt = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 50 && String(v ?? "").trim() !== "" ? n : null; };
      out[k] = {
        open: startOk(src.open) ? String(src.open).trim() : def.open,
        openCount: cnt(src.openCount) ?? def.openCount,
        close: startOk(src.close) ? String(src.close).trim() : def.close,
        closeCount: cnt(src.closeCount) ?? def.closeCount,
      };
    }
    const srcMax = p && typeof p === "object" && p.max && typeof p.max === "object" ? p.max : null;
    out.max = {};
    for (let wd = 0; wd < 7; wd++) {
      if (!srcMax) { out.max[wd] = PLAN_DEFAULT.max[wd]; continue; }
      const v = srcMax[wd], n = Math.round(Number(v));
      out.max[wd] = v === null || v === undefined || String(v).trim() === "" || !Number.isFinite(n) || n < 0 || n > 50 ? null : n;
    }
    return out;
  }

  /* 모양 맞추기: 빠진 칸 채우고, 번호는 줄 순서로 다시 매기고, 이상한 근무는 버린다.
     근무(shifts)는 날짜마다 저장해서 여러 주·여러 달을 담는다. week.start 는 '지금 보여 줄 주'일 뿐이다. */
  function normalize(data) {
    if (!data || typeof data !== "object") throw new Error("데이터가 객체가 아님");
    if (!data.week || !/^\d{4}-\d{2}-\d{2}$/.test(data.week.start || "")) throw new Error("주 시작일 없음");
    if (!Array.isArray(data.employees)) throw new Error("근무자 목록 없음");
    const dates = weekDates(data.week.start);
    data.week.end = dates[6];
    data.days = dates.map(date => ({ date }));
    data.weekLabel = String(data.weekLabel ?? "");
    data.plan = normalizePlan(data.plan);
    data.employees = data.employees.map((e, i) => {
      const shifts = {};
      for (const d of Object.keys(e.shifts && typeof e.shifts === "object" ? e.shifts : {}).sort()) {
        const s = e.shifts[d];
        if (DATE_RE.test(d) && validShift(s)) shifts[d] = { in: String(s.in).trim(), out: String(s.out).trim() };
      }
      return {
        id: String(e.id || "e" + Date.now().toString(36) + i),
        no: i + 1,
        group: Number.isFinite(Number(e.group)) && Number(e.group) > 0 ? Number(e.group) : 1,
        name: String(e.name ?? ""),
        hired: String(e.hired ?? ""),
        shifts,
        avail: normalizeAvail(e.avail),
        rules: normalizeRules(e.rules),
      };
    });
    return data;
  }

  function load() {
    try {
      const raw = DB.getItem(KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (err) {
      console.warn("저장된 근무 데이터를 읽지 못해 원본을 씁니다:", err);
    }
    return seed();
  }

  function save(data) {
    const clean = normalize(clone(data));
    DB.setItem(KEY, JSON.stringify(clean));
    return clean;
  }

  function reset() {
    DB.removeItem(KEY);
    return seed();
  }

  /* 다른 주를 보여 줄 때: 저장본은 그대로 두고 보기용 복사본만 그 주로 맞춘다 */
  function viewWeek(data, start) {
    if (!start || !DATE_RE.test(start) || start === data.week.start) return data;
    const v = clone(data);
    v.week.start = start;
    v.weekLabel = autoLabel(start);
    return normalize(v);
  }

  const isCustomized = () => DB.getItem(KEY) !== null;

  return { DB, load, save, reset, seed, normalize, normalizeAvail, normalizeRules, normalizePlan, RULE_KEYS, DEFAULT_DAYS, defaultHours, parseTime, weekDates, isCustomized, autoLabel, mondayOf, viewWeek };
})();
