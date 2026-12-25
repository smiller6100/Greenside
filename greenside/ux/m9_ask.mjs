// MODAL9 test helper: the league reason / confirm prompts moved from window.prompt()/confirm() to the in-app
// askText()/askConfirm() dialog (src/components/ui/ask9.tsx). Tests that used to auto-accept the native box with
// `page.on("dialog")` call this instead: it answers each in-app ask with `text` and presses its confirm button,
// exactly as a commissioner would. Records every ask it answered in window.__m9asked (title + message) so a
// test can assert which question was shown.
export async function autoAnswerAsk(page, text) {
  const fn = (t) => {
    if (window.__m9auto) { window.__m9auto.text = t; return; }
    const st = (window.__m9auto = { text: t }); window.__m9asked = [];
    const fire = () => {
      const d = document.querySelector("[data-m9-ask] [role=alertdialog]");
      if (!d || d.__m9done) return; d.__m9done = true;
      window.__m9asked.push(((d.querySelector("h3")?.textContent || "") + " | " + (d.querySelector(".m9-msg")?.textContent || "")).trim());
      setTimeout(() => {
        const ta = d.querySelector("textarea");
        if (ta) { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, st.text); ta.dispatchEvent(new Event("input", { bubbles: true })); }
        setTimeout(() => { d.querySelector("button[type=submit], .m9-body > button.primary, .m9-body > button.dangerbtn")?.click(); }, 60);
      }, 30);
    };
    new MutationObserver(fire).observe(document, { childList: true, subtree: true });
  };
  await page.addInitScript(fn, text);
  await page.evaluate(fn, text).catch(() => {});
}
