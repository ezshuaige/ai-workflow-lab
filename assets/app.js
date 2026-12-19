(() => {
  const root = document.documentElement;
  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 1. Theme toggle
  const themeBtn = document.getElementById("themeToggle");
  function getTheme() {
    return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }
  function setTheme(theme) {
    root.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("theme", theme);
    } catch {}
    if (themeBtn) {
      themeBtn.setAttribute(
        "aria-label",
        theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
      );
      themeBtn.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
    }
  }
  if (themeBtn) {
    setTheme(getTheme());
    themeBtn.addEventListener("click", () => {
      setTheme(getTheme() === "dark" ? "light" : "dark");
    });
  }

  // 2. Reading progress bar & Back-to-top button
  const progressBar = document.getElementById("readingProgress");
  const backToTop = document.getElementById("backToTop");
  let ticking = false;

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      if (progressBar && docHeight > 0) {
        const pct = Math.min(100, Math.max(0, (scrollTop / docHeight) * 100));
        progressBar.style.transform = `scaleX(${pct / 100})`;
      }
      if (backToTop) {
        backToTop.classList.toggle("is-visible", scrollTop > 420);
      }
      ticking = false;
    });
  }
  if (progressBar || backToTop) {
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  if (backToTop) {
    backToTop.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // 3. Scroll-spy for Table of Contents
  const tocLinks = Array.from(document.querySelectorAll(".toc a[href^='#']"));
  if (tocLinks.length > 0) {
    const headings = tocLinks
      .map((a) => document.getElementById(a.getAttribute("href").slice(1)))
      .filter(Boolean);

    function setActiveToc(id) {
      tocLinks.forEach((link) => {
        const isActive = link.getAttribute("href") === `#${id}`;
        link.classList.toggle("is-active", isActive);
      });
    }

    if ("IntersectionObserver" in window && headings.length > 0) {
      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((e) => e.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          if (visible.length > 0) {
            setActiveToc(visible[0].target.id);
          }
        },
        { rootMargin: "-76px 0px -65% 0px", threshold: 0 }
      );
      headings.forEach((h) => observer.observe(h));
      setActiveToc(headings[0].id);
    }
  }

  // 4. Homepage category filter pills
  const filterButtons = Array.from(document.querySelectorAll("[data-filter]"));
  const filterCards = Array.from(document.querySelectorAll("[data-category]"));
  if (filterButtons.length > 0 && filterCards.length > 0) {
    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-filter");
        filterButtons.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", active ? "true" : "false");
        });
        filterCards.forEach((card) => {
          const match =
            target === "all" || card.getAttribute("data-category") === target;
          card.hidden = !match;
        });
      });
    });
  }

  // 5. Subtle 3D interactive tilt (desktop fine pointer only)
  const finePointer =
    window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  if (finePointer && !prefersReduced) {
    const stage = document.getElementById("heroStage");
    const stack = document.getElementById("notebook3d");
    if (stage && stack) {
      stage.addEventListener("pointermove", (e) => {
        const rect = stage.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        const rotY = -18 + x * 18;
        const rotX = 14 - y * 14;
        stack.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) rotateZ(2deg)`;
      });
      stage.addEventListener("pointerleave", () => {
        stack.style.transform = "rotateX(14deg) rotateY(-18deg) rotateZ(2deg)";
      });
    }

    // Very subtle 3D micro-tilt on featured card
    document.querySelectorAll(".card--featured").forEach((card) => {
      card.addEventListener("pointermove", (e) => {
        const rect = card.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        card.style.transform = `translateY(-2px) rotateX(${(-y * 2.4).toFixed(2)}deg) rotateY(${(x * 2.8).toFixed(2)}deg)`;
      });
      card.addEventListener("pointerleave", () => {
        card.style.transform = "";
      });
    });
  }

  // 6. Code block Copy buttons
  const copyIcon =
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const checkIcon =
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

  document.querySelectorAll(".prose pre").forEach((pre) => {
    const code = pre.querySelector("code");
    if (!code) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-code-btn";
    btn.innerHTML = `${copyIcon}<span>Copy</span>`;
    btn.setAttribute("aria-label", "Copy code to clipboard");
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(code.textContent || "");
        btn.innerHTML = `${checkIcon}<span>Copied</span>`;
        btn.classList.add("is-copied");
        setTimeout(() => {
          btn.innerHTML = `${copyIcon}<span>Copy</span>`;
          btn.classList.remove("is-copied");
        }, 1800);
      } catch {
        btn.textContent = "Failed";
        setTimeout(() => {
          btn.innerHTML = `${copyIcon}<span>Copy</span>`;
        }, 1400);
      }
    });
    pre.appendChild(btn);
  });

  // 7. Heading anchor copy
  document.querySelectorAll(".prose h2[id], .prose h3[id]").forEach((h) => {
    const anchor = document.createElement("a");
    anchor.className = "heading-anchor";
    anchor.href = `#${h.id}`;
    anchor.textContent = "#";
    anchor.setAttribute("aria-label", `Link to ${h.textContent}`);
    anchor.addEventListener("click", async (e) => {
      e.preventDefault();
      const url = `${window.location.origin}${window.location.pathname}#${h.id}`;
      history.replaceState(null, "", `#${h.id}`);
      try {
        await navigator.clipboard.writeText(url);
        anchor.textContent = "✓";
        setTimeout(() => (anchor.textContent = "#"), 1200);
      } catch {}
    });
    h.appendChild(anchor);
  });
})();
