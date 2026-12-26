/* 직원(3명) 근무표 — 계산과 검사 (화면 없음)
   근무자는 자리로 구분한다: 0 = A, 1 = B, 2 = C.  하루 = ["Day","X","Night"] 처럼 세 칸.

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
   모든 배치를 빠짐없이 따진다. 그래서 '불가능'이라고 하면 정말 없는 것이다. */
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
  function step(s, k, rule) {
    const run = s < 3 ? 0 : (s - 3) % 5 + 1, night = s >= 8;
    if (k === "X") return run === 0 ? 0 : run === MAX_RUN && rule.run ? 2 : 1;
    if (rule.run && (s === 2 || run === MAX_RUN)) return -1;
    if (rule.nd && night && k === "Day") return -1;
    return (k === "Night" ? 8 : 3) + Math.min(run, MAX_RUN - 1);
  }
  const runOf = s => (s < 3 ? 0 : (s - 3) % 5 + 1);

  /* 전월 근무에서 이어받는 처지와 그 주의 휴무 수 */
  function carry(prev, first) {
    const s = [0, 0, 0], off = [0, 0, 0], m = monday(first);
    for (const d of Object.keys(prev).sort()) prev[d].forEach((k, p) => {
      const n = step(s[p], k, { run: true, nd: false });
      s[p] = n < 0 ? step(s[p], k, { run: false, nd: false }) : n;   // 전월이 이미 규칙을 어겼어도 이어서 센다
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

  const RULE_NAMES = {
    first: "매월 1일은 C가 Day", last: "매월 말일은 B가 Night", nd: "Night 다음 날 Day 금지",
    run: "연속 근무 최대 5일, 5일 뒤 2일 휴무", debt: "이미 정해진 근무에서 이어진 5일 연속 뒤 2일 휴무", week: "주마다 휴무 정확히 2일", cap: "Day·Night 각각 13개 이하",
  };
  const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

  /* 근무표 만들기 → { days } 또는 { impossible: { at, reasons:[…], options:[…] } } */
  function plan(opt) {
    const names = opt.names || ["A", "B", "C"], offs = opt.offs || [], reasons = [];
    const base = { ...ALL, ...Object.fromEntries((opt.relax || []).map(k => [k, false])) };   // 사용자가 풀어 준 조건
    opt = { ...opt, rule: base };
    for (const o of offs) if (wd(o.date) === 6) reasons.push(`${md(o.date)}(토) ${names[o.who]} 휴무 ↔ 토요일은 전원 근무`);
    const byDate = {};
    offs.forEach(o => (byDate[o.date] = byDate[o.date] || new Set()).add(o.who));
    for (const [d, set] of Object.entries(byDate)) {
      const fix = (opt.fixed || {})[d];
      if (fix) for (const p of set) if (fix[p] !== "X") reasons.push(`${md(d)} ${names[p]} 휴무 ↔ 이미 정해진 근무 ${fix[p]}`);
      if (set.size > 1 && wd(d) !== 6) reasons.push(`${md(d)} ${[...set].map(p => names[p]).join("·")} 휴무 ↔ 하루 휴무는 1명`);
      if (set.has(2) && d.endsWith("-01")) reasons.push(`${md(d)} ${names[2]} 휴무 ↔ ${RULE_NAMES.first}`);
      if (set.has(1) && d === monthDates(opt.ym).pop()) reasons.push(`${md(d)} ${names[1]} 휴무 ↔ ${RULE_NAMES.last}`);
    }
    if (!reasons.length) {
      const a = search({ ...opt, noRun5: true });
      if (a.days) return { days: a.days };
      const b = search(opt);
      // 5일 연속이 생겼는데, 넘어온 빚만 덜면 없앨 수 있는지 알려 준다 (스스로 풀지는 않는다)
      if (b.days) return { days: b.days, tip: base.debt && search({ ...opt, noRun5: true, rule: { ...base, debt: false } }).days ? "debt" : null };
    }
    const carried = carry(opt.prev, monthDates(opt.ym)[0]).off;
    carried.forEach((n, p) => { if (n > 2) reasons.push(`첫 주에 ${names[p]} 휴무가 전월에 이미 ${n}일 ↔ ${RULE_NAMES.week}`); });
    // 불가능: 조건을 하나씩만 빼 보고, 빼면 되는 것을 알려 준다 (스스로 어기지는 않는다)
    const can = (rule, os) => {
      const o = { ...opt, offs: os, rule: { ...base, ...rule } };
      if (search({ ...o, noRun5: true }).days) return true;                       // 대개 여기서 끝난다
      if (!search({ ...o, feasible: true, rule: { ...o.rule, cap: false } }).days) return false;   // 13개 한도를 빼도 안 되면 볼 것 없음
      return !!search({ ...o, feasible: true }).days;
    };
    const options = [];
    offs.forEach((o, i) => { if (can({}, offs.filter((_, j) => j !== i))) options.push({ text: `${md(o.date)} ${names[o.who]} 지정 휴무 빼기`, off: i }); });
    if (!options.length && offs.length > 1 && can({}, [])) options.push({ text: "지정 휴무를 여러 개 함께 줄이기" });
    for (const k of ["debt", "first", "last", "cap", "week", "run", "nd"]) if (base[k] && can({ [k]: false }, offs)) options.push({ text: `'${RULE_NAMES[k]}' 조건을 이번 달만 풀기`, relax: k });
    return { impossible: { at: reasons.length ? null : search({ ...opt, feasible: true }).fail, reasons, options } };
  }

  /* 검사: 만든 방식과 상관없이 완성된 표만 보고 조건을 하나씩 따진다. 어긴 것 목록 [{ rule, date, who, text }] */
  function check({ ym, days, prev = {}, next = {}, fixed = {}, offs = [], relax = [], names = ["A", "B", "C"] }) {
    const free = (rule, date) => (rule === 3 && relax.includes("nd")) || (rule === 4 && relax.includes("week")) || (rule === 8 && relax.includes("cap")) ||
      (rule === 6 && relax.includes(date.endsWith("-01") ? "first" : "last")) || (rule === 5 && relax.includes("run")) ||
      (rule === 5 && relax.includes("debt") && date <= addDays(monthDates(ym).find(d => !fixed[d]) || date, 1));
    const out = [], dates = monthDates(ym), last = dates[dates.length - 1];
    const at = d => days[d] || prev[d] || next[d] || null;
    // 이미 정해진 날에서 생긴 것은 known 으로 구분한다 (주 휴무는 그 주가 모두 정해졌을 때만)
    const isKnown = d => (d > last ? isKnown(last) : !!fixed[d] && days[d] && String(fixed[d]) === String(days[d]));
    const bad = (rule, date, who, text) => out.push({ rule, date, who, text: `${md(date)} ${text}`, relaxed: free(rule, date),
      known: rule === 4 ? weeksOf(ym).find(w => w.includes(date)).every(d => !days[d] || isKnown(d)) : isKnown(date) });
    const cnt = (row, k) => row.filter(x => x === k).length;
    for (const d of dates) {
      const row = days[d] || [], g = wd(d), before = at(addDays(d, -1));
      if (row.length !== 3 || row.some(k => !KINDS.includes(k))) { bad(1, d, null, "근무가 비어 있음"); continue; }
      if (g === 6) {
        if (row[0] !== "Middle" || cnt(row, "Day") !== 1 || cnt(row, "Night") !== 1) bad(2, d, null, `토요일은 ${names[0]} Middle, ${names[1]}·${names[2]} Day·Night`);
      } else if (cnt(row, "Day") !== 1 || cnt(row, "Night") !== 1 || cnt(row, "X") !== 1) bad(1, d, null, "Day·Night·X 가 한 명씩이 아님");
      row.forEach((k, p) => { if (k === "Day" && before && before[p] === "Night") bad(3, d, p, `${names[p]} Night 다음 날 Day`); });
    }
    const n1 = at(addDays(last, 1));
    if (n1) n1.forEach((k, p) => { if (k === "Day" && days[last] && days[last][p] === "Night") bad(3, addDays(last, 1), p, `${names[p]} Night 다음 날 Day`); });
    for (const week of weeksOf(ym)) for (let p = 0; p < 3; p++) {
      const known = week.filter(d => at(d)), off = known.filter(d => at(d)[p] === "X").length;
      const open = week.filter(d => !at(d) && wd(d) !== 6).length;   // 아직 안 정해진 다음 달 날 중 쉴 수 있는 날
      if (off > 2 || off + open < 2) bad(4, week.find(d => days[d]), p, `주 ${names[p]} 휴무 ${off}일 (2일이어야 함)`);
    }
    for (let p = 0; p < 3; p++) {
      let run = 0, owe = 0;
      for (let d = addDays(dates[0], -7); d <= addDays(last, 7); d = addDays(d, 1)) {
        const row = at(d);
        if (!row) { if (d > last) break; run = 0; owe = 0; continue; }
        const mine = d >= dates[0];
        if (row[p] === "X") { owe = run >= MAX_RUN ? 1 : Math.max(0, owe - 1); run = 0; continue; }
        if (owe > 0 && mine) bad(5, d, p, `${names[p]} 5일 연속 근무 뒤 2일을 쉬지 않음`);
        owe = 0;
        run++;
        if (run === MAX_RUN + 1 && mine) bad(5, d, p, `${names[p]} 연속 근무 5일을 넘김`);
      }
      for (const k of ["Day", "Night"]) {
        const c = dates.filter(d => days[d] && days[d][p] === k).length;
        if (c > MAX_EACH) bad(8, last, p, `${names[p]} ${k} ${c}개 (13개 이하)`);
      }
    }
    if (days[dates[0]] && days[dates[0]][2] !== "Day") bad(6, dates[0], 2, `1일은 ${names[2]} Day`);
    if (days[last] && days[last][1] !== "Night") bad(6, last, 1, `말일은 ${names[1]} Night`);
    for (const o of offs) if (days[o.date] && days[o.date][o.who] !== "X") bad(7, o.date, o.who, `${names[o.who]} 지정 휴무인데 근무`);
    return out;
  }

  /* 인원별 합계와 우선 목표 결과 (해당 월만) */
  function stats({ ym, days, prev = {}, next = {} }) {
    const dates = monthDates(ym), at = d => days[d] || prev[d] || next[d] || null;
    return [0, 1, 2].map(p => {
      const c = Object.fromEntries(KINDS.map(k => [k, dates.filter(d => days[d] && days[d][p] === k).length]));
      let run = 0, run5 = 0, pair = 0, single = 0;
      for (let d = addDays(dates[0], -7); d <= dates[dates.length - 1]; d = addDays(d, 1)) {
        const row = at(d);
        run = row && row[p] !== "X" ? run + 1 : 0;
        if (run === MAX_RUN && d >= dates[0]) run5++;
      }
      for (const d of dates) if (days[d] && days[d][p] === "X") {
        const near = [addDays(d, -1), addDays(d, 1)].some(x => at(x) && at(x)[p] === "X");
        near ? pair++ : single++;
      }
      return { ...c, work: c.Day + c.Night + c.Middle, run5, pair, single };
    });
  }

  return { KINDS, RULE_NAMES, plan, check, stats, monthDates, weeksOf, prev7, shiftMonth, addDays, wd, monday, md };
})();
