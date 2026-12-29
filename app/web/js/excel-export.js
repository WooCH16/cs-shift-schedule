/* 엑셀표 → .xlsx 파일 다운로드.
   화면의 엑셀표와 같은 줄·칸·선으로 시트를 만든다 (ExcelJS 사용 — vendor 폴더의 파일을 누를 때만 불러옴, 인터넷 연결 없음). */
window.ExcelExport = (function () {
  const EXCELJS_URL = "vendor/exceljs/exceljs.min.js";
  const FONT = { name: "맑은 고딕", size: 11 };
  const BLACK = { argb: "FF000000" };
  const GRAY = { argb: "FFC8C8C8" };
  const DOT_GRAY = { argb: "FFB5B5B5" };

  let loading = null;
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = EXCELJS_URL;
        s.onload = () => resolve(window.ExcelJS);
        s.onerror = () => { loading = null; reject(new Error("ExcelJS 를 불러오지 못했습니다")); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  /* 시트 배치
     1행: 주차 이름 (오른쪽 위)
     2~3행: 머리 (이름/요일 · 날짜 · 출근/퇴근)
     4행~: 점장 · MGR (직원 근무가 있을 때만)
     그다음: 미소지기 | 입사일, 그 아래 사람마다 한 줄
     A 번호 · B 이름 · C 입사일 · D~ 날짜마다 출근/퇴근 두 칸 */
  function buildWorkbook(ExcelJS, table) {
    const nDates = table.dates.length;
    const lastCol = 3 + nDates * 2;
    const staff = table.staff || [], STAFF = 4;                  // 맨 위 점장 · MGR 줄 (없으면 0줄)
    const HEAD = 2, SECTION = STAFF + staff.length, FIRST = SECTION + 1;
    const lastRow = FIRST + table.rows.length - 1;

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(sheetName(table.weekLabel), {
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      views: [{ showGridLines: false }],
    });

    ws.getColumn(1).width = 5;
    ws.getColumn(2).width = 9;
    ws.getColumn(3).width = 11;
    for (let c = 4; c <= lastCol; c++) ws.getColumn(c).width = 8;

    const put = (r, c, v) => { ws.getCell(r, c).value = v; };

    /* 1행: 주차 이름 */
    ws.mergeCells(1, lastCol - 3, 1, lastCol);
    put(1, lastCol - 3, table.weekLabel);

    /* 2~3행: 머리 */
    ws.mergeCells(HEAD, 1, HEAD + 1, 3);
    put(HEAD, 1, "이름/요일");
    table.dates.forEach((d, i) => {
      const c = 4 + i * 2;
      ws.mergeCells(HEAD, c, HEAD, c + 1);
      put(HEAD, c, d.label);
      put(HEAD + 1, c, "출근");
      put(HEAD + 1, c + 1, "퇴근");
    });

    /* 점장 · MGR: 직책(두 칸) | 이름 | 날짜마다 출근/퇴근 */
    staff.forEach((row, i) => {
      const r = STAFF + i;
      put(r, 3, row.name);
      row.cells.forEach((cell, k) => {
        if (!cell || !cell.in) return;
        put(r, 4 + k * 2, cell.in);
        put(r, 5 + k * 2, cell.out);
      });
      if (i && staff[i - 1].role === row.role) return;
      let n = 1;
      while (staff[i + n] && staff[i + n].role === row.role) n++;
      ws.mergeCells(r, 1, r + n - 1, 2);
      put(r, 1, row.role);
    });

    /* 묶음 이름 */
    ws.mergeCells(SECTION, 1, SECTION, 2);
    put(SECTION, 1, "미소지기");
    put(SECTION, 3, "입사일");

    /* 5행~: 사람별 */
    table.rows.forEach((row, i) => {
      const r = FIRST + i;
      put(r, 1, row.no ?? "");
      put(r, 2, row.name);
      put(r, 3, row.hired);
      row.cells.forEach((cell, k) => {
        if (!cell) return;
        put(r, 4 + k * 2, cell.in);       // 원본 표기 그대로 글자로 ("7:30", "25:00")
        put(r, 5 + k * 2, cell.out);
      });
    });

    /* 선: 칸 사이 세로선·가로선을 한 번만 정해 양쪽 칸에 똑같이 넣는다 */
    const vline = c => {                 // 열 c 오른쪽 선 (c=0 은 표 왼쪽 끝)
      if (c === 0 || c === lastCol) return { style: "medium", color: BLACK };
      if (c <= 3) return { style: "thin", color: BLACK };
      return (c - 3) % 2 === 1 ? { style: "thin", color: GRAY }   // 출근 | 퇴근
                               : { style: "thin", color: BLACK }; // 날짜 | 날짜
    };
    const groupChange = r => {
      const i = r - FIRST;
      return i > 0 && i < table.rows.length && table.rows[i].group !== table.rows[i - 1].group;
    };
    const hline = r => {                 // 행 r 아래 선 (r=HEAD-1 은 표 위 끝)
      if (r === HEAD - 1 || r === lastRow) return { style: "medium", color: BLACK };
      if (r === SECTION || (staff.length && r === SECTION - 1)) return { style: "medium", color: BLACK };
      if (r < SECTION) return { style: "thin", color: BLACK };
      return groupChange(r + 1) ? { style: "medium", color: BLACK } : { style: "dotted", color: DOT_GRAY };
    };

    for (let r = HEAD; r <= lastRow; r++) {
      ws.getRow(r).height = r < FIRST ? 20 : 21;
      for (let c = 1; c <= lastCol; c++) {
        const cell = ws.getCell(r, c);
        cell.font = FONT;
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = { top: hline(r - 1), bottom: hline(r), left: vline(c - 1), right: vline(c) };
      }
    }
    staff.forEach((row, i) => row.role !== "점장" && row.cells.forEach((cell, k) => {      // MGR 마감 = 노랑, 오픈 = 파랑 글씨
      if (!cell || !cell.in) return;
      const c = ws.getCell(STAFF + i, 4 + k * 2);
      if (cell.kind === "Night") { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEB9C" } }; c.font = { ...FONT, color: { argb: "FF9C5700" } }; }
      if (cell.kind === "Day") c.font = { ...FONT, bold: true, color: { argb: "FF4472C4" } };
    }));
    ws.getRow(1).height = 24;
    const wk = ws.getCell(1, lastCol - 3);
    wk.font = { ...FONT, size: 12 };
    wk.alignment = { horizontal: "right", vertical: "middle" };

    return wb;
  }

  /* 시트 이름: 엑셀이 막는 글자 \ / ? * [ ] : 빼고 31자까지 */
  function sheetName(label) {
    const s = String(label || "").replace(/[\\/?*\[\]:]/g, " ").trim().slice(0, 31);
    return s || "근무표";
  }
  /* 파일 이름: 윈도우가 막는 글자 빼기 */
  function fileName(label) {
    const s = String(label || "").replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "");
    return `근무표${s ? "_" + s : ""}.xlsx`;
  }

  async function makeBlob(table) {
    const ExcelJS = await loadExcelJS();
    const buf = await buildWorkbook(ExcelJS, table).xlsx.writeBuffer();
    return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  async function download(table) {
    const blob = await makeBlob(table);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName(table.weekLabel);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return { download, makeBlob, loadExcelJS, sheetName, fileName };
})();
