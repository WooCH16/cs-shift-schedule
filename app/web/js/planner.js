/* 근무 자동 배치 — 화면 없이 계산만 한다.
   입력: 근무자(조건·한도 포함), 채워야 할 근무 칸(slot) 목록
   지키는 규칙 (절대 어기지 않음):
     - 불가능 날짜, '불가' 요일, 시간 지정한 요일은 그 시간 안에 근무가 통째로 들어가야 함
     - 한 사람은 하루에 근무 하나, 주 근무일보다 많이 넣지 않음
     - 마감한 다음 날은 오픈(12시 전 출근)에 넣지 않음
     - 근무 칸에 정한 분류 (선임·일반·마감 1명은 순번 10번 안)
     - 요일별 하루 최대 인원 (정해 두었으면)
   맞추려고 애쓰는 것 (못 맞추면 이유와 함께 알려 줌):
     - 주 근무일 다 채우기 (선임 3·일반 2·단기 3일) ≫ 모든 칸 채우기 ≫ 아무도 없는 시간 없애기 ≫ 시간 고르게
   못 채운 칸은 규칙을 어기지 않고 비워 둔 채 목록으로 돌려준다. */
window.ShiftPlanner = (function () {
  const WHO = {
    any: { label: "누구나", groups: null },
    "1": { label: "선임", groups: [1] },
    "2": { label: "일반", groups: [2] },
    "3": { label: "단기", groups: [3] },
    "12": { label: "선임·일반", groups: [1, 2] },
    top10: { label: "순번 10번 안", test: e => Number(e.no) <= 10 },   // 마감 책임자
  };

  const parseTime = t => {
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(t ?? "").trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const wdOf = date => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d).getDay(); };
  const hoursOf = s => (parseTime(s.out) - parseTime(s.in)) / 60;

  /* 이 사람이 이 날 이 시간에 일할 수 있나 (분류·한도는 따로) → null 이면 가능, 아니면 이유 */
  function blockedBy(e, date, s) {
    const a = e.avail || {};
    if ((a.off || []).some(o => o.start <= date && date <= o.end)) return "불가능 날짜";
    const w = (a.week || {})[wdOf(date)];
    if (w === "off") return "불가 요일";
    if (Array.isArray(w)) {
      const i = parseTime(s.in), o = parseTime(s.out);
      if (!w.some(r => parseTime(r.from) <= i && o <= parseTime(r.to))) return "가능 시간 밖";
    }
    return null;
  }
  /* 이 사람이 이 칸에 들어가면 실제 근무: 하루 근무 시간만큼
     오픈조는 출근 시간부터, 마감조는 마감 퇴근 시간에 끝나게 */
  const fmtT = min => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
  const lenOf = e => (e.rules && e.rules.dayHours != null ? e.rules.dayHours : window.ScheduleStore.defaultHours(e.group)) * 60;
  function shiftFor(e, sl) {
    const len = lenOf(e);
    return sl.kind === "close"
      ? { in: fmtT(parseTime(sl.out) - len), out: sl.out }
      : { in: sl.in, out: fmtT(parseTime(sl.in) + len) };
  }
  const fits30 = s => parseTime(s.out) <= 30 * 60 && parseTime(s.in) >= 0;
  const whoFits = (who, e) => {
    const w = WHO[who] || WHO.any;
    if (w.test) return w.test(e);
    return !w.groups || w.groups.includes(Number(e.group));
  };

  /* 같은 씨앗이면 같은 결과 — '다시 만들기'는 씨앗만 바꾼다 */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const addDays = (d, n) => {
    const [y, m, dd] = d.split("-").map(Number), x = new Date(y, m - 1, dd + n);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  };
  const MORNING = 12 * 60;   // 이 시각 전에 출근하면 '오픈'으로 본다

  /* 그 날짜가 든 주의 월요일 — 주 한도는 월~일 한 주마다 센다 */
  const weekOf = date => window.ScheduleStore.mondayOf(date);

  /* 한 번 채워 보기
     fixed = { 사람id: { 날짜: {in,out} } } — 만드는 기간 밖이지만 같은 주에 이미 있는 근무 (한도 계산에 넣음) */
  function runOnce(employees, slots, rand, fixed, fill) {
    const st = new Map(employees.map(e => {
      const s = { total: 0, weeks: new Map(), on: new Map() };   // on = 날짜 → 근무 (마감 다음 날 오픈 확인용)
      for (const [d, sh] of Object.entries(fixed[e.id] || {})) { addTo(s, d, hoursOf(sh)); s.on.set(d, sh); }
      return [e.id, s];
    }));
    // 마감 = 그날 마감 퇴근 시각까지 일함
    const closeEndOf = d => (fill ? fill.windowOf(d)[1] : 23 * 60);
    const isClose = (d, sh) => parseTime(sh.out) >= closeEndOf(d);
    // 마감한 다음 날 오픈 금지 (앞날·뒷날 모두 확인)
    const restOk = (e, d, sh) => {
      const on = st.get(e.id).on, prev = on.get(addDays(d, -1)), next = on.get(addDays(d, 1));
      if (prev && isClose(addDays(d, -1), prev) && parseTime(sh.in) < MORNING) return false;
      if (next && isClose(d, sh) && parseTime(next.in) < MORNING) return false;
      return true;
    };
    function addTo(s, date, h) {
      const k = weekOf(date);
      if (!s.weeks.has(k)) s.weeks.set(k, { hours: 0, days: new Set() });
      const w = s.weeks.get(k);
      w.hours += h;
      w.days.add(date);
    }
    const wk = (s, date) => s.weeks.get(weekOf(date)) || { hours: 0, days: new Set() };
    const R = e => e.rules || {};
    const ok = (e, sl) => {
      const w = wk(st.get(e.id), sl.date), h = hoursOf(shiftFor(e, sl)), r = R(e);
      if (w.days.has(sl.date)) return false;
      if (r.weekDays != null && w.days.size + 1 > r.weekDays) return false;
      return restOk(e, sl.date, shiftFor(e, sl));
    };
    // 처음부터 들어갈 수 있는 사람 (분류·조건만 따짐)
    const base = slots.map(sl => employees.filter(e => whoFits(sl.who, e) && fits30(shiftFor(e, sl)) && !blockedBy(e, sl.date, shiftFor(e, sl))));
    // 들어갈 사람이 적은 칸부터 채운다 (같으면 무작위)
    const order = slots.map((_, i) => i).sort((x, y) => base[x].length - base[y].length || rand() - 0.5);

    const assigned = new Array(slots.length).fill(null);
    for (const i of order) {
      const sl = slots[i];
      const cands = base[i].filter(e => ok(e, sl));
      if (!cands.length) continue;
      let best = null, bestScore = Infinity;
      for (const e of cands) {
        const s = st.get(e.id), w = wk(s, sl.date), r = R(e);
        const left = r.weekDays != null ? r.weekDays - w.days.size : 0;
        // 단기는 오픈·마감 칸에 되도록 넣지 않는다 (미들로 들어가게) — 마감은 정말 사람이 없을 때만
        const shortStaff = Number(e.group) === 3 ? (sl.kind === "close" ? 1e6 : 1e4) : 0;
        // 그 주 근무일이 많이 남은 사람 먼저, 그다음 그 주 시간이 적은 사람, 전체 기간 시간이 적은 사람, 무작위
        const score = shortStaff - left * 100 + w.hours * 10 + s.total * 2 + w.days.size + rand() * 3;
        if (score < bestScore) { bestScore = score; best = e; }
      }
      const s = st.get(best.id), h = hoursOf(shiftFor(best, sl));
      addTo(s, sl.date, h);
      s.on.set(sl.date, shiftFor(best, sl));
      s.total += h;
      assigned[i] = best.id;
    }

    /* 2단계: 주 근무일이 모자란 사람을 그 주의 빈 날에 넣는다 (토요일·일요일 먼저, 그다음 사람 적은 날).
       모양: 미들(12·13·14시 중 그날 덜 쓴 시간) → 마감조 → 오픈조 → 그 밖의 30분 단위 출근.
       조건(불가 날짜·요일·가능 시간)과 마감 다음 날 오픈 금지는 절대 어기지 않는다. */
    const extras = [];
    if (fill) {
      const perDay = new Map(fill.dates.map(d => [d, 0]));
      const dayIv = new Map(fill.dates.map(d => [d, []]));   // 그날 근무 시간들 [시작, 끝] (분)
      slots.forEach((sl, i) => {
        if (assigned[i] === null) return;
        const sh = shiftFor(employees.find(e => e.id === assigned[i]), sl);
        dayIv.get(sl.date).push([parseTime(sh.in), parseTime(sh.out)]);
      });
      const gapWith = (d, sh) => gapMinutes(fill.windowOf(d), sh ? [...dayIv.get(d), [parseTime(sh.in), parseTime(sh.out)]] : dayIv.get(d));
      const midUse = new Map();   // "날짜|출근" → 그 미들 출근에 들어간 사람 수
      const shapesFor = d => [
        ...MID_STARTS.map(t => ({ t, n: midUse.get(d + "|" + t) || 0, r: rand() }))
          .sort((a, b) => a.n - b.n || a.r - b.r)
          .map(x => ({ kind: "mid", ...shapes("open", x.t) })),
        ...fill.shapesOf(d),
        ...fill.flexOf(d),
      ];
      // 넣을 수 있는 모양 중 그날 빈 시간을 가장 많이 메우는 것 (같으면 미들 → 마감 → 오픈 순)
      /* 주말 시간대 쓰임새: 30분마다 근무 중인 사람이 적은 곳을 채울수록 점수가 높다.
         토요일 = 아침~저녁 모두 바쁨 (모든 시간 같은 무게)
         일요일 = 저녁은 한산 (18시부터는 무게를 낮춰 오전·낮에 더 넣음) */
      const timeWeight = (d, t) => wdOf(d) === 0 && t >= 18 * 60 ? 0.15 : 1;
      const benefit = (d, sh) => {
        const [ws, we] = fill.windowOf(d), ivs = dayIv.get(d);
        let thinnest = Infinity, sum = 0;
        for (let t = Math.max(ws, parseTime(sh.in)); t < Math.min(we, parseTime(sh.out)); t += 30) {
          const n = ivs.reduce((c, [a, b]) => c + (a <= t && t < b ? 1 : 0), 0), w = timeWeight(d, t);
          thinnest = Math.min(thinnest, n / w);         // 이 근무가 덮는 시간 중 가장 사람 적은 곳 (한산한 시간은 덜 적게 침)
          sum += w / (n + 1);
        }
        return -thinnest * 1000 + sum;                  // 가장 얇은 시간을 덮는 근무 먼저, 같으면 더 많이 채우는 것
      };
      // 고르는 순서: 빈 시간을 더 메우는 것 → (주말이면) 사람 적은 시간대를 더 채우는 것 → 미들·마감·오픈 순
      const best = list => list.map((x, i) => ({ ...x, i, g: gapWith(x.d, x.sh), b: isWeekend(x.d) ? benefit(x.d, x.sh) : 0 }))
        .sort((a, b) => a.g - b.g || b.b - a.b || a.i - b.i)[0];
      const inWindow = (d, sh) => { const [ws, we] = fill.windowOf(d); return parseTime(sh.in) >= ws && parseTime(sh.out) <= we; };
      /* 단기 미소지기: 미들 → 그 밖의 시간(오픈·30분 단위) → 마감 순으로, 앞 단계에 넣을 수 있으면 뒤 단계는 안 씀 */
      const tierOf = (e, d, x) => Number(e.group) !== 3 ? 0 : x.kind === "mid" ? 0 : isClose(d, x.sh) ? 2 : 1;
      const pick = (e, d) => {
        const list = shapesFor(d).map(x => ({ d, kind: x.kind, sh: shiftFor(e, x) }))
          .filter(x => fits30(x.sh) && inWindow(d, x.sh) && !blockedBy(e, d, x.sh) && restOk(e, d, x.sh));
        if (!list.length) return undefined;
        const top = Math.min(...list.map(x => tierOf(e, d, x)));
        return best(list.filter(x => tierOf(e, d, x) === top));
      };
      // 빈 시간이 있는 날 먼저, 그다음 주말, 그다음 사람 적은 날
      // 빈 시간 있는 날 먼저, 그다음 '인원 ÷ 그날 무게'가 작은 날 — 토요일 1 · 일요일 0.75 · 평일 0.1
      // (토요일이 가장 많이, 일요일이 그다음, 평일은 정한 인원 위주)
      const dayWeight = d => wdOf(d) === 6 ? 1 : wdOf(d) === 0 ? 0.9 : 0.05;
      const roomOn = d => perDay.get(d) < fill.maxOf(d);   // 요일별 최대 인원이 아직 안 찼나
      const dayOrder = (a, b) => (gapWith(b.d) > 0) - (gapWith(a.d) > 0) ||
        perDay.get(a.d) / dayWeight(a.d) - perDay.get(b.d) / dayWeight(b.d) || a.r - b.r;
      slots.forEach((sl, i) => { if (assigned[i] !== null) perDay.set(sl.date, perDay.get(sl.date) + 1); });
      const weeksIn = [...new Set(fill.dates.map(weekOf))];
      // 일할 수 있는 날이 적은 사람부터 (최대 인원에 막히기 전에 자리를 잡게), 같으면 무작위
      const freeDays = e => fill.dates.filter(d => !wk(st.get(e.id), d).days.has(d) && pick(e, d)).length;
      const people = employees.filter(e => R(e).weekDays != null)
        .map(e => ({ e, n: freeDays(e), r: rand() })).sort((a, b) => a.n - b.n || a.r - b.r).map(x => x.e);
      for (const e of people) {
        const s = st.get(e.id);
        for (const m of weeksIn) {
          let need = R(e).weekDays - wk(s, m).days.size;
          if (need <= 0) continue;
          const opts = [];
          for (const d of fill.dates) {
            if (weekOf(d) !== m || wk(s, d).days.has(d) || !roomOn(d)) continue;
            const p = pick(e, d);
            if (p) opts.push({ d, r: rand(), tier: tierOf(e, d, p) });
          }
          // 단기는 미들로 들어갈 수 있는 날 먼저 (마감밖에 안 되는 날은 맨 뒤)
          opts.sort((a, b) => a.tier - b.tier || dayOrder(a, b));
          for (const o of opts) {
            if (need <= 0) break;
            if (wk(s, o.d).days.has(o.d) || !roomOn(o.d)) continue;
            const p = pick(e, o.d);                         // 넣는 순간의 쓰임새·앞뒤 날로 다시 고르기
            if (!p) continue;
            if (p.kind === "mid") midUse.set(o.d + "|" + p.sh.in, (midUse.get(o.d + "|" + p.sh.in) || 0) + 1);
            const h = hoursOf(p.sh);
            addTo(s, o.d, h);
            s.on.set(o.d, p.sh);
            s.total += h;
            perDay.set(o.d, perDay.get(o.d) + 1);
            dayIv.get(o.d).push([parseTime(p.sh.in), parseTime(p.sh.out)]);
            extras.push({ id: e.id, date: o.d, shift: p.sh });
            need--;
          }
        }
      }
    }
    // 날마다 아무도 없는 시간
    const gaps = [];
    if (fill) {
      const iv = new Map(fill.dates.map(d => [d, []]));
      slots.forEach((sl, i) => {
        if (assigned[i] === null) return;
        const sh = shiftFor(employees.find(e => e.id === assigned[i]), sl);
        iv.get(sl.date).push([parseTime(sh.in), parseTime(sh.out)]);
      });
      extras.forEach(x => iv.get(x.date).push([parseTime(x.shift.in), parseTime(x.shift.out)]));
      for (const d of fill.dates) for (const [a, b] of gapRanges(fill.windowOf(d), iv.get(d))) gaps.push({ date: d, from: fmtT(a), to: fmtT(b), min: b - a });
    }
    return { assigned, st, extras, gaps };
  }

  /* 만드는 기간에 월~일이 통째로 들어간 주만 주 근무일을 다 채웠는지 따진다 */
  function fullWeeks(slots, dates) {
    const set = new Set(dates);
    return [...new Set(dates.map(weekOf))].filter(m => window.ScheduleStore.weekDates(m).every(d => set.has(d)));
  }
  function shortfallsOf(employees, run, weeks) {
    const out = [];
    for (const e of employees) {
      const want = e.rules && e.rules.weekDays;
      if (want == null) continue;
      for (const m of weeks) {
        const w = run.st.get(e.id).weeks.get(m);
        const days = w ? w.days.size : 0;
        if (days < want) out.push({ id: e.id, name: e.name, week: m, days, want });
      }
    }
    return out;
  }

  /* 점수가 작을수록 좋은 근무표 */
  function cost(employees, run, weeks) {
    const unfilled = run.assigned.filter(x => x === null).length;
    const short = shortfallsOf(employees, run, weeks).reduce((a, s) => a + s.want - s.days, 0);
    const byGroup = {};
    for (const e of employees) (byGroup[e.group] = byGroup[e.group] || []).push(run.st.get(e.id).total);
    let spread = 0;
    for (const hs of Object.values(byGroup)) {
      const avg = hs.reduce((a, b) => a + b, 0) / hs.length;
      spread += hs.reduce((a, h) => a + (h - avg) ** 2, 0);
    }
    const gapMin = run.gaps.reduce((a, g) => a + g.min, 0);
    // 주 근무일 모자람 ≫ 못 채운 칸 ≫ 아무도 없는 시간 ≫ 시간 차이
    return short * 1e8 + unfilled * 1e6 + gapMin * 50 + spread;
  }

  /* 여러 번 섞어서 채워 보고 가장 나은 것을 고른다
     dates = 만드는 기간의 날짜들, fixed = 기간 밖 같은 주의 기존 근무 */
  function plan({ employees, slots, dates, fixed = {}, seed = 1, tries, planObj }) {
    dates = dates || [...new Set(slots.map(s => s.date))].sort();
    tries = tries || (slots.length > 80 ? 25 : 60);
    const weeks = fullWeeks(slots, dates);
    // 미들 넣기: 미들(12·13·14시)이 안 맞을 때 쓸 마감조 → 오픈조 모양 (planObj 가 있을 때만)
    const fill = planObj && {
      dates,
      shapesOf: d => {
        const p = planObj[isWeekend(d) ? "weekend" : "weekday"];
        return [{ kind: "close", ...shapes("close", p.close) }, { kind: "open", ...shapes("open", p.open) }];
      },
      // 하루 영업 시간 = 오픈 출근 ~ 마감조 퇴근
      windowOf: d => {
        const p = planObj[isWeekend(d) ? "weekend" : "weekday"];
        return [parseTime(p.open), parseTime(shapes("close", p.close).out)];
      },
      maxOf: d => (planObj.max && planObj.max[wdOf(d)] != null ? Number(planObj.max[wdOf(d)]) : Infinity),
      // 그 밖의 출근 시각: 영업 시간 안에서 30분마다 (사람마다 길이는 shiftFor 가 정함)
      flexOf: d => {
        const p = planObj[isWeekend(d) ? "weekend" : "weekday"], out = [];
        for (let t = parseTime(p.open); t < parseTime(shapes("close", p.close).out); t += 30) out.push({ kind: "flex", in: fmtT(t), out: fmtT(t + 7 * 60) });
        return out;
      },
    };
    const rand = rng(seed);
    let best = null, bestCost = Infinity;
    for (let t = 0; t < tries; t++) {
      const run = runOnce(employees, slots, rand, fixed, fill);
      const c = cost(employees, run, weeks);
      if (c < bestCost) { bestCost = c; best = run; }
      if (c === 0) break;
    }
    const shifts = Object.fromEntries(employees.map(e => [e.id, {}]));
    const unfilled = [];
    slots.forEach((sl, i) => {
      const id = best.assigned[i];
      if (id === null) {
        const fit = employees.filter(e => whoFits(sl.who, e));
        const free = fit.filter(e => fits30(shiftFor(e, sl)) && !blockedBy(e, sl.date, shiftFor(e, sl)));
        const why = !fit.length ? `${(WHO[sl.who] || WHO.any).label} 근무자가 없음`
          : !free.length ? "조건(불가 날짜·요일·시간) 때문에 들어갈 사람이 없음"
          : `들어갈 수 있는 ${free.length}명이 모두 그날 다른 근무 중이거나 주 근무일을 다 채움`;
        unfilled.push({ ...sl, why });
      } else shifts[id][sl.date] = shiftFor(employees.find(e => e.id === id), sl);
    });
    best.extras.forEach(x => { shifts[x.id][x.date] = x.shift; });
    const hours = Object.fromEntries(employees.map(e => [e.id, best.st.get(e.id).total]));
    // 주 근무일을 못 채운 이유: 조건상 일할 수 있는 날 수
    const shortfalls = shortfallsOf(employees, best, weeks).map(sf => {
      const e = employees.find(x => x.id === sf.id);
      const can = window.ScheduleStore.weekDates(sf.week).filter(d => fill && [...fill.shapesOf(d), ...fill.flexOf(d)]
        .some(x => { const sh = shiftFor(e, x), [ws, we] = fill.windowOf(d); return parseTime(sh.in) >= ws && parseTime(sh.out) <= we && !blockedBy(e, d, sh); }));
      const why = can.length < sf.want ? `조건상 일할 수 있는 날이 ${can.length}일뿐`
        : "일할 수 있는 날은 있지만 그날 최대 인원이 다 찼거나 마감 다음 날 오픈 금지라서 못 넣음";
      return { ...sf, can: can.length, why };
    });
    return { shifts, unfilled, hours, mids: best.extras.length, extraDates: best.extras.map(x => x.date), forced: [], gaps: best.gaps, shortfalls };
  }

  const isWeekend = date => [0, 6].includes(wdOf(date));
  const MID_STARTS = ["12:00", "13:00", "14:00"];   // 미들 출근 시간

  /* 영업 시간 [시작, 끝] 중 아무도 근무하지 않는 구간들 */
  function gapRanges([ws, we], ivs) {
    const out = [];
    let t = ws;
    for (const [a, b] of [...ivs].sort((x, y) => x[0] - y[0])) {
      if (a > t && t < we) out.push([t, Math.min(a, we)]);
      t = Math.max(t, b);
    }
    if (t < we) out.push([t, we]);
    return out;
  }
  const gapMinutes = (win, ivs) => gapRanges(win, ivs).reduce((a, [x, y]) => a + y - x, 0);
  /* 칸 모양 (7시간 기준): 오픈조는 출근 시간부터, 마감조는 마감 출근 시간 + 7시간에 끝남 */
  function shapes(kind, start) {
    const t = parseTime(start);
    return { in: fmtT(t), out: fmtT(t + 7 * 60) };
  }
  /* 근무 틀 + 날짜들 → 채울 칸 하나하나 */
  function slotsOf(planObj, dates) {
    const slots = [];
    dates.forEach(date => {
      const p = planObj[isWeekend(date) ? "weekend" : "weekday"];
      for (const kind of ["open", "close"]) {
        const sh = shapes(kind, p[kind]);
        // 마감 1명은 순번 10번 안 사람만
        for (let k = 0; k < p[kind + "Count"]; k++) slots.push({ date, kind, ...sh, ...(kind === "close" && k === 0 ? { who: "top10" } : {}) });
      }
    });
    return slots;
  }

  return { plan, slotsOf, shapes, shiftFor, blockedBy, whoFits, WHO, parseTime, wdOf, hoursOf, weekOf, addDays, MORNING };
})();
