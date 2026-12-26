/* 엑셀표에서 바로 고치기 — 출근·퇴근 칸을 누르면 그 자리에서 입력하고, 칸을 벗어나면 저장한다.
   Enter/Shift+Enter 아래·위, Tab/Shift+Tab 다음·이전 칸, ↑↓ 위·아래, ←→ 옆 칸, Esc 취소, Ctrl+Z 되돌리기.
   - 빈 날에 한쪽만 넣으면 그 사람의 하루 근무 시간만큼 반대쪽을 채운다.
   - 칸을 비우면 그날 근무를 지운다.
   저장할 때마다 저장본을 새로 읽어 그 사람의 그 날짜만 바꾼다 (다른 창에서 고친 내용을 덮지 않게). */
(function () {
  const Store = window.ScheduleStore, P = window.ShiftPlanner, View = window.ScheduleView;
  const box = document.getElementById("excel-view");
  const undoBtn = document.getElementById("undo-btn");
  const LATEST = 30 * 60;        // 퇴근은 30:00(다음 날 6시)까지
  const OVERNIGHT_MAX = 16 * 60; // '1:00' 을 다음 날 새벽으로 읽어 줄 때의 최대 근무 길이

  const fmt = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
  const md = date => { const [, m, d] = date.split("-").map(Number); return `${m}/${d}`; };

  /* "9" → "9:00", "930" → "9:30", "9시" → "9:00" */
  function tidyTime(text) {
    let t = String(text ?? "").trim().replace(/시$/, "").replace(/[.;\s]/g, ":");
    if (/^\d{1,2}$/.test(t)) t += ":00";
    else if (/^\d{3,4}$/.test(t)) t = t.slice(0, -2) + ":" + t.slice(-2);
    return t;
  }

  /* 입력한 글자 → 그날의 새 근무. { shift } 또는 { error } */
  function nextShift(e, cur, f, text) {
    const t = tidyTime(text);
    if (t === "") return { shift: null };
    let m = Store.parseTime(t);
    if (m === null || m > LATEST) return { error: "시간은 9:30 처럼 넣어 주세요" };
    let start, end;
    if (!cur) {
      const len = (e.rules && e.rules.dayHours != null ? e.rules.dayHours : Store.defaultHours(e.group)) * 60;
      if (f === "in") { start = m; end = m + len; }
      else { if (m - len < 0) m += 24 * 60; end = m; start = m - len; }
    } else {
      start = Store.parseTime(cur.in);
      end = Store.parseTime(cur.out);
      if (f === "in") {
        if (m >= end) end = m + (end - start);              // 퇴근보다 늦은 출근 → 근무 길이를 그대로 두고 옮김
        start = m;
      } else {
        if (m <= start && m + 24 * 60 - start <= OVERNIGHT_MAX) m += 24 * 60;   // 새벽 퇴근: 1:00 → 25:00
        end = m;
      }
    }
    if (end <= start) return { error: "퇴근이 출근보다 빨라요" };
    if (end > LATEST) return { error: "퇴근이 다음 날 6시를 넘어요" };
    return { shift: { in: fmt(start), out: fmt(end) } };
  }

  const Staff = window.StaffShifts;
  const find = (id, date) => (Staff.isStaff(id) ? Staff.get(id, date) : Store.load().employees.find(x => x.id === id));

  /* 저장: 그 사람의 그 날짜만 바꾼다 */
  function write(id, date, shift) {
    if (Staff.isStaff(id)) { Staff.set(id, date, shift); return; }
    const d = Store.load(), e = d.employees.find(x => x.id === id);
    if (!e) throw new Error("근무자를 찾을 수 없어요");
    if (shift) e.shifts[date] = shift; else delete e.shifts[date];
    Store.save(d);
  }

  /* ── 되돌리기 ── */
  const undoStack = [];
  const showUndo = () => { undoBtn.disabled = !undoStack.length; };
  async function undo() {
    const u = undoStack.pop();
    showUndo();
    if (!u) return;
    const e = find(u.id, u.date);
    if (!e || !same(e.shifts[u.date], u.after)) { toast("다른 곳에서 바뀐 칸이라 되돌리지 않았어요"); return; }
    try { write(u.id, u.date, u.before); } catch (err) { undoStack.push(u); showUndo(); toast(err.message); return; }
    await View.refresh();
    toast(`${e.name} ${md(u.date)} 근무를 되돌렸어요`);
  }
  undoBtn.addEventListener("click", undo);

  /* ── 칸 편집 ── */
  let ed = null;   // 지금 고치는 칸 { input, td, id, date, f, first }

  const cellOf = k => box.querySelector(`tr[data-id="${CSS.escape(k.id)}"] td[data-date="${k.date}"][data-f="${k.f}"]`);
  const keyOf = td => ({ id: td.parentNode.dataset.id, date: td.dataset.date, f: td.dataset.f });

  function open(k) {
    const td = k && cellOf(k);
    if (!td) return;
    const first = td.textContent;
    const input = document.createElement("input");
    input.className = "xl-in";
    input.value = first;
    input.autocomplete = "off";
    input.setAttribute("aria-label", `${td.parentNode.querySelector(".name").textContent} ${md(k.date)} ${k.f === "in" ? "출근" : "퇴근"}`);
    td.textContent = "";
    td.appendChild(input);
    ed = { ...k, input, td, first };
    input.focus();
    input.select();
  }
  function close() {
    if (!ed) return;
    const { td, first } = ed;
    ed = null;              // 먼저 비워야 입력칸이 사라질 때의 blur 가 다시 저장하지 않는다
    td.textContent = first;
  }

  /* 저장하고 닫는다. 값이 틀렸으면 false (stay 면 칸을 빨갛게 두고 남아 있음, 아니면 원래 값으로) */
  function commit(stay) {
    if (!ed) return true;
    const { id, date, f, first, input } = ed;
    if (input.value.trim() === first) { close(); return true; }
    const e = find(id, date);
    const before = (e && e.shifts[date]) || null;
    const r = e ? nextShift(e, before, f, input.value) : { error: "근무자를 찾을 수 없어요" };
    if (!r.error && !same(before, r.shift)) {
      try { write(id, date, r.shift); } catch (err) { r.error = err.message; }
    }
    if (r.error) {
      toast(r.error);
      if (stay) { input.classList.add("bad"); input.select(); } else close();
      return false;
    }
    close();
    if (!same(before, r.shift)) {
      undoStack.push({ id, date, before, after: r.shift });
      showUndo();
      const why = r.shift && P.blockedBy(e, date, r.shift);
      if (why) toast(`${e.name} ${md(date)} — ${why}인데 저장했어요`);
      View.refresh();
    }
    return true;
  }

  /* 저장한 뒤 다른 칸으로 */
  async function moveTo(k) {
    if (!commit(true)) return;
    await View.refresh();
    open(k);
  }
  /* 지금 칸에서 옆(dx)·아래(dy)로 떨어진 칸. 줄 끝에서 옆으로 가면 다음 줄로 */
  function neighbor(dx, dy) {
    const rows = [...box.querySelectorAll("tr[data-id]")];
    const at = tr => [...tr.querySelectorAll("td.in, td.out")];          // 고칠 수 없는 칸도 자리는 센다
    const width = at(ed.td.parentNode).length;
    let r = rows.indexOf(ed.td.parentNode), c = at(ed.td.parentNode).indexOf(ed.td);
    for (;;) {
      r += dy;
      c += dx;
      if (c < 0) { r--; c = width - 1; }
      if (c >= width) { r++; c = 0; }
      if (!rows[r]) return null;
      if (at(rows[r])[c].dataset.f) return keyOf(at(rows[r])[c]);
    }
  }

  // click 이 아니라 mousedown: 앞 칸을 저장하며 표를 다시 그려도 누른 칸을 놓치지 않게
  box.addEventListener("mousedown", ev => {
    if (ev.button !== 0 || ev.target.matches(".xl-in")) return;
    const td = ev.target.closest("td[data-f]");
    if (!td) return;
    ev.preventDefault();
    moveTo(keyOf(td));
  });
  box.addEventListener("focusout", ev => {
    if (!ed || ev.target !== ed.input) return;
    if (!document.hasFocus()) return;      // 다른 창으로 잠깐 간 것 — 입력하던 칸은 그대로 둔다
    commit(false);
  });
  box.addEventListener("input", () => ed && ed.input.classList.remove("bad"));
  box.addEventListener("keydown", ev => {
    if (!ed) {
      const td = ev.target.closest("td[data-f]");
      if (td && (ev.key === "Enter" || ev.key === "F2")) { ev.preventDefault(); open(keyOf(td)); }
      return;
    }
    if (ev.isComposing) return;
    const i = ed.input, all = i.selectionStart === 0 && i.selectionEnd === i.value.length;
    let to;
    if (ev.key === "Escape") { ev.preventDefault(); close(); return; }
    else if (ev.key === "Enter") to = neighbor(0, ev.shiftKey ? -1 : 1);
    else if (ev.key === "Tab") to = neighbor(ev.shiftKey ? -1 : 1, 0);
    else if (ev.key === "ArrowDown") to = neighbor(0, 1);
    else if (ev.key === "ArrowUp") to = neighbor(0, -1);
    else if (ev.key === "ArrowRight" && all) to = neighbor(1, 0);
    else if (ev.key === "ArrowLeft" && all) to = neighbor(-1, 0);
    else return;
    ev.preventDefault();
    moveTo(to);
  });

  document.addEventListener("keydown", ev => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.key.toLowerCase() !== "z") return;
    if (!document.body.classList.contains("view-excel") || document.querySelector("dialog[open]")) return;
    if (ed && ed.input.value !== ed.first) return;   // 글자를 치는 중이면 글자 되돌리기
    ev.preventDefault();
    close();
    undo();
  });
  window.addEventListener("pagehide", () => commit(false));
  // 다른 창에서 고치면 다시 그린다 (칸을 고치는 중이면 저장할 때 다시 그려진다)
  window.addEventListener("storage", () => { if (!ed) View.refresh(); });

  let toastTimer = 0;
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
  }
  showUndo();
})();
