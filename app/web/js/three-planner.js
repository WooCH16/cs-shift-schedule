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
     first / last / mid = 1일 Day · 말일 Night · 전원 근무일 Middle 을 맡는 직원 자리 (-1 = 안 씀)
     more           = 덧붙인 조건들 (MORE 참고). 문장으로 넣는 조건은 three-talk.js 가 이 모양으로 바꾼다 */
  function defaultRules(n = 3) {
    return {
      need: Array.from({ length: 7 }, (_, g) => ({ D: 1, N: 1, M: g === 6 ? "all" : "auto" })),
      no: Array.from({ length: n }, () => []),
      nd: true, week: true, weekOff: 2, run: true, runMax: 5, runRest: 2, cap: true, capMax: MAX_EACH, first: 2, last: 1, mid: 0, more: [],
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
      more: (Array.isArray(o.more) ? o.more : []).map(m => normMore(m, n)).filter(Boolean).slice(0, 60),
    };
  }

  /* ── 덧붙인 조건 ── who = 직원 자리, -1 이면 모두.  ks = 할 수 있는 근무들.  wds = 요일들
       day   { who, wds, ks }        그 요일에는 ks 만            date { who, day, ks }   매월 그날(0 = 말일)에는 ks 만
       apart { a, b, k }             같은 날 둘 다 k 는 안 됨      same { a, b, k }       k 는 둘이 같은 날에만
       when  { a, kas, b, ks }       a 가 kas 인 날 b 는 ks 만     head { wds, k, op, n } 그 요일의 Middle·X 인원 최대/최소
       count { who, k, per, op, n }  한 달·한 주에 k 최대/최소      row  { who, k, n }     k 를 이어서 최대 n일 (k = "work" 는 근무 전체)
       next  { who, k, ks }          k 다음 날에는 ks 만           pair { who }           휴무는 이틀 이상 붙이기
       week  { who, n }              그 직원의 한 주 휴무 일수 */
  const WORK = ["Day", "Night", "Middle"];
  function normMore(m, n) {
    if (!m || typeof m !== "object") return null;
    const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi, one = v => int(v, 0, n - 1), who = int(m.who, -1, n - 1), op = m.op === "max" || m.op === "min";
    const set = l => { const r = KINDS.filter(k => Array.isArray(l) && l.includes(k)); return r.length && r.length < 4 ? r : null; };
    const wds = [1, 2, 3, 4, 5, 6, 0].filter(g => Array.isArray(m.wds) && m.wds.includes(g)), ks = set(m.ks), kas = set(m.kas), two = one(m.a) && one(m.b) && m.a !== m.b, { t, k } = m;
    if (t === "day" && who && wds.length && ks) return { t, who: m.who, wds, ks };
    if (t === "date" && who && int(m.day, 0, 31) && ks) return { t, who: m.who, day: m.day, ks };
    if ((t === "apart" || t === "same") && two && KINDS.includes(k)) return { t, a: Math.min(m.a, m.b), b: Math.max(m.a, m.b), k };
    if (t === "when" && two && kas && ks) return { t, a: m.a, kas, b: m.b, ks };
    if (t === "head" && wds.length && (k === "Middle" || k === "X") && op && int(m.n, 0, n)) return { t, wds, k, op: m.op, n: m.n };
    if (t === "count" && who && (WORK.includes(k) || (k === "X" && m.per === "month")) && (m.per === "month" || m.per === "week") && op && int(m.n, 0, m.per === "week" ? 7 : 31)) return { t, who: m.who, k, per: m.per, op: m.op, n: m.n };
    if (t === "row" && who && (k === "work" || KINDS.includes(k)) && int(m.n, 1, 6)) return { t, who: m.who, k, n: m.n };
    if (t === "next" && who && KINDS.includes(k) && ks) return { t, who: m.who, k, ks };
    if (t === "pair" && who) return { t, who: m.who };
    if (t === "week" && who && int(m.n, 1, 5)) return { t, who: m.who, n: m.n };
    return null;
  }
  const hits = (m, p) => m.who === -1 || m.who === p;
  const wdText = wds => {
    const k = wds.join("");
    return k === "1234560" ? "매일" : k === "12345" ? "평일" : k === "60" ? "주말" : wds.map(g => WD[g]).join("·") + "요일";
  };
  const ksText = ks => {
    const w = ks.filter(k => k !== "X");
    if (w.length === ks.length) return w.length === 3 ? "근무" : w.join("·");
    return !w.length ? "휴무" : w.length === 1 ? w[0] + "만" : WORK.find(k => !w.includes(k)) + " 안 함";
  };
  /* 조건을 글로. 이 글을 다시 입력창에 넣으면 같은 조건이 된다 (three-talk.js) */
  function moreText(m, names) {
    const who = m.who === -1 ? "모두" : names[m.who], two = `${names[m.a]}·${names[m.b]}`, kn = k => (k === "X" ? "휴무" : k === "work" ? "근무" : k), lim = m.op === "min" ? "최소" : "최대";
    return {
      day: () => `${who} ${wdText(m.wds)} ${ksText(m.ks)}`, date: () => `${who} 매월 ${m.day ? m.day + "일" : "말일"} ${ksText(m.ks)}`,
      apart: () => `${two} 같은 날 ${kn(m.k)} 안 함`, same: () => `${two} 같은 날 ${kn(m.k)}`,
      when: () => `${names[m.a]} ${ksText(m.kas)}인 날 ${names[m.b]} ${ksText(m.ks)}`, head: () => `${wdText(m.wds)} ${kn(m.k)} ${lim} ${m.n}명`,
      count: () => `${who} ${m.per === "week" ? "한 주" : "한 달"} ${kn(m.k)} ${lim} ${m.n}개`, row: () => `${who} ${kn(m.k)} 최대 ${m.n}일 연속`,
      next: () => `${who} ${kn(m.k)} 다음 날 ${ksText(m.ks)}`, pair: () => `${who} 휴무 이틀 이상 붙이기`, week: () => `${who} 한 주 휴무 ${m.n}일`,
    }[m.t]();
  }
  /* 직원 p 의 한 주 휴무 일수. 정하지 않았으면 null */
  const offOf = (R, p) => { const l = R.more.filter(m => m.t === "week" && hits(m, p)); return l.length ? l[l.length - 1].n : R.week ? R.weekOff : null; };
  /* 직원 p 의 한 달 Day(0)·Night(1) 한도. 그 직원에게 따로 정한 개수가 모두의 한도보다 먼저다 */
  const capOf = (R, p, k) => (R.more.some(m => m.t === "count" && m.per === "month" && m.op === "max" && m.who === p && m.k === KINDS[k]) ? Infinity : R.capMax);
  /* 하루 배치 하나(row)가 요일 g 의 덧붙인 조건에 맞나 */
  const rowOk = (R, g, row) => R.more.every(m => {
    if (m.t === "day") return !m.wds.includes(g) || row.every((k, p) => !hits(m, p) || m.ks.includes(k));
    if (m.t === "apart") return row[m.a] !== m.k || row[m.b] !== m.k;
    if (m.t === "same") return (row[m.a] === m.k) === (row[m.b] === m.k);
    if (m.t === "when") return !m.kas.includes(row[m.a]) || m.ks.includes(row[m.b]);
    if (m.t === "head") { const c = row.filter(k => k === m.k).length; return !m.wds.includes(g) || (m.op === "max" ? c <= m.n : c >= m.n); }
    return true;
  });
  /* 그 요일에 가능한 배치 전부 (근무 번호: 0 Day · 1 Night · 2 Middle · 3 X) */
  function dayLists(R, n) {
    return R.need.map(({ D: d, N: e, M: mm }, g) => {
      const out = [], o = Array(n).fill(3), cnt = [0, 0, 0, 0];
      const fill = p => {
        if (p === n) { if (cnt[0] === d && cnt[1] === e && (mm === "auto" || (mm === "all" ? !cnt[3] : cnt[2] === mm)) && (!R.more.length || rowOk(R, g, o.map(i => KINDS[i])))) out.push(o.slice()); return; }
        for (const k of mm === "all" && p === R.mid ? [2] : [0, 1, 2, 3]) {
          if ((k !== 3 && R.no[p].includes(KINDS[k])) || (k === 0 && cnt[0] >= d) || (k === 1 && cnt[1] >= e)) continue;
          o[p] = k;
          cnt[k]++;
          fill(p + 1);
          cnt[k]--;
        }
      };
      fill(0);
      return out;
    });
  }
  /* 날짜 d 에 가능한 배치: 요일 배치에서 매월 며칠 · 1일 · 말일 · 지정 휴무에 맞는 것 */
  function onDate(R, list, d, last, rule, rest) {
    const day = Number(d.slice(8));
    if (rule.first && day === 1) list = list.filter(o => o[R.first] === 0);
    if (rule.last && d === last) list = list.filter(o => o[R.last] === 1);
    for (const m of R.more) if (m.t === "date" && (m.day === day || (!m.day && d === last))) list = list.filter(o => o.every((i, p) => !hits(m, p) || m.ks.includes(KINDS[i])));
    return rest.length ? list.filter(o => rest.every(p => o[p] === 3)) : list;
  }
  const isDefault = (R, n) => JSON.stringify(R) === JSON.stringify(defaultRules(n));
  /* 직원을 뺄 때: 그 자리를 지우고 뒤 자리를 당긴다 */
  const dropPerson = (R, p) => {
    const mv = v => (v === p ? -1 : v > p ? v - 1 : v);
    return { ...R, no: R.no.filter((_, i) => i !== p), first: mv(R.first), last: mv(R.last), mid: mv(R.mid),
      more: R.more.filter(m => m.who !== p && m.a !== p && m.b !== p).map(m => ({ ...m, ...(m.who === undefined ? {} : { who: mv(m.who) }), ...(m.a === undefined ? {} : { a: mv(m.a), b: mv(m.b) }) })) };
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
    /* 덧붙인 조건: 요일마다 맞는 배치가 하나라도 있는지, 직원마다 한 주 휴무를 채울 수 있는지 */
    if (R.more.length && !out.length) {
      const lists = dayLists(R, n), t = m => `'${moreText(m, names)}'`;
      for (const g of order) if (!lists[g].length) {
        const l = R.more.filter(m => dayLists({ ...R, more: R.more.filter(x => x !== m) }, n)[g].length);
        out.push(`${WD[g]}요일에 맞는 배치가 없어요: ` + (l.length ? l.map(t).join(", ") : "덧붙인 조건 여러 개가 함께 부딪혀요"));
      }
      /* 이어지는 두 요일: 다음 날 조건을 지키는 짝이 하나라도 있나 (금 Night 다음 날 휴무 ↔ 토 전원 근무) */
      const nexts = R.more.filter(m => m.t === "next"), pass = (l, a, b) => a.every((i, p) => !(R.nd && i === 1 && b[p] === 0) && l.every(m => !hits(m, p) || m.k !== KINDS[i] || m.ks.includes(KINDS[b[p]])));
      if (nexts.length && !out.length) for (const g of order) {
        const a = lists[g], b = lists[(g + 1) % 7], ok = l => a.some(x => b.some(y => pass(l, x, y)));
        if (ok(nexts)) continue;
        const l = nexts.filter(m => ok(nexts.filter(x => x !== m)));
        out.push(`${WD[g]}요일에서 ${WD[(g + 1) % 7]}요일로 이어지는 배치가 없어요: ` + (l.length ? l : nexts).map(t).join(", "));
      }
      if (!out.length) names.forEach((who, p) => {
        const w = offOf(R, p), can = order.filter(g => lists[g].some(o => o[p] === 3)), must = can.filter(g => lists[g].every(o => o[p] === 3));
        if (w === null) return;
        if (can.length < w) out.push(`${who}: 한 주에 쉴 수 있는 날이 ${can.length}일뿐이라 ${w}일을 쉴 수 없어요`);
        if (must.length > w) out.push(`${who}: ${must.map(g => WD[g]).join("·")}요일은 꼭 쉬어야 하는데 한 주 휴무는 ${w}일이에요`);
      });
      for (const m of R.more) if (m.t === "count" && m.op === "min" && R.more.some(x => x.t === "count" && x.op === "max" && x.k === m.k && x.per === m.per && x.n < m.n && (x.who === m.who || x.who < 0 || m.who < 0))) out.push(`${t(m)}: 최대보다 최소가 많아요`);
      for (const [k, v, day] of [["first", 0, 1], ["last", 1, 0]]) if (R[k] >= 0) for (const m of R.more) if (m.t === "date" && m.day === day && hits(m, R[k]) && !m.ks.includes(KINDS[v])) out.push(`${t(m)} ↔ ${ruleName(k, R, names)}`);
    }
    const offs = names.map((_, p) => offOf(R, p));
    /* 한 가지 근무만 하는 직원: 아무리 짧은 달(28일)이어도 채워야 하는 날 수가 한 달 한도를 넘으면 늘 실패한다 */
    if (R.cap && !out.length) {
      const lists = dayLists(R, n);
      names.forEach((who, p) => {
        const ks = [0, 1, 2].filter(k => lists.some(l => l.some(o => o[p] === k))), w = offs[p], least = w === null ? 0 : 3 * (7 - w) + Math.max(0, 7 - 2 * w);
        if (ks.length === 1 && ks[0] < 2 && least > capOf(R, p, ks[0])) out.push(`${who}: ${KINDS[ks[0]]}만 하면 한 달에 적어도 ${least}개인데 한도가 ${R.capMax}개예요. '${who} ${KINDS[ks[0]]} 최대 23개'처럼 따로 정하거나 Day·Night 최대 개수를 늘려 주세요`);
      });
    }
    if (offs.every(x => x !== null) && offs.some(x => x !== R.weekOff) && !out.length) {
      const work = offs.reduce((a, x) => a + 7 - x, 0), min = R.need.reduce((a, _, g) => a + n - offMax(R, g, n), 0), max = R.need.reduce((a, x) => a + (typeof x.M === "number" ? x.D + x.N + x.M : n), 0);
      if (min > work) out.push(`한 주에 필요한 근무는 ${min}번인데, 정한 휴무대로 쉬면 ${work}번밖에 못 채워요`);
      else if (max < work) out.push(`한 주 근무 자리가 ${max}번뿐이라 ${work - max}번이 남아요. 휴무를 늘리거나 Middle을 늘려 주세요`);
    } else if (R.week && !out.length) {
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
    R.more.forEach(m => out.push([`'${moreText(m, names)}' 빼기`, { more: R.more.filter(x => x !== m) }]));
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
    R.more.forEach(m => out.push(moreText(m, names)));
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

  /* 4명 이상이거나 조건을 바꿨을 때: 날마다 가능한 배치를 넓혀 가되, 점수가 좋은 처지만 남긴다.
     한 사람의 처지 = (연속 근무 처지 × 그 주 휴무 수 × 덧) 을 숫자 하나로.  덧 = 덧붙인 조건 때문에 더 기억할 것:
       마지막 근무 종류와 이어진 날 수(row · next), 그 주에 한 근무 개수(count week) */
  function searchMany({ ym, prev, next = {}, fixed = {}, offs = [], names, R, seed = 1, rule = ALL, noRun5 = false, quick = false }) {
    const n = names.length, dates = monthDates(ym), last = dates[dates.length - 1], inMonth = new Set(dates), first = dates[0];
    const end = addDays(monday(last), 13), all = [...dates];
    for (let d = addDays(last, 1); d <= end; d = addDays(d, 1)) all.push(d);
    const rand = rng(seed), people = [...Array(n).keys()], X = 3;
    const mine = (t, p) => R.more.filter(m => m.t === t && hits(m, p));
    const RUN = R.run ? R.runMax : Math.max(R.runMax, ...R.more.filter(m => m.t === "row" && m.k === "work").map(m => m.n + 1)), REST = R.runRest, SN = 3 + 2 * RUN;
    const lists = dayLists(R, n);
    const keep = Math.max(120, Math.floor((quick ? 4e5 : 3e6) / (all.length * Math.max(1, ...lists.map(l => l.length)))));

    /* 직원별 덧붙인 조건 정리 */
    const who = people.map(p => {
      const off = offOf(R, p), W = (off === null ? R.weekOff : off) + 1, max = [31, 31, 31, 31], min = [0, 0, 0, 0];
      const cap = KINDS.map(k => Math.min(9, ...mine("row", p).filter(m => m.k === k).map(m => m.n)));                    // 이어서 할 수 있는 날 수 (9 = 상관없음)
      const after = KINDS.map(k => KINDS.map(x => mine("next", p).every(m => m.k !== k || m.ks.includes(x))));
      const run = Math.min(9, ...mine("row", p).filter(m => m.k === "work").map(m => m.n));
      const len = KINDS.map((_, i) => (cap[i] < 9 ? cap[i] : after[i].includes(false) ? 1 : 0)), at = len.map((_, i) => 1 + len.slice(0, i).reduce((a, x) => a + x, 0));
      const L = 1 + len.reduce((a, x) => a + x, 0), wk = [];
      let A = L;
      for (const m of mine("count", p)) {
        const k = KINDS.indexOf(m.k);
        if (m.per === "month") { if (m.op === "max") max[k] = Math.min(max[k], m.n); else min[k] = Math.max(min[k], m.n); continue; }
        let c = wk.find(x => x.k === k);
        if (!c) wk.push(c = { k, max: 7, min: 0 });
        if (m.op === "max") c.max = Math.min(c.max, m.n); else c.min = Math.max(c.min, m.n);
      }
      for (const c of wk) { c.top = Math.max(c.min, c.max < 7 ? c.max : 0); c.mul = A; A *= c.top + 1; }
      /* 근무 i 를 하면 덧이 어떻게 되나. strict 면 조건을 어길 때 -1 (least = 그 주 최소 개수도 따짐) */
      const aux = (a, i, g, strict, least) => {
        const l = a % L;
        let out = 0;
        if (i >= 0) {
          const was = l ? len.findIndex((x, k) => x && l >= at[k] && l < at[k] + x) : -1, days = was < 0 ? 0 : l - at[was] + 1;
          if (strict && was >= 0 && !after[was][i]) return -1;
          if (strict && was === i && cap[i] < 9 && days >= cap[i]) return -1;
          if (len[i]) out = at[i] + Math.min(was === i ? days : 0, len[i] - 1);
        }
        for (const c of wk) {
          let v = g === 1 ? 0 : Math.floor(a / c.mul) % (c.top + 1);
          if (i === c.k) { if (strict && v >= c.max) return -1; v = Math.min(v + 1, c.top); }
          if (least && g === 0 && v < c.min) return -1;
          out += v * c.mul;
        }
        return out;
      };
      return { off, W, A, aux, run, max, min, size: SN * W * A, wk, pair: mine("pair", p).length > 0, lim: max.some(x => x < 31) || min.some(x => x), free: !R.no[p].includes("Day") && !R.no[p].includes("Night"), dn: !R.no[p].includes("Day") || !R.no[p].includes("Night") };
    });
    const caps = people.map(p => [capOf(R, p, 0), capOf(R, p, 1)]), lim = who.some(w => w.lim), men = people.filter(p => who[p].dn);
    const rate = (c, from) => {          // 고르게: 각자 Day≈Night, 사람끼리 Day+Night 비슷하게.  c = 사람마다 Day·Night·Middle·X 수
      let sum = 0, out = 0;
      for (const p of men) sum += c[p * 4] + c[p * 4 + 1];
      const avg = sum / (men.length || 1);
      for (const p of men) out += (who[p].free && !who[p].lim ? 3 * (c[p * 4] - c[p * 4 + 1]) ** 2 : 0) + (c[p * 4] + c[p * 4 + 1] - avg) ** 2;
      if (lim) for (const p of people) if (who[p].lim) for (let k = 0; k < 4; k++) {          // 개수를 정해 둔 근무는 한 달에 고르게 나눠 쓴다
        const v = c[p * 4 + k];
        if (who[p].min[k]) out += 6 * Math.max(0, who[p].min[k] * from - v) ** 2;
        if (who[p].max[k] < 31) out += 6 * Math.max(0, v - who[p].max[k] * from) ** 2;
      }
      return out;
    };
    /* 날마다 정해 둘 것: 이미 정해진 근무, 사람마다 할 수 있는 근무, 첫 주를 셀 수 있는지 */
    const early = [];
    for (let d = monday(first); d < first; d = addDays(d, 1)) early.push(d);
    let loose = people.map(p => early.some(d => !(prev[d] || [])[p])), begun = false;   // 근무표에 없던 날이 낀 주는 넘치는지만 본다
    const info = all.map(d => {
      const g = wd(d), here = inMonth.has(d), known = here ? fixed[d] : next[d];
      const rest = rule.off && !known ? offs.filter(o => o.date === d).map(o => o.who) : [];
      if (g === 1) loose = people.map(() => false);
      if (known) loose = people.map(p => loose[p] || !known[p]);
      const it = { d, g, mine: here, known, loose, ease: !rule.debt && !known && !begun, left: leftOff(R, g, n) };
      if (!known) begun = true;
      it.list = known ? [people.map(p => (known[p] ? KINDS.indexOf(known[p]) : -1))] : onDate(R, lists[g], d, monthDates(d.slice(0, 7)).pop(), here ? rule : { ...rule, first: rule.first && d.endsWith("-01"), last: false }, rest);
      it.may = people.map(p => [...new Set(it.list.map(o => o[p]))]);
      return it;
    });
    /* 한 사람이 처지 q 에서 근무 i 를 하면 → 다음 처지. 안 되면 -1. 벌점은 cost 에 */
    let cost = 0;
    const move = (it, p, q, i) => {
      const P = who[p], a = q % P.A, w = Math.floor(q / P.A) % P.W, s = Math.floor(q / (P.A * P.W)), known = it.known;
      cost = 0;
      if (i < 0) return P.aux(a, -1, it.g, false);
      const k = KINDS[i], from = it.ease && s === 2 ? 1 : s;
      let t = step(from, k, rule, RUN, REST);
      if (it.ease && t === 2) t = 1;
      if (t < 0 && known) t = step(s, k, { run: false, nd: false }, RUN, REST);
      if (t < 0 || (!known && i !== X && ((P.pair && from === 1) || runOf(t, RUN) > P.run))) return -1;
      if (rule.run && runOf(t, RUN) === RUN && i !== X) { if (noRun5 && !known) return -1; if (it.mine) cost += 1000; }
      if (i !== X && from === 1) cost += 4;
      let v = (it.g === 1 ? 0 : w) + (i === X ? 1 : 0);
      if (rule.week && P.off !== null && !known) { if (v >= P.W || (!it.loose[p] && v + it.left < P.off)) return -1; } else v = Math.min(v, P.W - 1);
      const b = P.aux(a, i, it.g, !known, !known && !it.loose[p]);
      return b < 0 ? -1 : (t * P.W + v) * P.A + b;
    };
    /* 앞날 내다보기: 그 사람 혼자만 생각했을 때 끝까지 가는 가장 작은 벌점 (못 가면 Infinity).
       이것이 없으면 며칠 뒤에 막힐 길을 좋은 길로 잘못 고른다.
       to · fee = 처지 × 근무마다 미리 셈해 둔 다음 처지와 벌점, rem = 그날부터 할 수 있는 근무별 날 수 */
    const plans = people.map(p => {
      const size = who[p].size, h = Array(all.length + 1), to = Array(all.length), fee = Array(all.length), rem = Array(all.length + 1);
      h[all.length] = new Float64Array(size);
      rem[all.length] = [0, 0, 0, 0];
      for (let i = all.length - 1; i >= 0; i--) {
        const it = info[i], cur = new Float64Array(size).fill(Infinity), T = new Int32Array(size * 4).fill(-1), F = new Int16Array(size * 4);
        for (let q = 0; q < size; q++) for (const k of it.may[p]) {
          const t = move(it, p, q, k), at = q * 4 + Math.max(k, 0);
          if (t < 0 || h[i + 1][t] === Infinity) continue;
          T[at] = t;
          F[at] = cost;
          cur[q] = Math.min(cur[q], cost + h[i + 1][t]);
        }
        h[i] = cur;
        to[i] = T;
        fee[i] = F;
        rem[i] = [0, 1, 2, 3].map(k => rem[i + 1][k] + (it.mine && it.may[p].includes(k) ? 1 : 0));
      }
      return { h, to, fee, rem };
    });

    /* 시작 처지: 전월 근무에서 이어받는다 */
    const c0 = carry(prev, first, n, RUN, REST), aux0 = Array(n).fill(0), sizes = who.map(w => w.size), big = sizes.reduce((a, x) => a * x, 1) > 2 ** 53;
    for (const d of Object.keys(prev).sort()) prev[d].forEach((k, p) => { aux0[p] = who[p].aux(aux0[p], k ? KINDS.indexOf(k) : -1, wd(d), false); });
    let layer = [{ c: 0, q: people.map(p => (c0.s[p] * who[p].W + Math.min(c0.off[p], who[p].W - 1)) * who[p].A + aux0[p]), n: new Uint8Array(n * 4), f: new Uint8Array(n), log: null }];
    const total = dates.length, nn = new Uint8Array(n * 4), least = who.some(w => w.min.some(x => x));
    let done = 0;
    for (let i = 0; i < all.length; i++) {
      const it = info[i], best = new Map(), count = it.mine;
      if (count) done++;
      for (const st of layer) {
        // 이번 달 개수 한도에 걸리는 근무
        const stop = people.map(p => [0, 1, 2, 3].map(k => count && !it.known && ((rule.cap && k < 2 && st.n[p * 4 + k] >= caps[p][k]) || st.n[p * 4 + k] >= who[p].max[k])));
        for (const o of it.list) {
          let key = 0, c = st.c + rand() * 0.5, h = 0, ok = true;
          for (let p = 0; p < n; p++) {
            const k = o[p], P = plans[p], at = st.q[p] * 4 + (k < 0 ? 0 : k), t = P.to[i][at];
            if (t < 0 || (k >= 0 && stop[p][k])) { ok = false; break; }
            const fee = P.fee[i][at];
            key = big ? key + "," + t : key * sizes[p] + t;
            c += fee + (fee >= 1000 ? 2000 * st.f[p] : 0);           // 한 사람에게 5일 연속이 몰리면 벌점이 커진다
            h += P.h[i + 1][t];
          }
          if (!ok) continue;
          const old = best.get(key);
          if (old && c + h >= old.r) continue;                        // 고르게 하는 벌점은 0 이상이라 더 볼 것 없음
          nn.set(st.n);
          if (count) for (let p = 0; p < n; p++) if (o[p] >= 0) nn[p * 4 + o[p]]++;
          if (least && people.some(p => who[p].min.some((m, k) => m && nn[p * 4 + k] + plans[p].rem[i + 1][k] < m))) continue;      // 남은 날을 다 써도 최소 개수를 못 채움
          const r = c + h + rate(nn, done / total);
          if (!old) best.set(key, { r, c, n: nn.slice(), o, st });
          else if (r < old.r) { old.r = r; old.c = c; old.n.set(nn); old.o = o; old.st = st; }
        }
      }
      if (!best.size) return { fail: it.d };
      layer = [...best.values()].sort((a, b) => a.r - b.r).slice(0, keep).map(({ c, n: cnt, o, st }) => {
        const q = Array(n), f = st.f.slice();
        for (let p = 0; p < n; p++) { const at = st.q[p] * 4 + Math.max(o[p], 0); q[p] = plans[p].to[i][at]; if (plans[p].fee[i][at] >= 1000) f[p]++; }
        return { c, n: cnt, q, f, log: { o, back: st.log } };       // 지나온 날은 배치만 남긴다 (메모리를 아끼려고)
      });
    }
    const seq = [];
    for (let l = layer.reduce((a, b) => (a.c + rate(a.n, 1) <= b.c + rate(b.n, 1) ? a : b)).log; l; l = l.back) seq.push(l.o.map(k => (k < 0 ? "" : KINDS[k])));
    seq.reverse();
    return { days: Object.fromEntries(all.map((d, i) => [d, seq[i]]).filter(([d]) => inMonth.has(d))) };
  }

  const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

  /* 근무표 만들기 → { days } 또는 { impossible: { at, reasons:[…], options:[…] } } */
  function plan(opt) {
    const names = opt.names || ["A", "B", "C"], n = names.length, offs = opt.offs || [], R = normRules(opt.rules, n), reasons = ruleProblems(R, names);
    if (reasons.length) return { impossible: { at: null, reasons, options: [], rules: true } };      // 조건끼리 부딪힘: 어느 달이든 안 된다
    const many = n > 3 || !isDefault(R, n), find = many ? searchMany : search;
    const on = { nd: R.nd, week: R.week || R.more.some(m => m.t === "week"), run: R.run, first: R.first >= 0, last: R.last >= 0, cap: R.cap, off: true, debt: R.run && R.runRest > 1 };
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
    /* 덧붙인 조건 때문에 배치가 하나도 없는 날: 무엇과 무엇이 부딪히는지 적는다 */
    if (R.more.length && !reasons.length) {
      const lists = dayLists(R, n), dates = monthDates(opt.ym), last = dates[dates.length - 1];
      for (const d of dates) {
        if ((opt.fixed || {})[d]) continue;
        const rest = offs.filter(o => o.date === d).map(o => o.who), g = wd(d), any = (r, l, ru, re) => onDate(r, l, d, last, ru, re).length > 0;
        if (any(R, lists[g], base, rest)) continue;
        const why = R.more.filter(m => { const r = { ...R, more: R.more.filter(x => x !== m) }; return any(r, dayLists(r, n)[g], base, rest); }).map(m => moreText(m, names));
        for (const k of ["first", "last"]) if (base[k] && (k === "first" ? d === dates[0] : d === last) && any(R, lists[g], { ...base, [k]: false }, rest)) why.push(ruleName(k, R, names));
        if (rest.length && any(R, lists[g], base, [])) why.push(rest.map(p => names[p]).join("·") + " 지정 휴무");
        reasons.push(`${md(d)}(${WD[g]}) ` + (why.length > 1 ? why.join(" ↔ ") : why.length ? `'${why[0]}' 때문에 맞는 배치가 없음` : "여러 조건이 함께 부딪혀 맞는 배치가 없음"));
      }
    }
    let stuck = null;                                          // 막힌 날짜
    if (!reasons.length) {
      const a = find({ ...opt, noRun5: true });
      if (a.days) return { days: a.days };
      const b = find(opt);
      stuck = b.fail || null;
      // 5일 연속이 생겼는데, 넘어온 빚만 덜면 없앨 수 있는지 알려 준다 (스스로 풀지는 않는다)
      if (b.days) return { days: b.days, tip: base.debt && find({ ...opt, noRun5: true, rule: { ...base, debt: false } }).days ? "debt" : null };
    }
    const carried = carry(opt.prev, monthDates(opt.ym)[0], n, R.runMax, R.runRest).off;
    if (base.week) carried.forEach((c, p) => { const w = offOf(R, p); if (w !== null && c > w) reasons.push(`첫 주에 ${names[p]} 휴무가 전월에 이미 ${c}일 ↔ 한 주 휴무 ${w}일`); });
    // 불가능: 조건을 하나씩만 빼 보고, 빼면 되는 것을 알려 준다 (스스로 어기지는 않는다)
    const can = (rule, os) => {
      const o = { ...opt, offs: os, rule: { ...base, ...rule }, quick: true };      // 여러 번 찾아야 하므로 빠르게
      if (find({ ...o, noRun5: true }).days) return true;                         // 대개 여기서 끝난다
      if (many) return !!find(o).days;
      if (!search({ ...o, feasible: true, rule: { ...o.rule, cap: false } }).days) return false;   // 13개 한도를 빼도 안 되면 볼 것 없음
      return !!search({ ...o, feasible: true }).days;
    };
    // 느린 PC에서 오래 멈춰 있지 않게: 방법을 하나라도 찾았으면 3초, 못 찾았으면 12초까지만 찾는다
    const options = [], t0 = Date.now(), late = () => Date.now() - t0 > (options.length ? 3000 : 12000);
    offs.forEach((o, i) => { if (!late() && can({}, offs.filter((_, j) => j !== i))) options.push({ text: `${md(o.date)} ${names[o.who]} 지정 휴무 빼기`, off: i }); });
    if (!options.length && offs.length > 1 && can({}, [])) options.push({ text: "지정 휴무를 여러 개 함께 줄이기" });
    // 바꾼 조건을 하나씩 기본값으로 되돌려 보고, 되는 것을 알려 준다
    if (!isDefault(R, n)) for (const [text, part] of changes(R, names)) {
      const back = { ...R, ...part }, was = opt;
      if (late() || ruleProblems(back, names).length) continue;
      opt = { ...was, R: back };
      if (can({ first: base.first && back.first >= 0, last: base.last && back.last >= 0 }, offs)) options.push({ text: `조건 설정에서 ${text}`, rules: back });
      opt = was;
    }
    for (const k of ["debt", "first", "last", "cap", "week", "run", "nd"]) if (base[k] && !late() && can({ [k]: false }, offs)) options.push({ text: `'${ruleName(k, R, names)}' 조건을 이번 달만 풀기`, relax: k });
    return { impossible: { custom: !isDefault(R, n), at: reasons.length ? null : many ? stuck : find({ ...opt, feasible: true }).fail, reasons, options, unsure: many && !reasons.length } };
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
    for (const week of weeksOf(ym)) for (let p = 0; p < n; p++) {
      const want = offOf(R, p);
      if (want === null) continue;
      const known = week.filter(d => at(d)), off = known.filter(d => at(d)[p] === "X").length;
      const open = week.filter(d => !at(d) && offMax(R, wd(d), n)).length;   // 아직 안 정해진 다음 달 날 중 쉴 수 있는 날
      const blank = known.some(d => !at(d)[p]);                      // 아직 근무표에 없던 날이 낀 주는 넘치는지만 본다
      if (off > want || (!blank && off + open < want)) bad(4, week.find(d => days[d]), p, `주 ${names[p]} 휴무 ${off}일 (${want}일이어야 함)`);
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
        if (c > (R.more.some(m => m.t === "count" && m.per === "month" && m.op === "max" && m.who === p && m.k === k) ? Infinity : R.capMax)) bad(8, last, p, `${names[p]} ${k} ${c}개 (${R.capMax}개 이하)`);
      }
    }
    const duty = (d, p, k, t) => { if (p >= 0 && days[d] && days[d][p] && days[d][p] !== k) bad(6, d, p, `${t}은 ${names[p]} ${k}`); };
    duty(dates[0], R.first, "Day", "1일");
    duty(last, R.last, "Night", "말일");
    for (const o of offs) if (days[o.date] && days[o.date][o.who] && days[o.date][o.who] !== "X") bad(7, o.date, o.who, `${names[o.who]} 지정 휴무인데 근무`);
    for (const m of R.more) checkMore(m);
    return out;

    /* 덧붙인 조건 하나를 완성된 표에서 따진다 (만들 때 쓰는 셈과 따로 적었다) */
    function checkMore(m) {
      const t = moreText(m, names), ps = m.who === -1 ? [...Array(n).keys()] : [m.who], full = m.k === "work" ? k => !!k && k !== "X" : k => k === m.k;
      const say = (d, p, what, known) => { bad(10, d, p, `${p === null ? "" : names[p] + " "}${what} ↔ ${t}`); if (known !== undefined) out[out.length - 1].known = known; };
      const to = addDays(last, 1), span = at(to) ? [...dates, to] : dates;                  // 다음 달 1일까지 이어서 본다
      if (m.t === "day" || m.t === "date") for (const d of dates) {
        if (m.t === "day" ? !m.wds.includes(wd(d)) : m.day ? Number(d.slice(8)) !== m.day : d !== last) continue;
        for (const p of ps) { const k = days[d][p]; if (k && !m.ks.includes(k)) say(d, p, k); }
      }
      if (m.t === "apart" || m.t === "same" || m.t === "when") for (const d of dates) {
        const a = days[d][m.a], b = days[d][m.b];
        if (!a || !b) continue;
        if (m.t === "apart" ? a === m.k && b === m.k : m.t === "same" ? (a === m.k) !== (b === m.k) : m.kas.includes(a) && !m.ks.includes(b)) { say(d, m.a, a); say(d, m.b, b); }
      }
      if (m.t === "head") for (const d of dates) {
        const c = cnt(days[d], m.k), hole = [...Array(n).keys()].some(p => !days[d][p]);
        if (m.wds.includes(wd(d)) && (m.op === "max" ? c > m.n : !hole && c < m.n)) say(d, null, `(${WD[wd(d)]}) ${c}명`);
      }
      if (m.t === "count") for (const p of ps) for (const l of m.per === "month" ? [dates] : weeksOf(ym)) {
        const seen = l.filter(d => at(d)), c = seen.filter(d => at(d)[p] === m.k).length, hole = seen.some(d => !at(d)[p]);
        const old = seen.filter(d => !days[d] || isKnown(d)), mineOnly = old.filter(d => at(d)[p] === m.k).length;       // 이미 정해진 날만으로 넘친 것은 새로 어긴 것이 아니다
        if (m.op === "max" ? c > m.n : !hole && c + l.length - seen.length < m.n) say(m.per === "month" ? last : l.find(d => days[d]), p, `${m.per === "month" ? "" : "그 주 "}${m.k === "X" ? "휴무" : m.k} ${c}개`, m.op === "max" ? mineOnly > m.n : old.length === seen.length);
      }
      if (m.t === "row") for (const p of ps) {
        let c = 0;
        for (let d = addDays(dates[0], -7); d <= addDays(last, 7); d = addDays(d, 1)) {
          c = full((at(d) || [])[p]) ? c + 1 : 0;
          if (c === m.n + 1 && d >= dates[0]) say(d, p, `${c}일 연속`);
          else if (c > m.n + 1 && d === dates[0]) say(d, p, `${c}일 연속`);                 // 전월에 이미 넘긴 것이 이어짐
        }
      }
      if (m.t === "next") for (const p of ps) for (const d of span) {
        const y = (at(addDays(d, -1)) || [])[p], k = at(d)[p];
        if (y === m.k && k && !m.ks.includes(k)) say(d, p, k);
      }
      if (m.t === "pair") for (const p of ps) for (const d of [addDays(dates[0], -1), ...dates]) {
        const [y, k, z] = [-1, 0, 1].map(i => (at(addDays(d, i)) || [])[p]);
        if (k === "X" && y && y !== "X" && z && z !== "X") say(d < dates[0] ? dates[0] : d, p, "하루만 휴무");
      }
    }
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

  return { KINDS, RULE_KEYS: ["debt", "first", "last", "cap", "week", "run", "nd"], defaultRules, normRules, dropPerson, offMax, ruleProblems, ruleName, ruleTexts, moreText, wdText, ksText, dayOk, plan, check, stats, monthDates, weeksOf, prev7, shiftMonth, addDays, wd, monday, md };
})();
