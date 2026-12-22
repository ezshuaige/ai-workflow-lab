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

  // 4. Scalable Archive (/articles/): Search + Category Tabs + Progressive Load More
  const archiveList = document.getElementById("archiveList");
  if (archiveList) {
    const PAGE_SIZE = 10;
    const rows = Array.from(archiveList.querySelectorAll("[data-category]"));
    const filterButtons = Array.from(document.querySelectorAll("[data-filter]"));
    const searchInput = document.getElementById("archiveSearch");
    const statusEl = document.getElementById("archiveStatus");
    const emptyEl = document.getElementById("archiveEmpty");
    const loadMoreBtn = document.getElementById("archiveLoadMore");

    let activeCategory = "all";
    let searchQuery = "";
    let visibleLimit = PAGE_SIZE;

    function renderArchive() {
      const q = searchQuery.trim().toLowerCase();
      const matched = rows.filter((row) => {
        const catOk =
          activeCategory === "all" ||
          row.getAttribute("data-category") === activeCategory;
        if (!catOk) return false;
        if (!q) return true;
        const hay = (row.getAttribute("data-search") || "").toLowerCase();
        return hay.includes(q);
      });

      const matchedSet = new Set(matched.slice(0, visibleLimit));
      rows.forEach((row) => {
        row.hidden = !matchedSet.has(row);
      });

      if (emptyEl) {
        emptyEl.hidden = matched.length > 0;
      }
      if (statusEl) {
        const shown = Math.min(matched.length, visibleLimit);
        statusEl.textContent =
          matched.length === rows.length && !q && activeCategory === "all"
            ? `Showing ${shown} of ${rows.length} field notes`
            : `${matched.length} matching ${matched.length === 1 ? "note" : "notes"}`;
      }
      if (loadMoreBtn) {
        const remaining = matched.length - visibleLimit;
        loadMoreBtn.hidden = remaining <= 0;
        if (remaining > 0) {
          loadMoreBtn.textContent = `Show ${Math.min(PAGE_SIZE, remaining)} more notes`;
        }
      }
    }

    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.getAttribute("data-filter") || "all";
        visibleLimit = PAGE_SIZE;
        filterButtons.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", active ? "true" : "false");
        });
        renderArchive();
      });
    });

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        searchQuery = searchInput.value;
        visibleLimit = PAGE_SIZE;
        renderArchive();
      });
    }

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener("click", () => {
        visibleLimit += PAGE_SIZE;
        renderArchive();
      });
    }

    renderArchive();
  }

  // 5. Living Hero HD Crystal Glass Refraction Shader (samples crisp hero-glass.webp)
  const heroStage = document.getElementById("heroStage");
  const heroImg = document.getElementById("heroArtImg");
  const heroCanvas = document.getElementById("heroArtCanvas");
  if (!prefersReduced && heroStage && heroImg && heroCanvas) {
    const bootHeroGl = () => {
      if (heroImg.naturalWidth > 0) {
        initHeroGlassMotion(heroStage, heroCanvas, heroImg);
      }
    };
    if (heroImg.complete && heroImg.naturalWidth > 0) {
      bootHeroGl();
    } else {
      heroImg.addEventListener("load", bootHeroGl, { once: true });
    }
  }

  function initHeroGlassMotion(stage, canvas, img) {
    let gl = null;
    try {
      gl = canvas.getContext("webgl", {
        antialias: true,
        alpha: false,
        powerPreference: "low-power",
      });
    } catch {
      gl = null;
    }
    if (!gl) return;

    const vertSrc =
      "attribute vec2 a_pos; void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }";
    const fragSrc = [
      "precision highp float;",
      "uniform sampler2D u_tex;",
      "uniform vec2 u_res;",
      "uniform vec2 u_texSize;",
      "uniform float u_time;",
      "uniform vec2 u_mouse;",
      "uniform float u_mouseActive;",
      "void main() {",
      "  vec2 uv = gl_FragCoord.xy / u_res;",
      "  float viewAspect = u_res.x / max(1.0, u_res.y);",
      "  float texAspect = u_texSize.x / max(1.0, u_texSize.y);",
      "  float imgV = 1.0 - uv.y;",
      "  /* Exact object-fit: cover + object-position: right center mapping */",
      "  vec2 tUv;",
      "  if (viewAspect > texAspect) {",
      "    tUv.x = uv.x;",
      "    tUv.y = (imgV - 0.5) * (texAspect / viewAspect) + 0.5;",
      "  } else {",
      "    tUv.x = 1.0 - (1.0 - uv.x) * (viewAspect / texAspect);",
      "    tUv.y = imgV;",
      "  }",
      "  /* Animate crystal sculpture on the right while keeping left porcelain rock-steady */",
      "  float edgeSafe = smoothstep(0.0, 0.05, 1.0 - tUv.x) * smoothstep(0.0, 0.05, tUv.y) * smoothstep(0.0, 0.05, 1.0 - tUv.y);",
      "  float artMask = smoothstep(0.42, 0.66, tUv.x) * edgeSafe;",
      "  float t = u_time;",
      "  /* Smooth silk-ripple & crystal petal breathing waves */",
      "  float w1 = sin(tUv.y * 5.2 - t * 0.92 + tUv.x * 2.5);",
      "  float w2 = cos(tUv.x * 6.8 + t * 0.72 - tUv.y * 3.2);",
      "  float w3 = sin((tUv.x - tUv.y) * 9.5 + t * 1.18);",
      "  vec2 silkFlow = vec2(w1 * 0.0058 + w3 * 0.0022, w2 * 0.0072 - w3 * 0.0020) * artMask;",
      "  /* Interactive liquid-glass cursor refraction & gentle parallax */",
      "  vec2 diff = uv - u_mouse;",
      "  diff.x *= viewAspect;",
      "  float dist = length(diff);",
      "  float ptrFalloff = exp(-dist * dist * 6.0) * u_mouseActive * artMask;",
      "  vec2 ptrWarp = normalize(diff + vec2(0.0001)) * vec2(1.0 / viewAspect, -1.0) * ptrFalloff * 0.011;",
      "  vec2 parallax = (u_mouse - 0.5) * vec2(-0.011, 0.009) * artMask;",
      "  vec2 sUv = clamp(tUv + silkFlow + ptrWarp + parallax, 0.001, 0.999);",
      "  /* Subtle prismatic chromatic dispersion along swaying glass edges */",
      "  vec2 disp = (silkFlow * 0.30 + ptrWarp * 0.38);",
      "  float cr = texture2D(u_tex, clamp(sUv + disp, 0.001, 0.999)).r;",
      "  float cg = texture2D(u_tex, sUv).g;",
      "  float cb = texture2D(u_tex, clamp(sUv - disp, 0.001, 0.999)).b;",
      "  vec3 col = vec3(cr, cg, cb);",
      "  /* Travelling studio light caustic glint restricted strictly to petals & silk */",
      "  float petalMask = clamp((1.0 - min(col.r, min(col.g, col.b))) * 2.4, 0.0, 1.0) * artMask;",
      "  float sweep = fract(t * 0.095) * 2.2 - 0.6;",
      "  float dLine = (tUv.x * 0.82 + tUv.y * 0.52) - sweep;",
      "  float sheen = exp(-dLine * dLine * 28.0) * 0.18 * petalMask;",
      "  float ptrGlow = ptrFalloff * 0.16 * petalMask;",
      "  vec3 glint = mix(vec3(0.75, 0.92, 1.0), vec3(0.92, 0.80, 1.0), 0.5 + 0.5 * w1);",
      "  col += glint * (sheen + ptrGlow);",
      "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
      "}",
    ].join("\n");

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    const vs = compile(gl.VERTEX_SHADER, vertSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const locPos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    } catch {
      return;
    }

    const uTex = gl.getUniformLocation(prog, "u_tex");
    const uRes = gl.getUniformLocation(prog, "u_res");
    const uTexSize = gl.getUniformLocation(prog, "u_texSize");
    const uTime = gl.getUniformLocation(prog, "u_time");
    const uMouse = gl.getUniformLocation(prog, "u_mouse");
    const uMouseActive = gl.getUniformLocation(prog, "u_mouseActive");
    gl.uniform1i(uTex, 0);
    gl.uniform2f(uTexSize, img.naturalWidth, img.naturalHeight);

    let mouseX = 0.72;
    let mouseY = 0.5;
    let targetX = 0.72;
    let targetY = 0.5;
    let active = 0;
    let targetActive = 0;

    stage.addEventListener(
      "pointermove",
      (e) => {
        const r = canvas.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        targetX = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        targetY = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        targetActive = 1;
      },
      { passive: true }
    );
    stage.addEventListener(
      "pointerleave",
      () => {
        targetActive = 0;
        targetX = 0.72;
        targetY = 0.5;
      },
      { passive: true }
    );

    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(2, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(2, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    }
    resize();
    if ("ResizeObserver" in window) {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener("resize", resize, { passive: true });
    }

    let visible = true;
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((entries) => {
        visible = entries[0]?.isIntersecting !== false;
      }).observe(canvas);
    }

    const t0 = performance.now();
    let markedReady = false;
    function frame(now) {
      if (visible && !document.hidden) {
        mouseX += (targetX - mouseX) * 0.06;
        mouseY += (targetY - mouseY) * 0.06;
        active += (targetActive - active) * 0.06;
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.uniform1f(uTime, (now - t0) * 0.001);
        gl.uniform2f(uMouse, mouseX, mouseY);
        gl.uniform1f(uMouseActive, active);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (!markedReady) {
          markedReady = true;
          canvas.classList.add("is-ready");
          stage.classList.add("has-gl");
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // 6. Gentle pointer parallax on secondary HD glass surfaces (Lead Card & Utility Banner)
  const finePointer =
    window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  if (finePointer && !prefersReduced) {
    const parallaxTargets = Array.from(
      document.querySelectorAll(".lead-story, .utility-spotlight")
    );
    parallaxTargets.forEach((host) => {
      const surface = host.classList.contains("lead-story")
        ? host.querySelector(".lead-visual")
        : host;
      if (!surface) return;
      host.addEventListener(
        "pointermove",
        (e) => {
          const r = host.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return;
          const nx = (e.clientX - r.left) / r.width - 0.5;
          const ny = (e.clientY - r.top) / r.height - 0.5;
          surface.style.setProperty("--px", `${(-nx * 14).toFixed(1)}px`);
          surface.style.setProperty("--py", `${(-ny * 10).toFixed(1)}px`);
        },
        { passive: true }
      );
      host.addEventListener(
        "pointerleave",
        () => {
          surface.style.setProperty("--px", "0px");
          surface.style.setProperty("--py", "0px");
        },
        { passive: true }
      );
    });
  }

  // 7. Code block Copy buttons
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

  // 8. Heading anchor copy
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
