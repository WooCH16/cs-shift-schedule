/* 처음 상태 — 근무자도 근무도 없는 이번 주.
   실제 이름과 근무는 코드에 두지 않는다. 저장소(DB)에만 있다 (store.js). */
window.SCHEDULE_DATA = (function () {
  const now = new Date(), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const start = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  return { weekLabel: "", week: { start }, employees: [] };
})();
