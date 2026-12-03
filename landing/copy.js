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

/* The secret values in the run snippets start as placeholders. "generate" replaces them with
   random strings made here in the page: nothing is sent or stored. Every block gets the same
   values, so `docker run` and `.env` agree. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

// unbiased: a byte past the last whole multiple of the alphabet's length is dropped, not wrapped
const randomChars = (n) => {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      if (out.length < n && b < limit) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
};

document.querySelectorAll("[data-generate]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const made = { admin: randomChars(20), session: randomChars(40), readonly: randomChars(24) };
    for (const el of document.querySelectorAll("[data-secret]")) el.textContent = made[el.dataset.secret];

    const label = btn.textContent;
    btn.textContent = "new values";
    btn.classList.add("done");
    setTimeout(() => {
      btn.textContent = label;
      btn.classList.remove("done");
    }, 1200);
  });
});
