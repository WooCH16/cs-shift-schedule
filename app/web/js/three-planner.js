/* 직원(3명) 근무표 — 계산과 검사 (화면 없음)
   근무자는 자리로 구분한다: 0 = A, 1 = B, 2 = C, 3부터는 추가한 직원.  하루 = ["Day","X","Night"] 처럼 사람 수만큼의 칸.
   추가한 직원의 빈 칸("")은 '아직 근무표에 없던 날'이다. 빈 날은 조건을 따지지 않는다.

   4명 이상이면 1·2 가 이렇게 바뀐다 (나머지는 같음):
     1 일~금: 매일 Day 1 · Night 1, 나머지는 Middle 또는 X     2 토요일: 전원 근무 — A 는 Middle, 나머지에서 Day·Night 한 명씩, 그 밖은 Middle

   아래는 기본 조건이다. 3·4·5·6·8 과 요일별 인원, 직원별로 안 하는 근무는 화면의 '조건 설정'에서 바꿀 수 있다 (defaultRules 참고).

   필수 조건 (절대 어기지 않음)
     1 일~금: 매일 Day 1 · Night 1 · X 1
     2 토요일: 전원 근무 — A 는 Middle, B·C 가 Day·Night
     3 Night 다음 날 Day 금지 (전월 말일 → 1일 포함)
     4 월~일 한 주마다 1인당 휴무 정확히 2일 (월 경계 주는 전월·다음 달을 합쳐서)
     5 연속 근무 최대 5일, 5일 연속이면 바로 다음 2일 휴무 (전월에서 이어진 근무 포함)
     6 매월 1일 C 가 Day, 말일 B 가 Night
     7 지정 휴무
     8 한 달에 한 사람의 Day·Night 각각 13개 이하
   우선 목표: 5일 연속 근무 없애기(필요하면 나누기) ≫ Day·Night 비슷하게 > 휴무 이틀 연속

   plan() 은 하루씩 나아가며 '같은 처지'인 경우를 하나로 합치는 방식(동적 계획법)이라
   모든 배치를 빠짐없이 따진다. 그래서 '불가능'이라고 하면 정말 없는 것이다.
   4명 이상이거나 조건을 바꿨으면 경우가 너무 많아서 좋은 것부터 골라 가며 찾는다(searchMany). 이때는 '못 찾음'이지 '없음'의 증명은 아니다. */
