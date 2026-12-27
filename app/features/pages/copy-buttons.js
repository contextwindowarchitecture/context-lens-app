// The one script of the static pages: it makes their copy buttons work. Each button is rendered
// hidden, so a page without JavaScript shows no control that does nothing. Served as a file from
// this origin; the pages' Content-Security-Policy allows no inline script.

/** The feedback time from the stylesheet's token, in milliseconds. */
function feedbackMs() {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--cl-motion-copied-feedback")
    .trim();
  const number = Number.parseFloat(value);
  if (Number.isNaN(number)) return 2000;
  return value.endsWith("ms") ? number : number * 1000;
}

for (const button of document.querySelectorAll("button[data-copy]")) {
  const status = button.nextElementSibling;
  const label = button.dataset.copyLabel ?? "Copy";
  const named = button.hasAttribute("aria-label");
  let timer;

  button.hidden = false;
  button.addEventListener("click", async () => {
    const text = "copyPage" in button.dataset ? location.href : (button.dataset.copy ?? "");
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = false;
    }
    button.toggleAttribute("data-copied", copied);
    if (named) button.setAttribute("aria-label", copied ? "Copied" : label);
    if (status) status.textContent = copied ? "Copied" : "Copy failed";

    clearTimeout(timer);
    timer = setTimeout(() => {
      button.removeAttribute("data-copied");
      if (named) button.setAttribute("aria-label", label);
      if (status) status.textContent = "";
    }, feedbackMs());
  });
}
