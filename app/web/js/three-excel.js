/* 직원 근무표 → 엑셀 파일. 탭 1 "N월 캘린더"(맨 앞, 보기용), 탭 2 "N월 근무표"(원본 데이터).
   캘린더의 날짜·이름·근무와 근무 요약은 모두 근무표 탭을 보는 수식이라, 근무표 탭만 고치면 따라 바뀐다. */
window.ThreeExcel = (function () {
  const T = window.ThreePlanner;
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const px = n => (n - 5) / 7;           // 열 너비: 픽셀 → 엑셀 글자 수
  const pt = n => n * 0.75;              // 행 높이: 픽셀 → 포인트
  const C = argb => ({ argb: "FF" + argb });
  const fill = c => ({ type: "pattern", pattern: "solid", fgColor: C(c), bgColor: C(c) });
  const CENTER = { horizontal: "center", vertical: "middle" };
  const DATE = 'm"/"d';                  // 그냥 m/d 면 한국어 윈도우에서 2-1 로 나온다
  const FONT = "맑은 고딕";
  const KIND = {   // 캘린더: 배경 / 글자
    Day: ["FEF9C3", "854D0E"], Night: ["EDE9FE", "5B21B6"], Middle: ["CFFAFE", "155E75"], X: [null, "9CA3AF"],
  };
  const LIST = { Day: "FFF59D", Night: "CE93D8", Middle: "80CBC4", X: "EEEEEE" };   // 근무표: 200 단계
  const utc = d => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)); };

  /* { ym, names, days, at(날짜)→근무|null, rule:조건, rules:[글] } */
  function build(ExcelJS, { ym, names, days, at, rule, rules }) {
    const [Y, M] = ym.split("-").map(Number), dates = T.monthDates(ym), weeks = T.weeksOf(ym);
    const wb = new ExcelJS.Workbook();
    const cal = wb.addWorksheet(`${M}월 캘린더`, { views: [{ showGridLines: false }], pageSetup: { orientation: "portrait", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
    const ws = wb.addWorksheet(`${M}월 근무표`, { views: [{ state: "frozen", ySplit: 1 }], pageSetup: { orientation: "portrait", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
    const ref = `'${M}월 근무표'!`, n = names.length, L = "CDEFGH", Z = L[n - 1];      // 근무자 열 C~Z, 그다음이 주차 · 점검
    const rowOf = Object.fromEntries(dates.map((d, i) => [d, i + 2])), lastRow = dates.length + 1;

    /* ── 근무표 탭 ── */
    [64, 64, ...names.map(() => 96), 64, 64].forEach((w, i) => { ws.getColumn(i + 1).width = px(w); });
    ws.getRow(1).values = ["날짜", "요일", ...names, "주차", "점검"];
    const before = at(T.addDays(dates[0], -1));
    const okOf = (d, i) => (T.dayOk(rule, d, days[d], i ? days[dates[i - 1]] : before) ? "OK" : "확인");
    dates.forEach((d, i) => {
      const r = i + 2, row = ws.getRow(r);
      row.getCell(1).value = utc(d);
      row.getCell(1).numFmt = DATE;
      row.getCell(2).value = DOW[T.wd(d)];
      days[d].forEach((k, p) => {
        const c = row.getCell(3 + p);
        c.value = k || null;
        c.dataValidation = { type: "list", allowBlank: true, formulae: ['"Day,Night,Middle,X"'], showErrorMessage: true, errorTitle: "근무", error: "Day, Night, Middle, X 중에서 고르세요" };
      });
      row.getCell(3 + n).value = weeks.findIndex(w => w.includes(d)) + 1;
      // 1일은 윗행이 머리글이라 전월 말일 근무를 수식 안에 적어 비교한다
      const prev = i ? `C${r - 1}:${Z}${r - 1}` : `{${names.map((_, p) => `"${(before && before[p]) || ""}"`).join(",")}}`;
      const need = rule.need[T.wd(d)], nd = rule.nd ? `,SUMPRODUCT((${prev}="Night")*(C${r}:${Z}${r}="Day"))=0` : "";
      row.getCell(4 + n).value = { formula: `IF(AND(COUNTIF(C${r}:${Z}${r},"Day")=${need.D},COUNTIF(C${r}:${Z}${r},"Night")=${need.N}${nd}),"OK","확인")`, result: okOf(d, i) };
    });
    for (let r = 1; r <= lastRow; r++) for (let c = 1; c <= 4 + n; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { name: FONT, size: 10, bold: r === 1 };
      cell.alignment = CENTER;
      if (r === 1) cell.fill = fill("F3F3F3");
    }
    ws.addConditionalFormatting({ ref: `C2:${Z}${lastRow}`, rules: Object.entries(LIST).map(([k, c], i) => ({ type: "cellIs", operator: "equal", priority: i + 1, formulae: [`"${k}"`], style: { fill: fill(c) } })) });
    ws.addConditionalFormatting({ ref: `${"GHIJ"[n - 3]}2:${"GHIJ"[n - 3]}${lastRow}`, rules: [{ type: "cellIs", operator: "equal", priority: 9, formulae: ['"확인"'], style: { font: { bold: true, color: C("C4271F") } } }] });

    /* ── 캘린더 탭 ── */
    [24, 64, 80, 72, 72, 72, 72, 72, 72, 72].forEach((w, i) => { cal.getColumn(i + 1).width = px(w); });
    const thin = { style: "thin", color: C("D9D9D9") }, med = { style: "medium", color: C("999999") };
    const box = (r1, c1, r2, c2) => {      // 안쪽 얇은 선, 바깥쪽 중간 굵기 선
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++)
        cal.getCell(r, c).border = { top: r === r1 ? med : thin, bottom: r === r2 ? med : thin, left: c === c1 ? med : thin, right: c === c2 ? med : thin };
    };
    const put = (r, c, value, o = {}) => {
      const cell = cal.getCell(r, c);
      cell.value = value;
      cell.font = { name: FONT, size: o.size || 10, bold: !!o.bold, color: C(o.color || "000000") };
      cell.alignment = o.left ? { horizontal: "left", vertical: "middle" } : CENTER;
      if (o.fill) cell.fill = fill(o.fill);
      return cell;
    };
    const kindOpt = k => ({ bold: k !== "X", color: KIND[k][1], fill: KIND[k][0] });

    cal.mergeCells("B2:J2");
    put(2, 2, `${Y}년 ${M}월 근무 캘린더`, { size: 18, bold: true });
    cal.getRow(2).height = pt(44);
    put(3, 3, "범례", { bold: true });
    T.KINDS.forEach((k, i) => put(3, 4 + i, k, kindOpt(k)));
    cal.getRow(3).height = pt(30);

    ["주차", "근무자", "월", "화", "수", "목", "금", "토", "일"].forEach((t, i) =>
      put(5, 2 + i, t, { bold: true, color: "FFFFFF", fill: i === 7 ? "2563EB" : i === 8 ? "DC2626" : "434343" }));
    box(5, 2, 5, 10);
    weeks.forEach((week, w) => {
      const top = 6 + w * (n + 1);
      cal.mergeCells(top, 2, top + n, 2);
      put(top, 2, `${w + 1}주차`, { bold: true });
      put(top, 3, "날짜", { bold: true, fill: "F3F3F3" });
      names.forEach((n, p) => put(top + 1 + p, 3, { formula: `${ref}$${L[p]}$1`, result: n }));
      week.forEach((d, i) => {
        const c = 4 + i, r = rowOf[d], known = at(d);
        const date = put(top, c, r ? { formula: `${ref}A${r}`, result: utc(d) } : utc(d),
          { bold: true, fill: "F3F3F3", color: i === 5 ? "1D4ED8" : i === 6 ? "DC2626" : r ? "000000" : "9CA3AF" });
        date.numFmt = DATE;
        for (let p = 0; p < n; p++) {
          if (r) put(top + 1 + p, c, days[d][p] ? { formula: `${ref}${L[p]}${r}`, result: days[d][p] } : { formula: `${ref}${L[p]}${r}&""`, result: "" });
          else if (known && known[p]) put(top + 1 + p, c, known[p]);
          else put(top + 1 + p, c, null, { fill: "EEEEEE" });
        }
      });
      box(top, 2, top + n, 10);
    });
    const end = 5 + weeks.length * (n + 1);
    cal.addConditionalFormatting({ ref: `D6:J${end}`, rules: T.KINDS.map((k, i) => ({
      type: "cellIs", operator: "equal", priority: i + 1, formulae: [`"${k}"`],
      style: { font: { bold: k !== "X", color: C(KIND[k][1]) }, ...(KIND[k][0] ? { fill: fill(KIND[k][0]) } : {}) },
    })) });

    /* 근무 요약 (B열부터 사람 수만큼) · 근무 규칙 (3명이면 옆 G, 더 많으면 요약 아래) */
    const s = end + 2, st = T.stats({ ym, days, count: n }), at0 = n > 3 ? [s + 7, 2] : [s, 7];
    put(s, 2, "구분", { bold: true, color: "FFFFFF", fill: "434343" });
    names.forEach((n, p) => put(s, 3 + p, { formula: `${ref}$${L[p]}$1`, result: n }, { bold: true, color: "FFFFFF", fill: "434343" }));
    ["Day", "Night", "Middle", "X"].forEach((k, i) => {
      put(s + 1 + i, 2, k === "X" ? "X (휴무)" : k, k === "X" ? { bold: true } : kindOpt(k));
      for (let p = 0; p < n; p++) put(s + 1 + i, 3 + p, { formula: `COUNTIF(${ref}${L[p]}$2:${L[p]}$${lastRow},"${k}")`, result: st[p][k] });
    });
    put(s + 5, 2, "총 근무일", { bold: true });
    for (let p = 0; p < n; p++) put(s + 5, 3 + p, { formula: `SUM(${L[p]}${s + 1}:${L[p]}${s + 3})`, result: st[p].work }, { bold: true });
    box(s, 2, s + 5, 2 + n);
    put(at0[0], at0[1], "근무 규칙", { bold: true, left: true });
    rules.forEach((t, i) => put(at0[0] + 1 + i, at0[1], "• " + t, { left: true }));
    for (let r = 5; r <= Math.max(s + 5, at0[0] + rules.length); r++) cal.getRow(r).height = pt(30);
    return wb;
  }

  async function makeBlob(model) {
    const ExcelJS = await window.ExcelExport.loadExcelJS();
    const buf = await build(ExcelJS, model).xlsx.writeBuffer();
    return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  async function download(model) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await makeBlob(model));
    a.download = `직원근무표_${model.ym}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return { build, makeBlob, download };
})();