window.ThreePlanner = (function () {
  const KINDS = ["Day", "Night", "Middle", "X"];
  const MAX_EACH = 13, MAX_RUN = 5;

  const pad = n => String(n).padStart(2, "0");
  const iso = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  const toDate = d => { const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd); };
  const addDays = (d, n) => { const x = toDate(d); x.setDate(x.getDate() + n); return iso(x); };
  const wd = d => toDate(d).getDay();                       // 0 일 ~ 6 토
  const monday = d => addDays(d, -((wd(d) + 6) % 7));
  const monthDates = ym => { const [y, m] = ym.split("-").map(Number); return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${ym}-${pad(i + 1)}`); };
  const shiftMonth = (ym, n) => { const [y, m] = ym.split("-").map(Number); return iso(new Date(y, m - 1 + n, 1)).slice(0, 7); };
  const prev7 = ym => Array.from({ length: 7 }, (_, i) => addDays(ym + "-01", i - 7));
  /* 그 달을 덮는 주들 (월요일 시작, 1일이 든 주가 1주차) */
  const weeksOf = ym => {
    const ds = monthDates(ym), out = [];
    for (let m = monday(ds[0]); m <= ds[ds.length - 1]; m = addDays(m, 7)) out.push(Array.from({ length: 7 }, (_, i) => addDays(m, i)));
    return out;
  };

  const PERMS = [["Day", "Night", "X"], ["Day", "X", "Night"], ["Night", "Day", "X"], ["Night", "X", "Day"], ["X", "Day", "Night"], ["X", "Night", "Day"]];
  const SAT = [["Middle", "Day", "Night"], ["Middle", "Night", "Day"]];

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* 한 사람의 처지(0~13):
       0 쉬는 중(이틀째 이상) · 1 쉬는 첫날 · 2 쉬는 첫날인데 내일도 꼭 쉬어야 함(5일 연속 뒤)
       3~7 연속 1~5일째(어제 Night 아님) · 8~12 연속 1~5일째(어제 Night)
     다음 처지를 돌려준다. 안 되면 -1 */
  function step(s, k, rule, max = MAX_RUN, rest = 2) {        // max = 최대 연속 근무, rest = 다 채운 뒤 휴무 (위 번호는 max 가 5일 때)
    if (!k) return 0;                                         // 근무표에 없던 날
    const run = runOf(s, max), night = s >= 3 + max;
    if (k === "X") return run === 0 ? 0 : run === max && rule.run && rest > 1 ? 2 : 1;
    if (rule.run && (s === 2 || run === max)) return -1;
    if (rule.nd && night && k === "Day") return -1;
    return (k === "Night" ? 3 + max : 3) + Math.min(run, max - 1);
  }
  const runOf = (s, max = MAX_RUN) => (s < 3 ? 0 : (s - 3) % max + 1);

  /* ── 바꿀 수 있는 조건 ──
     need[요일 0~6] = { D, N, M }  그날 Day·Night 인원, M = 숫자 | "auto"(나머지는 Middle 또는 X) | "all"(나머지 전원 Middle = 전원 근무)
     no[직원]       = 그 직원이 안 하는 근무
     first / last / mid = 1일 Day · 말일 Night · 전원 근무일 Middle 을 맡는 직원 자리 (-1 = 안 씀) */
  function defaultRules(n = 3) {
    return {
      need: Array.from({ length: 7 }, (_, g) => ({ D: 1, N: 1, M: g === 6 ? "all" : "auto" })),
      no: Array.from({ length: n }, () => []),
      nd: true, week: true, weekOff: 2, run: true, runMax: 5, runRest: 2, cap: true, capMax: MAX_EACH, first: 2, last: 1, mid: 0,
    };
  }
  /* 저장본에서 읽은 조건을 사람 수에 맞게 다듬는다. 이상한 값은 기본값으로 */
  function normRules(r, n) {
    const b = defaultRules(n), o = r && typeof r === "object" ? r : {};
    const int = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d), yes = (v, d) => (typeof v === "boolean" ? v : d);
    return {
      need: b.need.map((x, g) => { const y = (o.need || [])[g] || {}; return { D: int(y.D, 0, 3, x.D), N: int(y.N, 0, 3, x.N), M: y.M === "auto" || y.M === "all" ? y.M : int(y.M, 0, 3, x.M) }; }),
      no: b.no.map((_, p) => ["Day", "Night", "Middle"].filter(k => ((o.no || [])[p] || []).includes(k))),
      nd: yes(o.nd, b.nd), week: yes(o.week, b.week), weekOff: int(o.weekOff, 1, 3, b.weekOff),
      run: yes(o.run, b.run), runMax: int(o.runMax, 3, 6, b.runMax), runRest: int(o.runRest, 1, 2, b.runRest),
      cap: yes(o.cap, b.cap), capMax: int(o.capMax, 1, 31, b.capMax),
      first: int(o.first, -1, n - 1, b.first), last: int(o.last, -1, n - 1, b.last), mid: int(o.mid, -1, n - 1, b.mid),
    };
  }
  const isDefault = (R, n) => JSON.stringify(R) === JSON.stringify(defaultRules(n));
  /* 직원을 뺄 때: 그 자리를 지우고 뒤 자리를 당긴다 */
  const dropPerson = (R, p) => {
    const mv = v => (v === p ? -1 : v > p ? v - 1 : v);
    return { ...R, no: R.no.filter((_, i) => i !== p), first: mv(R.first), last: mv(R.last), mid: mv(R.mid) };
  };
  const offMax = (R, g, n) => { const x = R.need[g]; return x.M === "all" ? 0 : Math.max(0, n - x.D - x.N - (x.M === "auto" ? 0 : x.M)); };   // 그 요일에 쉴 수 있는 사람 수
  const leftOff = (R, g, n) => { let c = 0; for (let x = g; x !== 0;) { x = (x + 1) % 7; if (offMax(R, x, n)) c++; } return c; };                // 그 주에 앞으로 쉴 수 있는 날 수
  const WD = "일월화수목금토";

  /* 조건끼리 부딪혀서 어느 달도 만들 수 없는 경우를 미리 찾는다 → [글] */
  function ruleProblems(R, names) {
    const n = names.length, out = [], can = k => n - R.no.filter(l => l.includes(k)).length;
    const order = [1, 2, 3, 4, 5, 6, 0], days = f => order.filter(f).map(g => WD[g]).join("·");
    const over = days(g => { const x = R.need[g]; return x.D + x.N + (typeof x.M === "number" ? x.M : 0) > n; });
    if (over) out.push(`${over}요일에 필요한 인원이 직원 ${n}명보다 많아요`);
    for (const [k, f] of [["Day", "D"], ["Night", "N"], ["Middle", "M"]]) {
      const l = days(g => typeof R.need[g][f] === "number" && R.need[g][f] > can(k));
      if (l) out.push(`${l}요일에 필요한 ${k} 인원보다 ${k}를 하는 직원이 적어요`);
    }
    R.no.forEach((l, p) => { if (l.length === 3) out.push(`${names[p]}: 할 수 있는 근무가 없어요`); });
    const all = order.some(g => R.need[g].M === "all");
    const full = days(g => R.need[g].M === "all" && n - can("Middle") > R.need[g].D + R.need[g].N);
    if (full) out.push(`${full}요일은 전원 근무인데 Middle을 안 하는 직원이 너무 많아요`);
    if (all && R.mid >= 0 && R.no[R.mid].includes("Middle")) out.push(`전원 근무일 Middle을 맡은 ${names[R.mid]} 님이 Middle을 안 해요`);
    if (R.first >= 0 && R.no[R.first].includes("Day")) out.push(`1일 Day를 맡은 ${names[R.first]} 님이 Day를 안 해요`);
    if (R.last >= 0 && R.no[R.last].includes("Night")) out.push(`말일 Night를 맡은 ${names[R.last]} 님이 Night를 안 해요`);
    if (R.nd && R.first >= 0 && R.first === R.last) out.push(`말일 Night와 1일 Day를 모두 ${names[R.first]} 님이 맡으면 Night 다음 날 Day가 돼요. 한 명을 바꿔 주세요`);
    if (R.week && !out.length) {
      const work = n * (7 - R.weekOff), min = R.need.reduce((a, _, g) => a + n - offMax(R, g, n), 0), max = R.need.reduce((a, x) => a + (typeof x.M === "number" ? x.D + x.N + x.M : n), 0);
      const open = R.need.filter((_, g) => offMax(R, g, n)).length;
      if (open < R.weekOff) out.push(`한 주에 쉴 수 있는 날이 ${open}일뿐이라 ${R.weekOff}일씩 쉴 수 없어요`);
      else if (min > work) out.push(`한 주에 필요한 근무는 ${min}번인데, ${R.weekOff}일씩 쉬면 ${work}번밖에 못 채워요`);
      else if (max < work) out.push(`한 주 근무 자리가 ${max}번뿐이라, 한 사람이 ${R.weekOff}일만 쉬면 ${work - max}번이 남아요. 휴무를 늘리거나 Middle을 늘려 주세요`);
    }
    return out;
  }
  /* 기본값과 다른 조건들 → [되돌리는 말, 되돌린 값] */
  function changes(R, names) {
    const b = defaultRules(names.length), out = [], diff = k => JSON.stringify(R[k]) !== JSON.stringify(b[k]);
    R.no.forEach((l, p) => { if (l.length) out.push([`${names[p]} 님도 ${l.join("·")} 하기`, { no: R.no.map((x, i) => (i === p ? [] : x)) }]); });
    if (R.week && R.weekOff === 1 && R.run && (R.runMax < 6 || R.runRest > 1)) out.push(["연속 근무를 최대 6일, 다 채우면 1일 휴무로 바꾸기", { runMax: 6, runRest: 1 }]);   // 주 1일만 쉬면 6일 연속이 생길 수밖에 없다
    if (R.run && diff("runMax")) out.push([`최대 연속 근무를 ${b.runMax}일로 되돌리기`, { runMax: b.runMax }]);
    if (R.week && diff("weekOff")) out.push([`한 주 휴무를 ${b.weekOff}일로 되돌리기`, { weekOff: b.weekOff }]);
    if (R.cap && diff("capMax")) out.push([`Day·Night 최대 개수를 ${b.capMax}개로 되돌리기`, { capMax: b.capMax }]);
    if (diff("need")) out.push(["요일별 인원을 기본값으로 되돌리기", { need: b.need }]);
    if (R.first >= 0 && diff("first")) out.push([`1일 Day를 ${names[b.first]} 님으로 되돌리기`, { first: b.first }]);
    if (R.last >= 0 && diff("last")) out.push([`말일 Night를 ${names[b.last]} 님으로 되돌리기`, { last: b.last }]);
    if (R.mid >= 0 && diff("mid")) out.push([`전원 근무일 Middle을 ${names[b.mid]} 님으로 되돌리기`, { mid: b.mid }]);
    return out;
  }
  const ruleName = (k, R, names) => ({
    first: `매월 1일은 ${names[R.first]} Day`, last: `매월 말일은 ${names[R.last]} Night`, nd: "Night 다음 날 Day 금지",
    run: `연속 근무 최대 ${R.runMax}일, ${R.runMax}일 뒤 ${R.runRest}일 휴무`, debt: `이미 정해진 근무에서 이어진 ${R.runMax}일 연속 뒤 ${R.runRest}일 휴무`,
    week: `주마다 휴무 정확히 ${R.weekOff}일`, cap: `Day·Night 각각 ${R.capMax}개 이하`,
  }[k]);
  /* 화면과 엑셀에 적는 규칙 목록 */
  function ruleTexts(R, names) {
    const n = names.length, out = [], groups = new Map(), three = n === 3 && isDefault(R, 3);
    R.need.forEach((x, g) => { const k = JSON.stringify(x); groups.set(k, [...(groups.get(k) || []), g]); });
    for (const [k, gs] of groups) {
      const x = JSON.parse(k), run = gs.length > 2 && gs[gs.length - 1] - gs[0] === gs.length - 1;
      const day = gs.length === 7 ? "" : (run ? `${WD[gs[0]]}~${WD[gs[gs.length - 1]]}` : gs.map(g => WD[g]).join("·") + "요일") + ": ", dn = `Day ${x.D}명, Night ${x.N}명`;
      const mid = R.mid >= 0 ? `${names[R.mid]} Middle, ` : "";
      out.push(day + (x.M === "all" ? (three ? `전원 근무 (${names[0]} Middle, ${names[1]}·${names[2]} Day·Night)` : `전원 근무 (${mid}${dn}, 그 밖은 Middle)`)
        : `${run || gs.length === 7 ? "매일 " : ""}${dn}, ` + (three ? "X 1명" : x.M === "auto" ? "나머지는 Middle 또는 X" : `Middle ${x.M}명, 나머지는 X`)));
    }
    R.no.forEach((l, p) => { if (l.length) out.push(`${names[p]}: ${l.join("·")} 안 함`); });
    if (R.nd) out.push("Night 다음 날 Day 금지 (전월 말일 → 1일 포함)");
    if (R.week) out.push(`주 ${7 - R.weekOff}일: 월~일 한 주마다 1인당 휴무 정확히 ${R.weekOff}일`);
    if (R.run) out.push(`연속 근무 최대 ${R.runMax}일, ${R.runMax}일 연속 근무하면 바로 다음 ${R.runRest}일 휴무`);
    const ends = [R.first >= 0 ? `매월 1일 ${names[R.first]} Day` : "", R.last >= 0 ? `매월 말일 ${names[R.last]} Night` : ""].filter(Boolean).join(", ");
    if (ends) out.push(ends);
    out.push("지정 휴무 준수");
    if (R.cap) out.push(`한 달에 한 사람의 Day, Night는 각각 ${R.capMax}개 이하`);
    out.push("전월·다음 달 날짜는 참고 표시(합계 제외)" + (R.week ? `, 주 ${7 - R.weekOff}일은 해당 주 전체 기준` : ""));
    return out;
  }
  /* 근무표·엑셀의 '점검' 칸: 그날 Day·Night 인원과 Night 다음 날 Day 만 본다 */
  function dayOk(R, d, row, before) {
    const x = R.need[wd(d)], c = k => row.filter(v => v === k).length;
    return c("Day") === x.D && c("Night") === x.N && !(R.nd && row.some((k, p) => k === "Day" && before && before[p] === "Night"));
  }

  /* 전월 근무에서 이어받는 처지와 그 주의 휴무 수 */
  function carry(prev, first, n = 3, max = MAX_RUN, rest = 2) {
    const s = Array(n).fill(0), off = Array(n).fill(0), m = monday(first);
    for (const d of Object.keys(prev).sort()) prev[d].forEach((k, p) => {
      const n = step(s[p], k, { run: true, nd: false }, max, rest);
      s[p] = n < 0 ? step(s[p], k, { run: false, nd: false }, max, rest) : n;   // 전월이 이미 규칙을 어겼어도 이어서 센다
      if (d >= m && k === "X") off[p]++;
    });
    return { s, off };
  }

  /* debt = 이미 정해진 근무(전월·고정된 날)에서 넘어온 '5일 연속 뒤 2일 휴무'. 풀면 그때만 하루 쉬어도 된다 */
  const ALL = { nd: true, week: true, run: true, first: true, last: true, off: true, cap: true, debt: true };

  /* opt = { ym, prev:{날짜:[3]}, next:{날짜:[3]}, fixed:{날짜:[3]}, offs:[{date, who}], seed, rule, noRun5 }
       fixed = 이번 달 안에서 이미 정해진 날. 조건과 달라도 바꾸지 않고, 그 뒤부터 조건을 맞춘다
     → { days } 또는 { fail: 처음 막힌 날짜 } */
  function search({ ym, prev, next = {}, fixed = {}, offs = [], seed = 1, rule = ALL, noRun5 = false, feasible = false }) {
    const dates = monthDates(ym), last = dates[dates.length - 1], inMonth = new Set(dates);
    // 말일이 든 주와 그다음 주까지 함께 짜 본다 (이번 달 끝 때문에 다음 달을 못 짜는 일이 없게).
    // 다음 달이 이미 있으면 그 근무는 그대로 둔다. 달 밖 날짜는 계산에만 쓰고 돌려주지 않는다
    const end = addDays(monday(last), 13);
    const all = [...dates];
    for (let d = addDays(last, 1); d <= end; d = addDays(d, 1)) all.push(d);
    const offOn = d => rule.off ? offs.filter(o => o.date === d).map(o => o.who) : [];
    const rand = rng(seed), c0 = carry(prev, dates[0]);

    // 처지를 숫자 하나로: 사람마다 (처지 13 × 그 주 휴무 3), A·B 의 Day·Night 수(C 는 나머지), 5일 연속 횟수
    const pack = (s, w, n, f) => {
      let k = 0;
      for (let p = 0; p < 3; p++) k = k * 39 + s[p] * 3 + w[p];
      if (!feasible || rule.cap) for (let i = 0; i < 4; i++) k = k * 32 + n[i];
      if (!noRun5 && !feasible) for (let p = 0; p < 3; p++) k = k * 7 + f[p];
      return k;
    };
    let layer = new Map([[pack(c0.s, c0.off, [0, 0, 0, 0], [0, 0, 0]), { c: 0, s: c0.s, w: c0.off.map(x => Math.min(x, 2)), n: [0, 0, 0, 0], f: [0, 0, 0], from: null, day: null }]]);
    let count = 0, begun = false;                             // begun = 새로 짜는 첫날을 지났나
    for (const d of all) {
      const g = wd(d), mine = inMonth.has(d), rest = offOn(d), known = mine ? fixed[d] : next[d];
      let list = g === 6 ? SAT : PERMS;
      if (known) list = [known];
      else {
        if (rule.first && d.endsWith("-01")) list = list.filter(x => x[2] === "Day");
        if (rule.last && d === last) list = list.filter(x => x[1] === "Night");
        if (rest.length) list = list.filter(x => rest.every(p => x[p] === "X"));
      }
      if (mine) count++;
      const ease = !rule.debt && !known && !begun;            // 새로 짜는 첫날에만 넘어온 빚을 덜어 준다
      if (!known) begun = true;
      const nextLayer = new Map();
      for (const st of layer.values()) for (const day of list) {
        const s = [0, 0, 0], w = [0, 0, 0], f = st.f.slice(), n = st.n.slice();
        let ok = true, c = st.c + (feasible ? 0 : rand() * 0.01);
        for (let p = 0; p < 3 && ok; p++) {
          const k = day[p];
          const from = ease && st.s[p] === 2 ? 1 : st.s[p];
          let t = step(from, k, rule);
          if (ease && t === 2) t = 1;
          if (t < 0 && known) t = step(st.s[p], k, { run: false, nd: false });
          if (t < 0) { ok = false; break; }
          if (runOf(t) === MAX_RUN && k !== "X") {
            if (noRun5 && !known) { ok = false; break; }
            if (mine) { c += 1000 * (2 * f[p] + 1); f[p] = Math.min(f[p] + 1, 6); }   // 제곱으로 늘어서 한 사람에게 몰리지 않는다
          }
          if (k !== "X" && from === 1) c += 4;         // 하루짜리 휴무
          s[p] = t;
          w[p] = (g === 1 ? 0 : st.w[p]) + (k === "X" ? 1 : 0);
          if (rule.week && !known) {
            const left = g === 0 ? 0 : g === 6 ? 1 : 6 - g;   // 이번 주에 앞으로 쉴 수 있는 날 (토요일은 전원 근무)
            if (w[p] > 2 || w[p] + left < 2) { ok = false; break; }
          } else w[p] = Math.min(w[p], 2);
          if (mine) {
            if (p < 2) { if (k === "Day") n[p * 2]++; else if (k === "Night") n[p * 2 + 1]++; }
          }
        }
        if (!ok) continue;
        if (rule.cap) {
          const dc = count - n[0] - n[2], nc = count - n[1] - n[3];
          if (Math.max(...n, dc, nc) > MAX_EACH) continue;
        }
        const key = pack(s, w, n, f), old = nextLayer.get(key);
        if (!old || c < old.c) nextLayer.set(key, { c, s, w, n, f, from: st, day });
      }
      if (!nextLayer.size) return { fail: d };
      layer = nextLayer;
    }
    let best = null, bestC = Infinity;
    for (const st of layer.values()) {
      const n = st.n, D = [n[0], n[2], count - n[0] - n[2]], N = [n[1], n[3], count - n[1] - n[3]];
      const c = st.c + 3 * D.reduce((a, x, p) => a + (x - N[p]) ** 2, 0) + (D[1] - D[2]) ** 2 + (N[1] - N[2]) ** 2;
      if (c < bestC) { bestC = c; best = st; }
    }
    const seq = [];
    for (let st = best; st.day; st = st.from) seq.push(st.day);
    seq.reverse();
    return { days: Object.fromEntries(all.map((d, i) => [d, seq[i]]).filter(([d]) => inMonth.has(d))) };
  }

  /* 4명 이상이거나 조건을 바꿨을 때: 날마다 가능한 배치를 넓혀 가되, 점수가 좋은 처지만 남긴다 */
  function searchMany({ ym, prev, next = {}, fixed = {}, offs = [], names, R, seed = 1, rule = ALL, noRun5 = false, quick = false }) {
    const n = names.length, dates = monthDates(ym), last = dates[dates.length - 1], inMonth = new Set(dates), first = dates[0];
    const end = addDays(monday(last), 13), all = [...dates];
    for (let d = addDays(last, 1); d <= end; d = addDays(d, 1)) all.push(d);
    const rand = rng(seed), people = [...Array(n).keys()];
    const RUN = R.runMax, REST = R.runRest, W = R.weekOff + 1, SW = (3 + 2 * RUN) * W, c0 = carry(prev, first, n, RUN, REST);   // 처지 가짓수 × 그 주 휴무 수
    const D = 0, N = 1, M = 2, X = 3, NAME = ["Day", "Night", "Middle", "X"];
    /* 그 요일에 가능한 배치 전부: 인원, 직원별 안 하는 근무, 전원 근무일 Middle 담당 */
    const lists = R.need.map(({ D: d, N: e, M: mm }) => {
      const out = [], o = Array(n).fill(X), cnt = [0, 0, 0, 0];
      const fill = p => {
        if (p === n) { if (cnt[D] === d && cnt[N] === e && (mm === "auto" || (mm === "all" ? !cnt[X] : cnt[M] === mm))) out.push(o.slice()); return; }
        for (const k of mm === "all" && p === R.mid ? [M] : [D, N, M, X]) {
          if ((k !== X && R.no[p].includes(NAME[k])) || (k === D && cnt[D] >= d) || (k === N && cnt[N] >= e)) continue;
          o[p] = k;
          cnt[k]++;
          fill(p + 1);
          cnt[k]--;
        }
      };
      fill(0);
      return out;
    });
    const keep = Math.max(120, Math.floor((quick ? 4e5 : 3e6) / (all.length * Math.max(1, ...lists.map(l => l.length)))));
    const both = people.map(p => !R.no[p].includes("Day") && !R.no[p].includes("Night")), dnMen = people.filter(p => !R.no[p].includes("Day") || !R.no[p].includes("Night"));
    const rate = st => {          // 고르게: 각자 Day≈Night, 사람끼리 Day+Night 비슷하게
      const dn = people.map(p => st.n[p * 2] + st.n[p * 2 + 1]), avg = dnMen.reduce((a, p) => a + dn[p], 0) / (dnMen.length || 1);
      return dnMen.reduce((a, p) => a + (both[p] ? 3 * (st.n[p * 2] - st.n[p * 2 + 1]) ** 2 : 0) + (dn[p] - avg) ** 2, 0);
    };
    /* 날마다 정해 둘 것: 이미 정해진 근무, 사람마다 할 수 있는 근무, 첫 주를 셀 수 있는지 */
    const early = [];
    for (let d = monday(first); d < first; d = addDays(d, 1)) early.push(d);
    let loose = people.map(p => early.some(d => !(prev[d] || [])[p])), begun = false;   // 근무표에 없던 날이 낀 주는 넘치는지만 본다
    const info = all.map(d => {
      const g = wd(d), mine = inMonth.has(d), known = mine ? fixed[d] : next[d];
      const rest = rule.off && !known ? offs.filter(o => o.date === d).map(o => o.who) : [];
      if (g === 1) loose = people.map(() => false);
      if (known) loose = people.map(p => loose[p] || !known[p]);
      const it = { d, g, mine, known, loose, ease: !rule.debt && !known && !begun, left: leftOff(R, g, n) };
      if (!known) begun = true;
      let list = known ? [people.map(p => (known[p] ? NAME.indexOf(known[p]) : -1))] : lists[g];
      if (!known) {
        if (rule.first && d.endsWith("-01")) list = list.filter(o => o[R.first] === D);
        if (rule.last && d === last) list = list.filter(o => o[R.last] === N);
        if (rest.length) list = list.filter(o => rest.every(p => o[p] === X));
      }
      it.list = list;
      it.may = people.map(p => [...new Set(list.map(o => o[p]))]);
      return it;
    });
    /* 한 사람이 처지 s · 그 주 휴무 w 에서 근무 i 를 하면 → 다음 처지와 벌점. 안 되면 null */
    const move = (it, p, s, w, i) => {
      if (i < 0) return { t: 0, w: 0, c: 0, f: 0 };
      const k = NAME[i], from = it.ease && s === 2 ? 1 : s;
      let t = step(from, k, rule, RUN, REST), c = 0, f = 0;
      if (it.ease && t === 2) t = 1;
      if (t < 0 && it.known) t = step(s, k, { run: false, nd: false }, RUN, REST);
      if (t < 0) return null;
      if (rule.run && runOf(t, RUN) === RUN && k !== "X") { if (noRun5 && !it.known) return null; if (it.mine) { f = 1; c += 1000; } }
      if (k !== "X" && from === 1) c += 4;
      let v = (it.g === 1 ? 0 : w) + (k === "X" ? 1 : 0);
      if (rule.week && !it.known) { if (v >= W || (!it.loose[p] && v + it.left < R.weekOff)) return null; } else v = Math.min(v, R.weekOff);
      return { t, w: v, c, f };
    };
    /* 앞날 내다보기: 그 사람 혼자만 생각했을 때 끝까지 가는 가장 작은 벌점 (못 가면 Infinity).
       이것이 없으면 며칠 뒤에 막힐 길을 좋은 길로 잘못 고른다 */
    const ahead = people.map(p => {
      let h = new Float64Array(SW);
      const out = [h];
      for (let i = all.length - 1; i >= 0; i--) {
        const cur = new Float64Array(SW).fill(Infinity);
        for (let s = 0; s < 3 + 2 * RUN; s++) for (let w = 0; w < W; w++) for (const k of info[i].may[p]) {
          const m = move(info[i], p, s, w, k);
          if (m) cur[s * W + w] = Math.min(cur[s * W + w], m.c + h[m.t * W + m.w]);
        }
        out.push(h = cur);
      }
      return out.reverse();                                   // ahead[p][i] = i 번째 날을 맞기 전
    });

    let layer = [{ c: 0, s: c0.s, w: c0.off.map(x => Math.min(x, R.weekOff)), n: Array(n * 2).fill(0), f: Array(n).fill(0), from: null, day: null }];
    for (let i = 0; i < all.length; i++) {
      const it = info[i], best = new Map();
      for (const st of layer) {
        // 사람마다 근무별 다음 처지를 한 번만 셈해 둔다 (한 사람에게 5일 연속이 몰리면 벌점이 커진다)
        const go = people.map(p => [0, 1, 2, 3].map(k => {
          if (it.mine && rule.cap && k < 2 && !it.known && st.n[p * 2 + k] >= R.capMax) return null;
          const m = move(it, p, st.s[p], st.w[p], k);
          if (!m) return null;
          const h = ahead[p][i + 1][m.t * W + m.w];
          return h === Infinity ? null : { ...m, c: m.c + (m.f ? 2000 * st.f[p] : 0), h };
        }));
        for (const o of it.list) {
          let key = 0, c = st.c + rand() * 0.5, h = 0, ok = true;
          for (const p of people) {
            const m = o[p] < 0 ? { t: 0, w: 0, c: 0, h: ahead[p][i + 1][0] } : go[p][o[p]];
            if (!m) { ok = false; break; }
            key = key * SW + m.t * W + m.w;
            c += m.c;
            h += m.h;
          }
          if (!ok) continue;
          const nn = st.n.slice();
          if (it.mine) for (const p of people) if (o[p] === D || o[p] === N) nn[p * 2 + o[p]]++;
          const r = c + h + rate({ n: nn }), old = best.get(key);
          if (!old || r < old.r) best.set(key, { r, c, n: nn, o, st, go });
        }
      }
      if (!best.size) return { fail: it.d };
      layer = [...best.values()].sort((a, b) => a.r - b.r).slice(0, keep).map(x => ({
        c: x.c, n: x.n, from: x.st, day: x.o.map(k => (k < 0 ? "" : NAME[k])),
        s: people.map(p => (x.o[p] < 0 ? 0 : x.go[p][x.o[p]].t)), w: people.map(p => (x.o[p] < 0 ? 0 : x.go[p][x.o[p]].w)),
        f: people.map(p => x.st.f[p] + (x.o[p] < 0 ? 0 : x.go[p][x.o[p]].f)),
      }));
    }
    const seq = [];
    for (let st = layer.reduce((a, b) => (a.c + rate(a) <= b.c + rate(b) ? a : b)); st.day; st = st.from) seq.push(st.day);
    seq.reverse();
    return { days: Object.fromEntries(all.map((d, i) => [d, seq[i]]).filter(([d]) => inMonth.has(d))) };
  }

  const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

  /* 근무표 만들기 → { days } 또는 { impossible: { at, reasons:[…], options:[…] } } */
  function plan(opt) {
    const names = opt.names || ["A", "B", "C"], n = names.length, offs = opt.offs || [], R = normRules(opt.rules, n), reasons = ruleProblems(R, names);
    if (reasons.length) return { impossible: { at: null, reasons, options: [], rules: true } };      // 조건끼리 부딪힘: 어느 달이든 안 된다
    const many = n > 3 || !isDefault(R, n), find = many ? searchMany : search;
    const on = { nd: R.nd, week: R.week, run: R.run, first: R.first >= 0, last: R.last >= 0, cap: R.cap, off: true, debt: R.run && R.runRest > 1 };
    const base = { ...on, ...Object.fromEntries((opt.relax || []).map(k => [k, false])) };   // 사용자가 풀어 준 조건
    opt = { ...opt, names, R, rule: base };
    for (const o of offs) if (!offMax(R, wd(o.date), n)) reasons.push(`${md(o.date)}(${WD[wd(o.date)]}) ${names[o.who]} 휴무 ↔ ${WD[wd(o.date)]}요일은 전원 근무`);
    const byDate = {};
    offs.forEach(o => (byDate[o.date] = byDate[o.date] || new Set()).add(o.who));
    for (const [d, set] of Object.entries(byDate)) {
      const fix = (opt.fixed || {})[d];
      if (fix) for (const p of set) if (fix[p] && fix[p] !== "X") reasons.push(`${md(d)} ${names[p]} 휴무 ↔ 이미 정해진 근무 ${fix[p]}`);
      const most = offMax(R, wd(d), n);
      if (most && set.size > most) reasons.push(`${md(d)} ${[...set].map(p => names[p]).join("·")} 휴무 ↔ 하루 휴무는 ${most}명까지`);
      if (base.first && set.has(R.first) && d.endsWith("-01")) reasons.push(`${md(d)} ${names[R.first]} 휴무 ↔ ${ruleName("first", R, names)}`);
      if (base.last && set.has(R.last) && d === monthDates(opt.ym).pop()) reasons.push(`${md(d)} ${names[R.last]} 휴무 ↔ ${ruleName("last", R, names)}`);
    }
    if (!reasons.length) {
      const a = find({ ...opt, noRun5: true });
      if (a.days) return { days: a.days };
      const b = find(opt);
      // 5일 연속이 생겼는데, 넘어온 빚만 덜면 없앨 수 있는지 알려 준다 (스스로 풀지는 않는다)
      if (b.days) return { days: b.days, tip: base.debt && find({ ...opt, noRun5: true, rule: { ...base, debt: false } }).days ? "debt" : null };
    }
    const carried = carry(opt.prev, monthDates(opt.ym)[0], n, R.runMax, R.runRest).off;
    if (base.week) carried.forEach((c, p) => { if (c > R.weekOff) reasons.push(`첫 주에 ${names[p]} 휴무가 전월에 이미 ${c}일 ↔ ${ruleName("week", R, names)}`); });
    // 불가능: 조건을 하나씩만 빼 보고, 빼면 되는 것을 알려 준다 (스스로 어기지는 않는다)
    const can = (rule, os) => {
      const o = { ...opt, offs: os, rule: { ...base, ...rule }, quick: true };      // 여러 번 찾아야 하므로 빠르게
      if (find({ ...o, noRun5: true }).days) return true;                         // 대개 여기서 끝난다
      if (many) return !!find(o).days;
      if (!search({ ...o, feasible: true, rule: { ...o.rule, cap: false } }).days) return false;   // 13개 한도를 빼도 안 되면 볼 것 없음
      return !!search({ ...o, feasible: true }).days;
    };
    const options = [];
    offs.forEach((o, i) => { if (can({}, offs.filter((_, j) => j !== i))) options.push({ text: `${md(o.date)} ${names[o.who]} 지정 휴무 빼기`, off: i }); });
    if (!options.length && offs.length > 1 && can({}, [])) options.push({ text: "지정 휴무를 여러 개 함께 줄이기" });
    // 바꾼 조건을 하나씩 기본값으로 되돌려 보고, 되는 것을 알려 준다
    if (!isDefault(R, n)) for (const [text, part] of changes(R, names)) {
      const back = { ...R, ...part }, was = opt;
      if (ruleProblems(back, names).length) continue;
      opt = { ...was, R: back };
      if (can({ first: base.first && back.first >= 0, last: base.last && back.last >= 0 }, offs)) options.push({ text: `조건 설정에서 ${text}`, rules: back });
      opt = was;
    }
    for (const k of ["debt", "first", "last", "cap", "week", "run", "nd"]) if (base[k] && can({ [k]: false }, offs)) options.push({ text: `'${ruleName(k, R, names)}' 조건을 이번 달만 풀기`, relax: k });
    return { impossible: { custom: !isDefault(R, n), at: reasons.length ? null : find({ ...opt, feasible: true }).fail, reasons, options, unsure: many && !reasons.length } };
  }

  /* 검사: 만든 방식과 상관없이 완성된 표만 보고 조건을 하나씩 따진다. 어긴 것 목록 [{ rule, date, who, text }] */
  function check({ ym, days, prev = {}, next = {}, fixed = {}, offs = [], relax = [], names = ["A", "B", "C"], rules = null }) {
    const free = (rule, date) => (rule === 3 && relax.includes("nd")) || (rule === 4 && relax.includes("week")) || (rule === 8 && relax.includes("cap")) ||
      (rule === 6 && relax.includes(date.endsWith("-01") ? "first" : "last")) || (rule === 5 && relax.includes("run")) ||
      (rule === 5 && relax.includes("debt") && date <= addDays(monthDates(ym).find(d => !fixed[d]) || date, 1));
    const out = [], dates = monthDates(ym), last = dates[dates.length - 1];
    const at = d => days[d] || prev[d] || next[d] || null;
    // 이미 정해진 날에서 생긴 것은 known 으로 구분한다 (주 휴무는 그 주가 모두 정해졌을 때만)
    const isKnown = d => (d > last ? isKnown(last) : !!fixed[d] && !!days[d] && fixed[d].every((k, p) => !k || k === days[d][p]));
    const n = names.length, R = normRules(rules, n), plain = isDefault(R, n);
    const bad = (rule, date, who, text) => out.push({ rule, date, who, text: `${md(date)} ${text}`, relaxed: free(rule, date),
      known: rule === 4 ? weeksOf(ym).find(w => w.includes(date)).every(d => !days[d] || isKnown(d)) : isKnown(date) });
    const cnt = (row, k) => row.filter(x => x === k).length;
    for (const d of dates) {
      const row = days[d] || [], g = wd(d), before = at(addDays(d, -1)), here = row.filter(Boolean).length;   // here = 그날 근무표에 있는 사람 수
      if (row.length > n || [0, 1, 2].some(p => !KINDS.includes(row[p])) || row.some(k => k && !KINDS.includes(k))) { bad(1, d, null, "근무가 비어 있음"); continue; }
      const x = R.need[g], full = x.M === "all", c = KINDS.map(k => cnt(row, k));
      if (c[0] !== x.D || c[1] !== x.N || (typeof x.M === "number" && c[2] !== x.M) || (plain && !full && here === 3 && c[3] !== 1) || (full && (c[3] || (R.mid >= 0 && row[R.mid] && row[R.mid] !== "Middle"))))
        bad(full ? 2 : 1, d, null, `(${WD[g]}) Day ${x.D}명·Night ${x.N}명` + (full ? `, 나머지 전원 Middle${R.mid >= 0 ? ` (${names[R.mid]} Middle)` : ""}` : typeof x.M === "number" ? `·Middle ${x.M}명` : plain && here === 3 ? "·X 1명" : "") + "이 아님");
      row.forEach((k, p) => {
        if (R.nd && k === "Day" && before && before[p] === "Night") bad(3, d, p, `${names[p]} Night 다음 날 Day`);
        if (R.no[p] && R.no[p].includes(k)) bad(9, d, p, `${names[p]} ${k} 안 하는 직원`);
      });
    }
    const n1 = at(addDays(last, 1));
    if (n1 && R.nd) n1.forEach((k, p) => { if (k === "Day" && days[last] && days[last][p] === "Night") bad(3, addDays(last, 1), p, `${names[p]} Night 다음 날 Day`); });
    if (R.week) for (const week of weeksOf(ym)) for (let p = 0; p < n; p++) {
      const known = week.filter(d => at(d)), off = known.filter(d => at(d)[p] === "X").length;
      const open = week.filter(d => !at(d) && offMax(R, wd(d), n)).length;   // 아직 안 정해진 다음 달 날 중 쉴 수 있는 날
      const blank = known.some(d => !at(d)[p]);                      // 아직 근무표에 없던 날이 낀 주는 넘치는지만 본다
      if (off > R.weekOff || (!blank && off + open < R.weekOff)) bad(4, week.find(d => days[d]), p, `주 ${names[p]} 휴무 ${off}일 (${R.weekOff}일이어야 함)`);
    }
    for (let p = 0; p < n; p++) {
      let run = 0, owe = 0;
      if (R.run) for (let d = addDays(dates[0], -7); d <= addDays(last, 7); d = addDays(d, 1)) {
        const row = at(d);
        if (!row) { if (d > last) break; run = 0; owe = 0; continue; }
        const mine = d >= dates[0];
        if (!row[p]) { run = 0; owe = 0; continue; }
        if (row[p] === "X") { owe = run >= R.runMax ? R.runRest - 1 : Math.max(0, owe - 1); run = 0; continue; }
        if (owe > 0 && mine) bad(5, d, p, `${names[p]} ${R.runMax}일 연속 근무 뒤 ${R.runRest}일을 쉬지 않음`);
        owe = 0;
        run++;
        if (run === R.runMax + 1 && mine) bad(5, d, p, `${names[p]} 연속 근무 ${R.runMax}일을 넘김`);
      }
      if (R.cap) for (const k of ["Day", "Night"]) {
        const c = dates.filter(d => days[d] && days[d][p] === k).length;
        if (c > R.capMax) bad(8, last, p, `${names[p]} ${k} ${c}개 (${R.capMax}개 이하)`);
      }
    }
    const duty = (d, p, k, t) => { if (p >= 0 && days[d] && days[d][p] && days[d][p] !== k) bad(6, d, p, `${t}은 ${names[p]} ${k}`); };
    duty(dates[0], R.first, "Day", "1일");
    duty(last, R.last, "Night", "말일");
    for (const o of offs) if (days[o.date] && days[o.date][o.who] && days[o.date][o.who] !== "X") bad(7, o.date, o.who, `${names[o.who]} 지정 휴무인데 근무`);
    return out;
  }

  /* 인원별 합계와 우선 목표 결과 (해당 월만) */
  function stats({ ym, days, prev = {}, next = {}, count = 3, runMax = MAX_RUN }) {
    const dates = monthDates(ym), at = d => days[d] || prev[d] || next[d] || null;
    return [...Array(count).keys()].map(p => {
      const c = Object.fromEntries(KINDS.map(k => [k, dates.filter(d => days[d] && days[d][p] === k).length]));
      let run = 0, run5 = 0, pair = 0, single = 0;
      for (let d = addDays(dates[0], -7); d <= dates[dates.length - 1]; d = addDays(d, 1)) {
        const row = at(d);
        run = row && row[p] && row[p] !== "X" ? run + 1 : 0;
        if (run === runMax && d >= dates[0]) run5++;
      }
      for (const d of dates) if (days[d] && days[d][p] === "X") {
        const near = [addDays(d, -1), addDays(d, 1)].some(x => at(x) && at(x)[p] === "X");
        near ? pair++ : single++;
      }
      return { ...c, work: c.Day + c.Night + c.Middle, run5, pair, single };
    });
  }

  return { KINDS, RULE_KEYS: ["debt", "first", "last", "cap", "week", "run", "nd"], defaultRules, normRules, dropPerson, offMax, ruleProblems, ruleName, ruleTexts, dayOk, plan, check, stats, monthDates, weeksOf, prev7, shiftMonth, addDays, wd, monday, md };
})();
