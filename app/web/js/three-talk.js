/* 문장 → 직원 근무 조건 (화면 없음, 인터넷·AI 없음).
   parse("금요일은 나이트 2명, 근무자 B는 나이트 빼줘", 이름들, { ym }) → [{ src, ops, text }] 또는 [{ src, error }]
     1 글자를 앞에서부터 읽어 낱말(누구·요일·근무·숫자·안 함 …)로 자른다. 모르는 말이 하나라도 있으면 넣지 않고 알려 준다
     2 쉼표·'하고'로 나뉜 토막마다 낱말 묶음의 모양을 보고 조건 하나로 바꾼다
   apply(R, ops) → 바뀐 조건.  suggest(글, 이름들) → 비슷한 조건 문장들
   조건의 모양과 뜻은 three-planner.js (defaultRules · more) */
window.ThreeTalk = (function () {
  const T = window.ThreePlanner, WORK = ["Day", "Night", "Middle"], ALL = [1, 2, 3, 4, 5, 6, 0], WD = "일월화수목금토";
  const uniq = l => [...new Set(l)], wdSort = l => ALL.filter(g => l.includes(g)), not = ks => T.KINDS.filter(k => !ks.includes(k));
  const COUNT = { 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 열흘: 10, 한: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 혼자: 1, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
  const D1 = "[월화수목금토일]", END = "(?=$|[\\s,.·/~은는엔에만도의휴-]|마다)";

  /* ── 낱말 ── [종류, 모양, 값]. 위에 있는 것부터 맞춰 본다. 모양은 그 자리에서 시작해야 한다 */
  const re = s => new RegExp(s, "y");
  const LEX = [
    ["STOP", re("[\\n.;!?]+")], ["COMMA", re("[,，、]|그리고|또한?(?=\\s)")], ["WHEN", re("->|→|=>|⇒")], ["DOT", re("[·/&+()'\"“”‘’:-]")],
    ["DATE", re("(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일|(\\d{1,2})\\s*[/.]\\s*(\\d{1,2})(?!\\d)"), m => [Number(m[1] || m[3]), Number(m[2] || m[4])]],
    ["THIS", re("(\\d{1,2})월(?:달)?(?:에는|엔|에)?"), m => Number(m[1])], ["THIS", re("이번\\s*달(?:에는|엔|에)?|이달(?:에)?"), () => 0],
    ["LAST", re("말일|마지막\\s*날|월말")],
    ["NEXT", re("다음\\s*날|담\\s*날|이튿날|다음(?=\\s*(?:데이|나이트|미들|오픈|마감|휴무|day|night|middle))")],
    ["W", re("(?:하루도\\s*)?빠짐\\s*없이"), () => ALL], ["OTHER", re("다른\\s*(?:근무|걸|거|건|것)(?:로|은|는)?|나머지(?:는|\\s*(?:두|세|네|다섯)?\\s*(?:명|사람|직원)(?:은|는)?)?")], ["OUT", re("빠지(?:는|면|게|기|고)?|빠집|빠져|빠짐")], ["W", re("불금"), () => [5]], ["W", re("평일|주중"), () => [1, 2, 3, 4, 5]], ["W", re("주말"), () => [6, 0]], ["W", re("매일|맨날|날마다|모든\\s*요일|하루에|하루(?=\\s*(?:최대|최소|\\d+\\s*명|한\\s*명|두\\s*명))"), () => ALL],
    ["EACH", re("각각|각자|(?:1|한)\\s*(?:인|명|사람)\\s*당|인당|1인(?=\\s*(?:최대|최소))|(?:직원|사람|근무자)마다")],
    ["K", re("데이|day|오픈|오전|아침|주간|d(?=$|[\\s,.·/은는을를])"), () => "Day"],
    ["K", re("나이트|night|마감|야간|저녁|밤|n(?=$|[\\s,.·/은는을를])"), () => "Night"],
    ["K", re("미들|미드|middle|중간|m(?=$|[\\s,.·/은는을를])"), () => "Middle"],
    ["MON", re("한\\s*달|매월|매달|달마다|월마다|다달이|월(?=\\s*(?:최대|최소|\\d+\\s*(?:개|번|회)))")],
    ["WK", re("한\\s*주|일\\s*주일|매주|주마다|주당|주에|주(?=\\s*(?:\\d|최대|최소|하루|이틀|사흘|나흘|한|두|세(?!요)|네))")],
    ["ONE", re("(?:둘\\s*)?중\\s*(?:에\\s*|에서\\s*)?(?:최소\\s*|적어도\\s*)?(?:한|1)\\s*(?:명|사람)")],
    ["OK", re("ok|오케이|ㅇㅋ|ㄱㄴ|해도\\s*(?:돼|되|됨|괜찮)[가-힣]*|(?:할\\s*)?수\\s*있[가-힣]*|가능(?!하면|한\\s*한)[가-힣]*|허용[가-힣]*|괜찮[가-힣]*")],
    ["NEG", re("ㄴㄴ|노노|어려[가-힣]*|힘들[가-힣]*|곤란[가-힣]*|(?:할\\s*)?수\\s*없[가-힣]*|안\\s*되도록|열외[가-힣]*|지\\s*(?:않|말|못|마)[가-힣]*|않[가-힣]*|못(?=\\s|하|함|해|쉬|쉼|쉽|나|들|서|섬)|안(?=\\s|하|함|해|되|된|돼|됨|쉬|쉼|쉽|나|넣|들|시|넘|겹|서|섬|설|선|세)|불가능?|금지|없[가-힣]*|싫[가-힣]*|제외(?!하고|하면)[가-힣]*|빼(?!고|곤)[가-힣]*|뺀다?|뺌|말(?:아|자|것|게|기|라)[가-힣]*|말(?=\\s*것)")],
    ["BUT", re("빼고|빼곤|말고|말곤|제외하고|제외하면|외에|이외")],
    ["NUM", re("(\\d{1,2})\\s*(명|분|사람|인(?!당)|개|번|회|차례|일|날)?(?!\\d)|(하루|이틀|사흘|나흘|닷새|엿새|열흘)|(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*(명|분|사람|개|번|회|차례|날)|(둘(?!이|은|\\s*다)|셋|넷|혼자)(?=$|[\\s,.]|이|만|씩|서|면)"),
      m => ({ n: m[1] ? Number(m[1]) : COUNT[m[3] || m[4] || m[6]], u: m[6] ? "명" : { 인: "명", 명: "명", 분: "명", 사람: "명", 개: "개", 번: "개", 회: "개", 차례: "개", 일: "일", 날: "일" }[m[2] || m[5]] || (m[3] ? "일" : ""), digit: !!m[1] })],
    ["MAX", re("최대한?|까지|이하|이내|제한[가-힣]*|많아(?:야|도)|↓")], ["MIN", re("최소한?|적어도|이상|↑")], ["LT", re("미만")], ["OVER", re("초과|넘(?:게|으면|어가면|어가|어|는|기|김|겨|길)?")], ["EXACT", re("정확히|딱|꼭\\s*맞춰")],
    ["GO", re("총\\s*출동|풀출근")], ["RUNW", re("연근(?:무)?")], ["CNT", re("개수|횟수")], ["XX", re("연휴(?:무)?")], ["WX", re("주휴(?:무)?")],
    ["RUN", re("이어지(?=지)|이어지(?:면|는|게)?|몰리(?:면|지|게)?|연속(?:으로|해서|해|된|되게|적으로)?|연달아|연이어|이어서|내리|연짱(?:으로)?")], ["PAIR", re("붙여서?|붙이(?=지)|붙이(?:기|게|도록)?|붙어서?|몰아서?|묶어서?")],
    ["APART", re("분리[가-힣]*|따로|엇갈리게|엇갈려")], ["MATCH", re("맞춰[가-힣]*|맞추(?:기|게)")], ["BOTH", re("둘\\s*다|둘이서?|둘은|세트로|세트")],
    ["SAME", re("같이|함께|동시(?:에)?|한꺼번에|(?:같은|한)\\s*날(?:에)?|동일하게|똑같이|겹(?:치게|치면|치기|침|쳐서|쳐|치)?")],
    ["ALL", re("전\\s*직원|모든\\s*(?:직원|사람|근무자)|직원\\s*(?:모두|전원|전부|전체|들)|전원|모두|전부|다들|다\\s*같이|누구(?:나|도|든)|아무도")], ["FULL", re("풀(?=\\s*근무)|다(?=\\s*(?:나오|나와|나옴|출근|근무))")],
    ["OR", re("아니면|또는|혹은")],
    ["W", re(`(${D1})(?:요일)?\\s*(?:~|-|부터)\\s*(${D1})(?:요일)?(?:까지)?`), m => { const a = ALL.indexOf(WD.indexOf(m[1])), b = ALL.indexOf(WD.indexOf(m[2])); return a <= b ? ALL.slice(a, b + 1) : [...ALL.slice(a), ...ALL.slice(0, b + 1)]; }],
    ["W", re(`${D1}(?:요일|욜)`), m => [WD.indexOf(m[0][0])]],
    ["WS", re(`${D1}{2,7}(?:요일)?${END}`), m => { const l = [...m[0].replace("요일", "")]; return uniq(l).length === l.length ? l.map(c => WD.indexOf(c)) : null; }],
    ["WORK", re("근무(?!표|자)일?|출근|일(?=\\s*(?:안|못|하|합|한|할|해|함|시)(?![가-힣]*요일))|나오(?:기|게|는|지)?|나와|나옴")], ["", re("일(?=\\s*없)")],
    ["WS", re(`${D1}${END}`), m => [WD.indexOf(m[0])]],
    ["K", re("휴무(?:일)?|휴일|휴가|연차|월차|쉬는|쉽(?=니)|쉬|쉼|쉴|쉰|오프|off|휴(?=$|[\\s,./은는])|x(?=$|[\\s,.·/은는])"), () => "X"],
    ["ONLY", re("만(?=$|[\\s,.·/]|으로|하|해|함|쉬)|전담[가-힣]*|전용")],
    ["AFTER", re("(?:하고\\s*)?나(?:면|서)|(?:한|선|하고\\s*난)\\s*(?:뒤|다음)(?:에는|엔|에)?")], ["", re("(?:서|하)?고(?=\\s*(?:온|난|다음|담|나))|온|난")],
    ["WHEN", re("(?:인|일|한|하는|할|서는|설|선)?\\s*(?:날|때|땐|경우)(?:에는|엔|에|은|는|이면|마다)?|(?:하|서|이)?면")], ["AFTER", re("뒤(?:에는|엔|에)?|후(?:에는|엔|에)?|다음에")],
    ["", re("고\\s*싶[가-힣]*|싶[가-힣]*|잡아[가-힣]*|주(?=지)")], ["AND", re("(?:되|돼|하)는데|이고|하고|(?:서)?고(?=\\s|,|$)")], ["", re("조(?=$|[\\s,.은는이가를에로만의와과랑])|자(?=$|[\\s,.은는이가를에로만의])|타임|파트|(?:니다|습니다|세요|으세요|십시오|구요|네요|죠)|갑니다|짜[가-힣]*|세워[가-힣]*|세우(?:기|게|도록)?|섬|설|선|서(?=$|[\\s,.]|는|야|지)|돌려[가-힣]*|보장|필요[가-힣]*|필수|정기(?:적으로)?|담당|원합니다|원해요?|주기|가요|건(?=$|[\\s,.])|것|거(?=$|[\\s,.])|하루만")],
    ["", re("도록|마다|은|는|이나|이랑|이|가|을|를|에서|에는|에|엔|의|도|으로|로|와|과|랑|나|및|요|씩|님|씨|인(?=\\s)")],
    ["", re("해\\s*주세요|해\\s*줘요?|주세요|줘요?|해라|합니다|한다|하기|하게|하도록|하는|하지|할게요?|해야|해서|해|하|함|할|한|시켜[가-힣]*|시키[가-힣]*|넣어[가-힣]*|넣기|넣게|넣|들어가[가-힣]*|들어감|서게|서기|부탁[가-힣]*|좀|꼭|무조건|반드시|절대로?|항상|늘|되게|됩니다|된다|돼[가-힣]*|됨|되(?!도록)[가-힣]*|게|기|지|도록|어야|어도|어|있[가-힣]*|이에요|예요|임|입니다|야|다|만|지정|배정[가-힣]*|배치[가-힣]*|고정[가-힣]*|직원|근무자|인원|사람|동안|안에|총|수")],
  ];

  /* 이름 · 이름만(성 빼고) · 직책으로 부를 수 있다. 같은 말로 두 명이 불리면 되묻는다 */
  function aliases(names) {
    const out = new Map(), add = (s, l) => { s = s.toLowerCase().replace(/\s+/g, ""); if (s) out.set(s, uniq([...(out.get(s) || []), ...l])); };
    names.forEach((n, p) => {
      add(n, [p]);
      if (/^[가-힣]{3}$/.test(n)) add(n.slice(1), [p]);
      if (/^근무자 [A-F]$/.test(n)) add(n.slice(-1), [p]);
      if (p) ["매니저", "mgr", "엠지알"].forEach(r => add(r + p, [p]));
    });
    add("점장님", [0]); add("점장", [0]);
    for (const [a, l] of out) if (l.length > 1) out.set(a, { many: l, word: a });
    const m = names.map((_, p) => p).slice(1);
    ["매니저", "mgr"].forEach(r => { add(r + "들", m); if (!out.has(r)) out.set(r, m.length === 1 ? m : { many: m, word: r === "mgr" ? "MGR" : r }); });
    return [...out].sort((a, b) => b[0].length - a[0].length);
  }
  const roleWord = /(?:매니저|점장|mgr)(?![\s]*\d|들)|님|씨/iy;

  /* 글 → 낱말들. 모르는 말은 { t:"?", w } */
  function lex(text, names) {
    const s = text.normalize("NFC").toLowerCase(), al = aliases(names), out = [];
    let i = 0;
    const word = at => { let a = at, b = at; while (a > 0 && !/[\s,.]/.test(s[a - 1])) a--; while (b < s.length && !/[\s,.]/.test(s[b])) b++; return [a, b]; };
    scan: while (i < s.length) {
      if (s[i] !== "\n" && /\s/.test(s[i])) { i++; continue; }
      const prev = out[out.length - 1], fresh = !i || /[\s,.·/\-]/.test(s[i - 1]), glued = prev && prev.b === i;
      if (prev && prev.t === "N") { roleWord.lastIndex = i; const m = roleWord.exec(s); if (m) { i += m[0].length; prev.b = i; continue; } }
      for (const [a, who] of al) {                          // 이름 속 빈칸은 있어도 없어도 된다
        let j = i, k = 0;
        while (k < a.length && j < s.length) { if (s[j] === a[k]) { j++; k++; } else if (/\s/.test(s[j]) && k) j++; else break; }
        if (k < a.length || (/\d$/.test(a) && /\d/.test(s[j] || "")) || (/^[a-z]$/.test(a) && /[a-z]/.test(s[j] || ""))) continue;
        if (!fresh && !(glued && ["", "AND", "N"].includes(prev.t))) continue;
        out.push(who.many ? { t: "AMB", v: who, a: i, b: j } : { t: "N", v: who, a: i, b: j });
        i = j;
        continue scan;
      }
      for (const [t, r, f] of LEX) {
        r.lastIndex = i;
        const m = r.exec(s);
        if (!m || !m[0]) continue;
        if (t === "WS" && !(fresh || (prev && prev.t === "W"))) continue;                    // 한 글자 요일은 낱말 첫머리에서만
        if (t === "WORK" && m[0] === "일" && prev && prev.t === "W" && prev.short) continue;   // "토 일 안 함" 의 일은 요일
        if (t === "" && fresh && /^(?:이|가|나|로|수|도|의|과|와|지|기|게|어|다|한|할|하|야|인)$/.test(m[0]) && /[가-힣]/.test(s[i + 1] || "")) continue;   // 낱말 첫 글자를 조사로 잘못 자르지 않게
        const v = f ? f(m) : m[0];
        if (v === null) continue;
        out.push({ t: t === "WS" ? "W" : t, v, a: i, b: i + m[0].length, short: t === "WS" });
        i += m[0].length;
        continue scan;
      }
      const [a, b] = word(i);
      out.push({ t: "?", w: text.normalize("NFC").slice(a, b), a: i, b });
      i = Math.max(b, i + 1);
    }
    /* 한 낱말이 두 뜻인 것 풀기, 앞뒤를 봐야 아는 것 정하기 */
    const l = out.filter(x => x.t && x.t !== "DOT").flatMap(x => ({ RUNW: [{ ...x, t: "RUN" }, { ...x, t: "WORK" }], GO: [{ ...x, t: "ALL" }, { ...x, t: "WORK" }], XX: [{ ...x, t: "K", v: "X" }, { ...x, t: "PAIR", soft: true }], WX: [{ ...x, t: "WK" }, { ...x, t: "K", v: "X" }] }[x.t] || [x]));
    l.forEach((x, i) => {
      const a = l[i - 1], b = l[i + 1];
      if (x.t === "OUT") Object.assign(x, a && a.t === "K" && a.v !== "X" ? { t: "NEG" } : { t: "K", v: "X" });                                                             // 마감에서 빠짐 = 안 함, 화요일에 빠짐 = 휴무
      if (x.t === "W" && x.short && s[x.a] === "월" && x.b === x.a + 1 && l.every(y => y === x || y.t !== "W") && l.some(y => y.t === "NUM" && y.v.u !== "명") && !l.some(y => y.t === "COMMA" || y.t === "AND")) Object.assign(x, { t: "MON", v: "한 달" });      // 월 휴무 9개
      if (x.t === "K" && /^x$/.test(s.slice(x.a, x.b)) && a && (a.t === "RUN" || a.t === "WORK" || a.t === "K") && !(b && b.t === "K")) x.t = "NEG";        // 나이트X = 나이트 안 함
      if (x.t === "AFTER" && a && a.t === "K" && b && b.t !== "NEXT" && l.slice(i + 1).some(y => y.t === "K") && !l.some(y => y.t === "RUN")) x.t = "NEXT";                // 나이트 뒤엔 휴무
    });
    return l.filter((x, i) => !(x.t === "AFTER" && l[i + 1] && l[i + 1].t === "NEXT")).flatMap((x, i, r) =>
      (x.t === "K" && /^휴(무)?일$/.test(s.slice(x.a, x.b)) && r[i + 1] && r[i + 1].t === "N" && r.slice(0, i).some(y => y.t === "N") ? [x, { t: "WHEN", a: x.b, b: x.b }] : [x]));        // 가 휴무일에 나는 …
  }

  /* 쉼표·이음말에서 토막 내기. 같은 종류끼리(월, 화 / 데이, 나이트)는 한 덩어리다 */
  function clauses(tokens) {
    const out = [[]], cur = () => out[out.length - 1];
    tokens.forEach((x, i) => {
      if (x.t === "STOP") { out.push([]); cur().fresh = true; return; }
      if (x.t !== "COMMA" && x.t !== "AND") { cur().push(x); return; }
      const a = tokens[i - 1], b = tokens[i + 1];
      if (a && b && a.t === b.t && ["N", "W", "K", "DATE"].includes(a.t) && (x.t === "COMMA" || x.v === "하고") && !(a.t === "K" && (a.v === "X") !== (b.v === "X"))) return;
      out.push([]);
    });
    /* '월 오픈 화 마감', '가 월휴 나 화휴' 처럼 쉼표 없이 이어 쓴 것도 나눈다 */
    const JOIN = ["SAME", "WHEN", "NEXT", "ONE", "RUN", "NUM", "BUT", "APART", "MATCH", "BOTH", "OR"];
    return out.filter(c => c.length).flatMap(c => {
      if (c.some(x => JOIN.includes(x.t))) return [c];
      const r = [[]];
      c.forEach((x, i) => {
        const now = r[r.length - 1], act = now.some(y => y.t === "K" || y.t === "WORK"), next = c.slice(i).some(y => y.t === "K" || y.t === "WORK");
        if ((x.t === "W" || x.t === "N") && act && next && now.some(y => y.t === x.t) && c[i - 1].t !== x.t) r.push([]);
        r[r.length - 1].push(x);
      });
      r[0].fresh = c.fresh;
      return r;
    });
  }

  const pick = (l, t) => l.filter(x => x.t === t), s0 = (l, w) => l.some(x => x.t === "BOTH" && typeof x.v === "string" && x.v.startsWith(w));
  class Say extends Error {}
  const no = t => { throw new Say(t); };

  /* 토막 하나 → 조건들. base = 앞 토막의 { who, wds } (빠졌을 때 이어받는다) */
  function read(c, names, ctx, base) {
    const odd = c.filter(x => x.t === "?");
    if (odd.length) no(`${uniq(odd.map(x => `‘${x.w}’`)).join(", ")}: 알아듣지 못했어요`);
    const amb = c.find(x => x.t === "AMB");
    if (amb) no(`‘${amb.v.word}’: ${amb.v.many.length}명이 있어요. 이름으로 적어 주세요 (${amb.v.many.map(p => names[p]).join(", ")})`);
    const both = c.some(x => x.t === "BOTH");                                          // '둘은 같이 쉬지 않게' = 앞에 말한 두 사람
    c = c.flatMap(x => {
      const two = uniq(pick(c, "N").flatMap(y => y.v)).length > 1, none = !c.some(y => y.t === "N"), cnt = c.some(y => y.t === "NUM"), lim = c.some(y => ["MAX", "MIN", "OVER", "LT"].includes(y.t));
      if (x.t === "FULL") return none ? [{ ...x, t: "ALL" }] : [];
      if (x.t === "MATCH") return two && !cnt ? [{ ...x, t: "SAME" }] : [];
      if (x.t === "BOTH") return two && !c.some(y => y.t === "W" || y.t === "SAME") && (c.some(y => y.t === "NEG") || s0(c, "세트")) ? [{ ...x, t: "SAME" }] : [];
      if (x.t === "APART") return [{ ...x, t: "SAME" }, { ...x, t: "NEG" }];
      if (x.t === "SAME" && none && lim && c.some(y => y.t === "NUM" && y.v.u === "명")) return [];                       // 동시에 2명까지
      return [x];
    });
    const or = c.find((x, i) => x.t === "OR" && !(i && c[i - 1].t === "K" && c[i + 1] && c[i + 1].t === "K"));
    if (or) no(`‘${or.v}’은 근무끼리만 쓸 수 있어요 (예: Day 또는 휴무)`);
    c = c.filter((x, i) => x.t !== "OR" && !(x.t === "ONLY" && c[i + 1] && c[i + 1].t === "BUT"));
    /* '빼고': 바로 앞 덩어리의 나머지로 바꾼다. 근무 뒤에 아무 근무도 없으면 '안 함' */
    c = c.slice();
    for (let i = c.findIndex(x => x.t === "BUT"); i >= 0; i = c.findIndex(x => x.t === "BUT")) {
      const t = i ? c[i - 1].t : "";
      let j = i;
      while (j > 0 && c[j - 1].t === t) j--;
      const group = c.slice(j, i), v = uniq(group.flatMap(x => x.v));
      let put = [];
      if (t === "K" && c.slice(i + 1).some(x => x.t === "NEG")) {                           // 오픈 말고는 안 돼 = 오픈만
        if (c.slice(i + 1).some(x => x.t === "K" || x.t === "WORK" || x.t === "OK")) no("‘빼고’와 ‘안 함’이 섞여 있어요. 나눠서 적어 주세요");
        c = [...c.slice(0, i), { ...c[i], t: "ONLY" }, ...c.slice(i + 1).filter(x => x.t !== "NEG" && x.t !== "OTHER")];
        continue;
      }
      if (t === "N") put = [{ t: "N", v: names.map((_, p) => p).filter(p => !v.includes(p)) }];
      else if (t === "W") put = [{ t: "W", v: ALL.filter(g => !v.includes(g)) }];
      else if (t === "K") put = c.slice(i + 1).some(x => x.t === "K") ? [] : [...group, { t: "NEG" }];
      else no("‘빼고’ 앞에 이름, 요일, 근무 중 하나를 적어 주세요");
      const rest = c.slice(i + 1).filter(x => x.t !== "OTHER");
      c = [...c.slice(0, j), ...put, ...(t === "K" && put.length ? rest.filter(x => x.t !== "ALL" && x.t !== "OK" && x.t !== "WORK") : rest)];
      if (t === "N") c = c.filter(x => x.t !== "ALL");
    }
    const has = t => c.some(x => x.t === t), idx = t => c.findIndex(x => x.t === t);
    const neg = l => pick(l, "NEG").length % 2 === 1, only = (l, t) => l.some((x, i) => x.t === "ONLY" && i && l[i - 1].t === t);
    const kinds = l => uniq(pick(l, "K").map(x => x.v)), nums = pick(c, "NUM").map(x => x.v = { ...x.v });
    const all = has("ALL") || has("EACH"), named = uniq(pick(c, "N").flatMap(x => x.v)), said = !named.length && both && base.who && base.who.length === 2 ? base.who : named;
    let wds = has("W") ? wdSort(pick(c, "W").flatMap(x => x.v)) : null;
    /* 누구: 적힌 사람 > 모두 > 앞 토막에서 이어받기. need 면 꼭 있어야 한다 */
    const who = need => said.length ? said : all ? [-1] : base.who ? base.who : need ? no("누구의 조건인지 이름을 적어 주세요") : [-1];
    /* 근무 낱말들 → 할 수 있는 근무 */
    const allow = l => {
      const ks = kinds(l), work = l.some(x => x.t === "WORK");
      if (!ks.length) return work ? (neg(l) ? ["X"] : WORK) : neg(l) ? ["X"] : null;
      if (neg(l) && ks.includes("X") && ks.length > 1) no("휴무와 다른 근무를 한꺼번에 ‘안 함’으로 쓸 수 없어요. 나눠서 적어 주세요");
      if (neg(l)) return not(ks);
      if (ks.includes("X")) return ks.length > 1 || !only(l, "K") ? ks : ["X"];
      return only(l, "K") || (work && only(l, "WORK")) ? [...ks, "X"] : ks;
    };
    const good = ks => (ks && ks.length && ks.length < 4 ? ks : no("어떤 근무인지 적어 주세요 (Day, Night, Middle, 휴무)"));
    /* 숫자와 최대·최소. bare = 그냥 숫자만 적었을 때 */
    const bound = (n, bare) => {
      const g = neg(c);
      if (has("OVER")) return g ? ["max", n] : no("‘넘게’는 최대나 최소로 적어 주세요");
      if (has("LT")) return ["max", n - 1];
      if (has("MIN")) return g ? ["max", n - 1] : ["min", n];
      if (has("MAX") || only(c, "NUM")) return ["max", n];
      return [bare, n];
    };
    const ks = kinds(c), out = [], more = m => out.push({ t: "more", m }), set = v => out.push({ t: "set", v });
    const lack = l => { for (const t of l) if (has(t)) no("이 조건은 이렇게 섞어서 쓸 수 없어요. 나눠서 적어 주세요"); };
    /* 읽어 놓고 쓰지 않은 낱말이 있으면 뜻이 달라진 것이므로 받아들이지 않는다 */
    const idle = i => !c.slice(i + 1).some(y => ["N", "K", "WORK", "NUM", "W"].includes(y.t)) || (ks.join() === "X" && !has("WORK") && !c.slice(0, i).some(y => y.t === "N" || y.t === "W"));       // '쉬는 날 …은 일요일' 처럼 뜻을 바꾸지 않는 '날'
    const PLAIN = ["N", "W", "K", "WORK", "NEG", "ALL", "EACH", "EXACT"], done = (...ok) => {
      const i = c.findIndex(x => !PLAIN.includes(x.t) && !ok.includes(x.t) && !(x.t === "WHEN" && idle(c.indexOf(x))));
      if (i >= 0) no(`‘${ctx.text.slice(c[i].a, c[i].b).trim()}’ 부분을 어떻게 써야 할지 몰라요. 나눠서 적어 주세요`);
      return out;
    };

    /* ① 다음 날 */
    if (has("NEXT")) {
      lack(["W", "NUM", "DATE", "MON", "WK"]);
      const i = idx("NEXT"), a = kinds(c.slice(0, i)), right = c.slice(i + 1), b = kinds(right);
      if (a.length !== 1) no("어떤 근무의 다음 날인지 적어 주세요 (예: Night 다음 날 휴무)");
      const free = !said.length && !base.who;
      if (right.some(x => x.t === "OK") && !has("ONLY")) { if (a[0] === "Night" && b.join() === "Day" && free) { set({ nd: false }); return out; } no("‘가능’은 Night 다음 날 Day에만 쓸 수 있어요"); }
      const k = good(allow(right));
      if (a[0] === "Night" && k.join() === not(["Day"]).join() && (free || all)) set({ nd: true });
      else who().forEach(p => more({ t: "next", who: p, k: a[0], ks: k }));
      return out;
    }
    /* ② 날짜: 1/5 · 1월 5일 = 그 달 지정 휴무,  매월 15일 · 말일 = 달마다 */
    const now = pick(c, "THIS");
    if (now.some(x => x.v && x.v !== Number(ctx.ym.slice(5)))) no(`지금 보이는 달은 ${Number(ctx.ym.slice(5))}월이에요. 그 달로 넘긴 뒤 적거나 ${now[0].v}/15처럼 날짜로 적어 주세요`);
    const doms = nums.filter(x => x.u === "일" && x.digit).map(x => x.n);
    const single = !has("RUN") && !has("WK") && !has("MAX") && !has("MIN") && !has("PAIR") && doms.length && nums.every(x => x.u === "일") && !has("MON") && !has("LAST") && (now.length > 0 || doms.every(n => n > 7)) && !(now.length && ks.length && c.findIndex(x => x.t === "K") < idx("NUM"));
    if (has("DATE") || single || (now.length && has("LAST"))) {
      const k = !ks.length && !has("WORK") && base.off ? ["X"] : allow(c), ps = who(true), [y, m] = ctx.ym.split("-").map(Number);
      if (!k || k.join() !== "X") no("날짜 하나에는 휴무만 넣을 수 있어요 (예: 1/5 휴무)");
      for (const [mm, dd] of has("DATE") ? pick(c, "DATE").map(x => x.v) : [...doms, ...(has("LAST") ? [T.monthDates(ctx.ym).length] : [])].map(n => [m, n])) {
        const yy = [y, y + 1, y - 1].sort((a, b) => Math.abs((a - y) * 12 + mm - m) - Math.abs((b - y) * 12 + mm - m))[0], date = `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
        if (mm < 1 || mm > 12 || !T.monthDates(date.slice(0, 7)).includes(date)) no(`${mm}/${dd}은 없는 날짜예요`);
        ps.flatMap(p => (p < 0 ? names.map((_, i) => i) : [p])).forEach(p => out.push({ t: "off", date, who: p }));
      }
      return done("DATE", "NUM", "THIS", "LAST", "ONLY");
    }
    if (has("LAST") || (has("MON") && doms.length && !has("RUN") && !has("MAX") && !has("MIN") && !pick(c, "MON").some(x => /^한/.test(x.v)) && (!ks.length || idx("NUM") < idx("K") || c[idx("NUM") - 1].t === "MON") && !nums.some(x => x.u !== "일"))) {
      const k = good(allow(c)), ps = who(true), days = [...doms, ...(has("LAST") ? [0] : [])];
      if (days.some(n => n > 31)) no("1일부터 31일 사이로 적어 주세요");
      for (const p of ps) for (const day of days) {
        if (p >= 0 && day === 1 && k.join() === "Day") set({ first: p });
        else if (p >= 0 && day === 0 && k.join() === "Night") set({ last: p });
        else more({ t: "date", who: p, day, ks: k });
      }
      return done("MON", "NUM", "LAST", "ONLY");
    }
    /* ③ 휴무 붙이기 · 연속 */
    if (has("PAIR") && (neg(c) || (ks.length && ks.join() !== "X"))) c = c.map(x => (x.t === "PAIR" ? { ...x, t: "RUN" } : x));          // 이틀 넘게 붙이지 마 = 연속
    if (has("PAIR") && wds) c = c.filter(x => !x.soft);                                                                                // 금토 연휴 = 금·토 휴무
    if (has("PAIR") || (has("RUN") && ks.join() === "X" && !neg(c) && !has("MAX") && !has("MIN") && !has("OVER") && nums.length < 2 && !has("AFTER"))) {
      lack(["W", "DATE"]);
      if (ks.join() !== "X" || neg(c)) no("붙이는 것은 휴무만 할 수 있어요 (예: 휴무 이틀 이상 붙이기)");
      if (nums.length && nums[0].n !== 2) no("휴무 붙이기는 이틀만 할 수 있어요");
      who().forEach(p => more({ t: "pair", who: p }));
      return done("PAIR", "RUN", "NUM", "MIN");
    }
    if (has("RUN")) {
      lack(["W", "DATE", "MON", "WK"]);
      if (nums.length === 2 && ks.join() === "X" && !said.length && c.findIndex(x => x.t === "K") > idx("RUN")) {           // 5일 연속 근무하면 2일 휴무
        const [a, b] = nums.map(x => x.n);
        if (a < 3 || a > 6 || b < 1 || b > 2) no("연속 근무는 3~6일, 그 뒤 휴무는 1~2일로 정할 수 있어요");
        set({ run: true, runMax: a, runRest: b });
        return done("RUN", "NUM", "AFTER", "WHEN");
      }
      if (nums.length > 1) no("숫자를 하나만 적어 주세요");
      if (!nums.length && !neg(c)) no("며칠까지 연속인지 적어 주세요 (예: Night 최대 3일 연속)");
      let [op, n] = nums.length ? bound(nums[0].n, "bare") : ["max", 1];
      if (op === "min") no("연속은 최대 며칠로만 정할 수 있어요");
      if (op === "bare" && neg(c)) n--;                          // 3일 연속 금지 = 최대 2일
      if (n < 1 || n > 6) no("연속은 1~6일 사이로 적어 주세요");
      if (!ks.length && !said.length && !base.who) {
        if (n < 3) no("모두의 연속 근무는 3~6일로 정할 수 있어요");
        set({ run: true, runMax: n });
      } else for (const p of who()) for (const k of ks.length ? ks : ["work"]) more({ t: "row", who: p, k, n });
      return done("RUN", "NUM", "MAX", "MIN", "OVER", "LT", "ONLY", "CNT", ...(has("MAX") ? ["OK"] : []));
    }
    /* ④ 두 사람 사이 */
    const w = idx("WHEN"), left = w > 0 ? c.slice(0, w) : [], right = w > 0 ? c.slice(w + 1) : [];
    if (w > 0 && pick(left, "N").length && pick(right, "N").length) {
      const a = uniq(pick(left, "N").flatMap(x => x.v)), b = uniq(pick(right, "N").flatMap(x => x.v)), ka = good(allow(left.filter(x => x.t !== "ONLY"))), kb = good(allow(right));
      if (a.some(x => b.includes(x))) no("서로 다른 두 사람을 적어 주세요");
      for (const x of a) for (const y of b) more(ka.join() === "X" && kb.length === 3 && !kb.includes("X") ? { t: "apart", a: x, b: y, k: "X" } : { t: "when", a: x, kas: ka, b: y, ks: kb });
      return done("WHEN", "ONLY");
    }
    if (has("ONE") || has("SAME")) {
      lack(["W", "NUM", "MON", "WK"]);
      if (said.length < 2) {
        if (has("SAME") && ks.join() === "X" && neg(c) && !said.length) { more({ t: "head", wds: ALL, k: "X", op: "max", n: 1 }); return done("SAME"); }
        no("누구와 누구인지 두 사람을 적어 주세요");
      }
      const pairs = said.flatMap((a, i) => said.slice(i + 1).map(b => [a, b]));
      if (has("ONE")) {
        if (said.length > 2 || (ks.length ? ks.join() !== "X" : !has("WORK")) || neg(c)) no("‘둘 중 한 명은 근무’만 쓸 수 있어요");
        more({ t: "apart", a: said[0], b: said[1], k: "X" });
      } else if (!ks.length && has("WORK") && neg(c)) pairs.forEach(([a, b]) => more({ t: "when", a, kas: WORK, b, ks: ["X"] }));
      else if (!ks.length && !has("WORK")) no("같은 날 무엇을 하는지 적어 주세요 (예: 같은 날 휴무 안 함)");
      else pairs.forEach(([a, b]) => (ks.length ? ks : ["X"]).forEach(k => more({ t: neg(c) ? "apart" : "same", a, b, k })));
      return done("SAME", "ONE", "ONLY");
    }
    /* ⑤ 몇 명 */
    if (!said.length && nums.length && ks.some(k => k !== "X") && (wds || base.wds) && nums.every(x => !x.u)) nums.forEach(x => { x.u = "명"; });      // 금요일 나이트 2
    if (nums.length === 1 && nums[0].u === "명" && !ks.length && has("WORK") && !neg(c) && nums[0].n === names.length && !said.length) {            // 네 명 다 나와
      out.push({ t: "need", wds: wds || base.wds || no("무슨 요일인지 적어 주세요 (예: 토요일 전원 근무)"), f: "M", v: "all" });
      return done("NUM");
    }
    if (nums.some(x => x.u === "명")) {
      if (said.length) no("몇 명인지와 이름은 함께 쓸 수 없어요. 나눠서 적어 주세요");
      const days = wds || base.wds || ALL;
      let wait = [], hold = null, open = false, nots = pick(c, "NEG").length - (has("OVER") || (has("MIN") && neg(c)) ? 1 : 0);
      const put = (l, n) => l.forEach(k => {
        const [op, v] = bound(n, "exact");
        if (v < 0 || v > names.length) no(`직원은 ${names.length}명이에요`);
        if (k === "Day" || k === "Night" || (k === "Middle" && op === "exact")) {
          if (op !== "exact" && !(only(c, "NUM") && op === "max")) no("Day·Night 인원은 최대·최소 없이 딱 몇 명으로만 정할 수 있어요");
          if (v > 3) no("인원은 3명까지 정할 수 있어요");
          out.push({ t: "need", wds: days, f: k[0], v });
        } else (op === "exact" ? ["max", "min"] : [op]).forEach(o => more({ t: "head", wds: days, k, op: o, n: v }));
      });
      for (const x of c) {
        if (x.t === "NEG" && wait.length && !open && !has("OVER") && !has("MIN") && !wait.includes("X")) { wait.forEach(k => out.push({ t: "need", wds: days, f: k[0], v: 0 })); wait = []; nots--; }      // 미들 없이 오픈 2명
        if (x.t === "K") { if (open) wait = []; open = false; if (hold !== null) { put([x.v], hold); hold = null; } else wait.push(x.v); }
        if (x.t === "NUM") { if (wait.length && !open) { put(wait, x.v.n); open = true; } else hold = x.v.n; }
      }
      if (hold !== null || (wait.length && !open) || !out.length) no("어떤 근무가 몇 명인지 적어 주세요 (예: 금요일 Night 2명)");
      if (nots) no("‘없다·안 한다’가 섞여 있어서 뜻을 정하기 어려워요. 최대나 최소로 적어 주세요 (예: 매일 휴무 최소 1명)");
      return done("NUM", "MAX", "MIN", "OVER", "LT", "ONLY", "OK", "CNT");
    }
    /* ⑥ 한 주 휴무 · 한 달/한 주 개수 */
    if (nums.length) {
      if (nums.length > 1) no("숫자를 하나만 적어 주세요");
      const n = nums[0].n;
      if (wds) no("요일과 개수는 함께 쓸 수 없어요. 나눠서 적어 주세요");
      const work = has("WK") ? ks.filter(k => k !== "X") : ks, five = has("WK") && !ks.length && nums[0].u === "일" && n > 3;          // 주 5일 = 주 5일 근무
      if (!work.length && (ks.length || has("WORK") || five)) {
        if (!has("WK")) no("근무 일수는 한 주로 적어 주세요 (예: 한 주 5일 근무)");
        if (has("MAX") || has("MIN") || has("OVER") || has("LT")) no("한 주 휴무는 딱 며칠로만 정할 수 있어요");
        const v = ks.length ? n : 7 - n;
        if (said.length || (!all && base.who)) { if (v < 1 || v > 5) no("한 주 휴무는 1~5일로 정할 수 있어요"); who().forEach(p => more({ t: "week", who: p, n: v })); }
        else { if (v < 1 || v > 3) no("모두의 한 주 휴무는 1~3일로 정할 수 있어요"); set({ week: true, weekOff: v }); }
        return done("NUM", "WK", "ONLY");
      }
      if (!work.length) no("어떤 근무의 개수인지 적어 주세요 (예: Night 최대 10개)");
      const [op, v] = bound(n, "exact"), per = has("WK") ? "week" : "month";
      if (op === "exact" && neg(c)) no("최대인지 최소인지 적어 주세요 (예: Night 최대 10개)");
      if (v < 0 || v > (per === "week" ? 7 : 31)) no("개수가 너무 많거나 적어요");
      if (!said.length && !base.who && per === "month" && op === "max" && work.join() === "Day,Night" && v >= 1) { set({ cap: true, capMax: v }); return done("NUM", "MAX", "OVER", "LT", "MIN", "MON", "THIS", "ONLY", "CNT"); }
      for (const p of who()) for (const k of work) for (const o of op === "exact" ? ["max", "min"] : [op]) more({ t: "count", who: p, k, per, op: o, n: v });
      return done("NUM", "MAX", "MIN", "OVER", "LT", "ONLY", "MON", "WK", "THIS", "OK", "CNT");
    }
    /* ⑦ 전원 근무 */
    if (has("ALL") && has("WORK") && !neg(c)) {
      if (ks.join() === "Middle" && said.length === 1) { set({ mid: said[0] }); return done(); }
      if (!ks.length && !said.length) { out.push({ t: "need", wds: wds || base.wds || no("무슨 요일인지 적어 주세요 (예: 토요일 전원 근무)"), f: "M", v: "all" }); return done(); }
    }
    /* ⑧ 누가 (무슨 요일에) 무엇을 */
    if (pick(c, "NEG").length > 2 || (has("OK") && has("NEG"))) no("‘안 함’과 ‘가능’이 섞여 있어서 뜻을 정하기 어려워요. 나눠서 적어 주세요");
    if (!wds && base.wds && ks.length && !has("NEG") && !has("ONLY") && !has("OK")) wds = base.wds;                          // 일요일 마감은 가, 오픈은 나
    const k = allow(c);
    if (!k) no(said.length || wds ? "무엇을 할지 적어 주세요 (Day, Night, Middle, 휴무)" : "조건으로 알아들을 말이 없어요");
    if (!wds) {
      const work = ks.filter(x => x !== "X");
      if (!work.length) no("무슨 요일인지 적어 주세요 (예: 화요일 휴무)");
      const ps = who(true).flatMap(p => (p < 0 ? names.map((_, i) => i) : [p]));
      if (has("OK") && !has("ONLY")) ps.forEach(p => out.push({ t: "no", who: p, ks: work, on: false }));
      else if (neg(c)) ps.forEach(p => out.push({ t: "no", who: p, ks: work, on: true }));
      else if (only(c, "K") || has("ONLY")) ps.forEach(p => out.push({ t: "no", who: p, ks: WORK.filter(x => !work.includes(x)), on: true, all: true }));
      else no(`${work.join("·")}를 어떻게 할지 적어 주세요 (예: ${work[0]} 안 함, ${work[0]}만, ${work[0]} 최대 10개)`);
      return done("OK", "ONLY");
    }
    if (!said.length && !all && !base.who && neg(c) && ks.length && !ks.includes("X")) { ks.forEach(x => out.push({ t: "need", wds, f: x[0], v: 0 })); return done(); }                    // 수요일 미들 없음
    if (has("OK") && !has("ONLY")) no("요일에 ‘가능’은 쓸 수 없어요. 넣어 둔 조건은 ✕로 빼 주세요");
    const flip = only(c, "W") && !neg(c), days = flip ? ALL.filter(g => !wds.includes(g)) : wds;              // 금요일만 나이트 = 다른 요일은 나이트 안 함
    if (!days.length) no("요일을 다시 확인해 주세요");
    if (k.length === 3 && !k.includes("X") && !said.length && (all || !base.who)) { out.push({ t: "need", wds: days, f: "M", v: "all" }); return done("ONLY"); }          // 일요일 휴무자 없게
    who(true).forEach(p => more({ t: "day", who: p, wds: days, ks: flip ? not(k.length === 3 ? k : ks.length ? ks : k) : k }));
    return done("ONLY", "WK", "OK");
  }

  const opText = (o, names) => {
    const s = o.t === "set" ? o.v : {};
    if (o.t === "more") return T.moreText(o.m, names);
    if (o.t === "off") return `${T.md(o.date)} ${names[o.who]} 휴무`;
    if (o.t === "need") return `${T.wdText(o.wds)} ` + (o.v === "all" ? "전원 근무" : `${{ D: "Day", N: "Night", M: "Middle" }[o.f]} ${o.v}명`);
    if (o.t === "no") return `${names[o.who]} ${o.all && o.ks.length === 2 ? WORK.find(k => !o.ks.includes(k)) + "만" : o.ks.join("·") + (o.on ? " 안 함" : " 가능")}`;
    if (s.runRest) return `${s.runMax}일 연속 근무하면 ${s.runRest}일 휴무`;
    if (s.runMax) return `근무 최대 ${s.runMax}일 연속`;
    if (s.weekOff) return `한 주 휴무 ${s.weekOff}일`;
    if (s.capMax) return `Day·Night 한 달 최대 ${s.capMax}개`;
    if (s.nd !== undefined) return `Night 다음 날 Day ${s.nd ? "안 함" : "가능"}`;
    if (s.first !== undefined) return `매월 1일 ${names[s.first]} Day`;
    if (s.last !== undefined) return `매월 말일 ${names[s.last]} Night`;
    return `전원 근무일 ${names[s.mid]} Middle`;
  };

  function parse(text, names, ctx) {
    const out = [], src = text.normalize("NFC");
    ctx = { ...ctx, text: src };
    let base = {};
    for (const c of clauses(lex(text, names))) {
      if (c.fresh) base = {};
      const item = { src: src.slice(c[0].a, c[c.length - 1].b).trim() };
      try {
        const ops = read(c, names, ctx, base);
        for (const o of ops) if (o.t === "more" && !T.normRules({ more: [o.m] }, names.length).more.length) no("쓸 수 없는 조건이에요");
        item.ops = ops;
        item.text = ops.map(o => opText(o, names)).join(", ");
      } catch (err) { if (!(err instanceof Say)) throw err; item.error = err.message; }
      const n = uniq(c.filter(x => x.t === "N").flatMap(x => x.v)), w = c.filter(x => x.t === "W").flatMap(x => x.v);
      base = { who: n.length ? n : c.some(x => x.t === "ALL") || (item.ops || []).some(o => o.t === "need" || o.t === "set" || o.m && o.m.who === undefined) ? undefined : base.who, wds: w.length ? wdSort(w) : n.length ? undefined : base.wds, off: !!item.ops && item.ops.every(o => o.t === "off") };
      out.push(item);
    }
    return out;
  }

  /* 같은 자리를 정하는 조건은 새것으로 바꾼다 (Night 최대 10개 → 8개) */
  const slot = m => (["count", "row", "week", "head", "pair"].includes(m.t) ? [m.t, m.who, m.k, m.per, m.op, m.wds].join("|") : JSON.stringify(m));
  function apply(R, ops) {
    const r = JSON.parse(JSON.stringify(R));
    for (const o of ops) {
      if (o.t === "set") Object.assign(r, o.v);
      if (o.t === "need") o.wds.forEach(g => { r.need[g][o.f] = o.v; });
      if (o.t === "no") r.no[o.who] = WORK.filter(k => (o.all ? o.ks.includes(k) : o.ks.includes(k) ? o.on : r.no[o.who].includes(k)));
      if (o.t === "more") { const m = T.normRules({ more: [o.m] }, r.no.length).more[0], i = r.more.findIndex(x => slot(x) === slot(m)); if (i < 0) r.more.push(m); else r.more[i] = m; }
    }
    return r;
  }

  /* ── 비슷한 조건 추천 ── 알아들은 이름·요일·근무·숫자를 틀에 끼운다. [문장, 맞춰 볼 낱말] */
  const FORMS = [
    [x => `${x.a} ${x.w} 휴무`, "W X 쉬"], [x => `${x.a} ${x.w} ${x.k} 안 함`, "W K NEG 빼"], [x => `${x.a} ${x.w} ${x.k}만`, "W K ONLY"], [x => `${x.a} ${x.w} 근무`, "W WORK"],
    [x => `${x.a} ${x.k} 안 함`, "K NEG 빼"], [x => `${x.a} ${x.k}만`, "K ONLY 전담"], [x => `${x.w} ${x.k} ${x.n || 2}명`, "W K 명 인원"], [x => `${x.w} 전원 근무`, "W ALL WORK"],
    [x => `${x.a}·${x.b} 같은 날 휴무 안 함`, "N2 X SAME NEG ONE 번갈아 교대 따로"], [x => `${x.a}·${x.b} 같은 날 휴무`, "N2 X SAME"], [x => `${x.a} 휴무인 날 ${x.b} ${x.k}`, "N2 X K WHEN 대신"],
    [x => `${x.a} 한 달 ${x.k} 최대 ${x.n || 10}개`, "K 개 MAX MON 횟수"], [x => `${x.a} 한 달 ${x.k} 최소 ${x.n || 5}개`, "K 개 MIN MON 횟수"], [x => `${x.a} 한 주 ${x.k} 최대 ${x.n || 2}개`, "K 개 MAX WK 횟수"],
    [x => `${x.a} ${x.k} 최대 ${x.n || 3}일 연속`, "K RUN MAX 일 계속"], [x => `근무 최대 ${x.n || 5}일 연속`, "RUN WORK MAX 일 계속"], [x => `Night 다음 날 ${x.k === "Night" ? "휴무" : x.k + " 안 함"}`, "NEXT K X AFTER"],
    [x => `${x.a} 한 주 휴무 ${x.n || 3}일`, "X WK 일"], [x => `한 주 휴무 ${x.n || 2}일`, "X WK 일"], [x => `모두 휴무 이틀 이상 붙이기`, "X PAIR RUN 몰아 이어"], [x => `매일 휴무 최대 ${x.n || 1}명`, "X 명 MAX 인원"],
    [x => `${x.w} Middle 최소 ${x.n || 1}명`, "W 명 MIN 인원"], [x => `${x.a} 매월 ${x.n || 15}일 휴무`, "X MON DATE 일"], [x => `매월 1일 ${x.a} Day`, "MON DATE 1일 첫"], [x => `매월 말일 ${x.a} Night`, "LAST MON 마지막"],
    [x => `${x.d} ${x.a} 휴무`, "DATE X"], [x => `Day·Night 한 달 최대 ${x.n || 13}개`, "K 개 MAX MON"],
  ];
  const STEMS = ["나이트", "데이", "미들", "휴무", "마감", "오픈", "연속", "최대", "최소", "같이", "다음 날", "전원", "근무", "금지"];
  function suggest(text, names, ctx, max = 6) {
    const end = /[^\s,.]+$/.exec(text), full = end && STEMS.find(w => w !== end[0] && w.startsWith(end[0])), whole = text;
    if (full) text = text.slice(0, end.index) + full;                                      // 치다 만 말: '나이' → 나이트
    const tk = lex(text, names), v = t => tk.filter(x => x.t === t).flatMap(x => x.v), who = uniq([...v("N"), ...tk.filter(x => x.t === "AMB").flatMap(x => x.v.many)]), ks = v("K"), num = tk.find(x => x.t === "NUM"), wds = v("W");
    const rest = names.map((_, i) => i).filter(p => !who.includes(p)), a = who.length ? who[0] : rest[1], b = who.length > 1 ? who[1] : rest.find(p => p !== a), date = tk.find(x => x.t === "DATE");
    const x = { a: names[a], b: names[b], w: T.wdText(wds.length ? wdSort(wds) : [2]), k: ks.find(k => k !== "X") || "Night", n: num && num.v.n > 0 && num.v.n, d: date ? date.v.join("/") : `${Number(ctx.ym.slice(5))}/10` };
    const tags = new Set([...tk.map(t => t.t), ...ks.map(k => (k === "X" ? "X" : "K")), ...(who.length > 1 ? ["N2"] : []), ...(num && num.v.u ? [num.v.u] : [])]);
    if (!ks.some(k => k !== "X")) tags.delete("K");
    const words = text.toLowerCase().split(/[\s,.]+/).filter(Boolean), last = words[words.length - 1] || "";
    return FORMS.map(([f, t], i) => {
      const s = f(x), want = t.split(" ");
      let score = want.filter(y => tags.has(y)).length * 2 - (words.length ? want.filter(y => /^[A-Z]/.test(y) && !tags.has(y)).length * 0.3 : 0);
      for (const y of tags) if (/^(W|X|N2|NEXT|SAME|RUN|WK|MON|LAST|DATE|PAIR)$/.test(y) && !want.includes(y)) score -= 1;
      if (last && s.toLowerCase().includes(last)) score += 1;
      if (words.some(y => want.some(z => !/^[A-Z]/.test(z) && y.includes(z)))) score += 3;
      return { s, score, i };
    }).filter(o => (!words.length || o.score > 0) && o.s !== whole.trim() && parse(o.s, names, ctx).every(p => p.ops)).sort((p, q) => q.score - p.score || p.i - q.i).slice(0, words.length ? max : 99).map(o => o.s);
  }

  return { parse, apply, suggest, lex };
})();
