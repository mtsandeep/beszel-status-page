/* Copy buttons for the code blocks. Falls back to execCommand where the
   async clipboard is unavailable (file://, plain http on a LAN hostname). */
document.querySelectorAll("[data-copy]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const pre = btn.closest(".codeblock")?.querySelector("pre");
    if (!pre) return;
    const text = pre.innerText.trim();

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }

    btn.textContent = "copied";
    btn.classList.add("done");
    setTimeout(() => {
      btn.textContent = "copy";
      btn.classList.remove("done");
    }, 1200);
  });
});
