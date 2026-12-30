/* NijoMart customer app - small helpers. No framework needed. */
(function () {
  "use strict";
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /* Countdown: data-countdown-seconds="600" or data-countdown-until="ISO time". Disables buttons at 0. */
  document.querySelectorAll("[data-countdown-seconds],[data-countdown-until]").forEach(function (el) {
    var end = el.dataset.countdownUntil ? Date.parse(el.dataset.countdownUntil)
      : Date.now() + parseInt(el.dataset.countdownSeconds, 10) * 1000;
    (function tick() {
      var left = Math.max(0, Math.round((end - Date.now()) / 1000));
      el.textContent = pad(Math.floor(left / 60)) + ":" + pad(left % 60);
      if (left <= 0) {
        el.textContent = "expired"; el.classList.add("expired");
        if (el.dataset.expireDisable) document.querySelectorAll(el.dataset.expireDisable).forEach(function (b) { b.disabled = true; });
        var note = document.createElement("p");
        note.className = "field-error"; note.textContent = "This price/payment window has expired. Please refresh the page.";
        el.closest("aside, section, div").appendChild(note);
        return;
      }
      setTimeout(tick, 1000);
    })();
  });

  /* Quantity stepper on the product page. */
  document.querySelectorAll("[data-stepper]").forEach(function (box) {
    var input = box.querySelector("input");
    box.querySelectorAll("button[data-step]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var v = (parseInt(input.value, 10) || 1) + parseInt(btn.dataset.step, 10);
        input.value = Math.min(parseInt(input.max, 10) || 99, Math.max(parseInt(input.min, 10) || 1, v));
      });
    });
  });

  /* OTP resend waits a few seconds (the server enforces it too). */
  document.querySelectorAll("button[data-cooldown]").forEach(function (btn) {
    var left = parseInt(btn.dataset.cooldown, 10) || 0, label = btn.textContent;
    (function tick() {
      if (left <= 0) { btn.disabled = false; btn.textContent = label; return; }
      btn.disabled = true; btn.textContent = label + " in " + left + "s"; left -= 1; setTimeout(tick, 1000);
    })();
  });

  /* Stop double submits on order/payment forms. */
  document.querySelectorAll("form[data-once]").forEach(function (form) {
    form.addEventListener("submit", function (e) {
      if (form.dataset.sending === "1") { e.preventDefault(); return; }
      form.dataset.sending = "1"; form.classList.add("is-sending");
    });
  });
  window.addEventListener("pageshow", function () {
    document.querySelectorAll("form[data-once]").forEach(function (f) { f.dataset.sending = ""; f.classList.remove("is-sending"); });
  });

  document.querySelectorAll("form[data-confirm]").forEach(function (form) {
    form.addEventListener("submit", function (e) { if (!window.confirm(form.dataset.confirm)) e.preventDefault(); });
  });
  document.querySelectorAll(".flash-success").forEach(function (el) { setTimeout(function () { el.classList.add("fade-out"); }, 5000); });
})();
