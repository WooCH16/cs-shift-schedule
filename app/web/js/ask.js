/* 페이지 안에 그리는 확인 창 — 브라우저 confirm()/alert() 대신 쓴다.
   (앱 안 브라우저 등 일부 환경은 confirm 창을 띄우지 않고 바로 '취소'로 답해 버린다)
   사용: if (!(await ask("바꿀까요?", { ok: "적용" }))) return;
         await ask("알림 내용", { cancel: null });   // 확인 버튼만 */
window.ask = (function () {
  let dlg = null;

  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "ask-dlg";
    dlg.innerHTML = `
      <form method="dialog" class="ask-form">
        <p class="ask-msg"></p>
        <div class="ask-foot">
          <button type="submit" value="no" class="tool-btn ask-no">취소</button>
          <button type="submit" value="yes" class="primary-btn ask-yes">확인</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);
  }

  return function ask(message, { ok = "확인", cancel = "취소", danger = false } = {}) {
    if (!dlg) build();
    dlg.querySelector(".ask-msg").textContent = message;
    const yes = dlg.querySelector(".ask-yes"), no = dlg.querySelector(".ask-no");
    yes.textContent = ok;
    yes.classList.toggle("danger", danger);
    no.hidden = cancel === null;
    if (cancel !== null) no.textContent = cancel;
    dlg.returnValue = "";
    dlg.showModal();
    yes.focus();
    return new Promise(resolve => {
      dlg.addEventListener("close", () => resolve(dlg.returnValue === "yes"), { once: true });   // Esc = 취소
    });
  };
})();
