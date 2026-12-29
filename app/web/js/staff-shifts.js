/* 직원(점장·MGR) 근무를 엑셀표에 출근/퇴근 시각으로 보여 준다.
   근무 종류(Day·Night·Middle·X)는 '직원 근무 만들기'(three.js)가 저장한 것을 그대로 쓰고, 여기서는 시각만 붙인다.
   같은 저장본에 times = { 날짜: [근무|null, …] } 를 더한다. times 는 그날 근무 종류와 맞을 때만 쓰고, 없으면 기본 시각을 쓴다. */
window.StaffShifts = (function () {
  const Store = window.ScheduleStore, KEY = "cs-shift-schedule:three:v1";
  const ROLES = ["점장", "MGR", "MGR"];                      // 추가한 직원의 직책은 저장본의 roles
  const BASE = [
    { Day: ["7:00", "14:00"], Night: ["16:00", "23:00"], Middle: ["10:00", "17:00"] },
    { Day: ["7:00", "16:00"], Night: ["16:00", "25:00"], Middle: ["10:00", "19:00"] },
  ];
  const baseOf = p => BASE[p ? 1 : 0];
  const HOURS = p => (p ? 9 : 7);

  const read = () => { try { return JSON.parse(Store.DB.getItem(KEY)) || null; } catch { return null; } };
  const rowOf = (s, d) => (s && ((s.months || {})[d.slice(0, 7)] || {})[d]) || (s && (s.fixed || {})[d]) || null;
  /* 출근 시각 → 근무 종류 */
  const kindOf = sh => { if (!sh) return "X"; const m = Store.parseTime(sh.in); return m < 9 * 60 ? "Day" : m < 16 * 60 ? "Middle" : "Night"; };
  function shiftOf(s, d, p) {
    const row = rowOf(s, d), k = row && row[p];
    if (!k || k === "X") return null;
    const t = ((s.times || {})[d] || [])[p];
    if (t && kindOf(t) === k) return { in: t.in, out: t.out };
    const [a, b] = baseOf(p)[k];
    return { in: a, out: b };
  }

  /* 엑셀표 맨 위 줄들. 직원 근무를 한 번도 안 만들었으면 빈 목록 */
  function rows(dates) {
    const s = read();
    if (!s || !(Object.keys(s.months || {}).length || Object.keys(s.fixed || {}).length)) return [];
    return Array.from({ length: Math.max(3, (s.names || []).length) }, (_, p) => ({
      id: "staff" + p, role: ROLES[p] || (s.roles || [])[p] || "MGR", name: (s.names || [])[p] || "",
      cells: dates.map(d => (rowOf(s, d) ? { ...(shiftOf(s, d, p) || {}), kind: rowOf(s, d)[p] || "" } : null)),   // null = 아직 근무표가 없는 날
    }));
  }
  const isStaff = id => /^staff\d$/.test(id);
  /* 엑셀표에서 고칠 때 쓰는 모양: 근무자와 같은 { id, name, shifts, rules } */
  function get(id, date) {
    const s = read(), p = Number(id.slice(5)), sh = shiftOf(s, date, p);
    return { id, name: s.names[p], group: 1, rules: { dayHours: HOURS(p) }, shifts: sh ? { [date]: sh } : {} };
  }
  function set(id, date, shift) {
    const s = read(), p = Number(id.slice(5)), row = rowOf(s, date);
    if (!row) throw new Error("이 날은 직원 근무표가 아직 없어요. 직원 근무 만들기에서 먼저 만들어 주세요");
    s.times = s.times || {};
    const t = s.times[date] || [];
    while (t.length < s.names.length) t.push(null);
    while (row.length < s.names.length) row.push("");
    t[p] = shift;
    s.times[date] = t;
    row[p] = kindOf(shift);                                  // 캘린더의 Day·Night·Middle·X 도 함께 바뀐다
    if ((s.fixed || {})[date]) s.fixed[date][p] = row[p];
    Store.DB.setItem(KEY, JSON.stringify(s));
  }
  return { rows, isStaff, get, set };
})();
