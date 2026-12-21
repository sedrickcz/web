/* ==========================================================================
   sedrick.cz — Subtle Circuit Canvas, Article Reader & Interactions
   ========================================================================== */

(() => {
  "use strict";

  const ARTICLES = Array.isArray(window.ARTICLES) ? window.ARTICLES : [];

  /* ------------------------------------------------------------------------
     1. Visible Procedural PCB Circuitboard & Lighting-Up Traces Canvas
     ------------------------------------------------------------------------ */
  const canvas = document.getElementById("circuit-canvas");
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (canvas && canvas.getContext) {
    const ctx = canvas.getContext("2d");
    const boardCanvas = document.createElement("canvas");
    const boardCtx = boardCanvas.getContext("2d");

    const STEP = 32;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = null;

    let traces = [];
    let chips = [];
    let vias = [];
    let signals = [];
    let pointer = { x: -9999, y: -9999, active: false };

    // Deterministic-feel seeded PRNG so resizing keeps a cohesive balanced board
    function mulberry32(seed) {
      let a = seed >>> 0;
      return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function snap(val) {
      return Math.round(val / STEP) * STEP;
    }

    function computeTraceLengths(pts) {
      const cum = [0];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        cum.push(total);
      }
      return { cum, total };
    }

    function sampleTrace(trace, dist) {
      const { points, cum, total } = trace;
      const d = Math.max(0, Math.min(total, dist));
      for (let i = 1; i < cum.length; i++) {
        if (d <= cum[i]) {
          const segLen = cum[i] - cum[i - 1] || 1;
          const t = (d - cum[i - 1]) / segLen;
          return {
            x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
            y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
          };
        }
      }
      return points[points.length - 1];
    }

    // Build a realistic PCB trace using orthogonal segments + 45-degree chamfered bends
    function buildChamferedTrace(startX, startY, dirX, dirY, rng, segments = 4) {
      const pts = [{ x: startX, y: startY }];
      let x = startX;
      let y = startY;
      let dx = dirX;
      let dy = dirY;

      for (let s = 0; s < segments; s++) {
        const len = STEP * (2 + Math.floor(rng() * 5));
        x += dx * len;
        y += dy * len;
        pts.push({ x, y });

        // 45-degree diagonal bend into a parallel or perpendicular run
        if (s < segments - 1) {
          const diag = STEP * (1 + Math.floor(rng() * 2));
          const turnSign = rng() > 0.5 ? 1 : -1;
          if (dx !== 0) {
            x += dx * diag;
            y += turnSign * diag;
            pts.push({ x, y });
            // 50% keep parallel bus direction, 50% pivot perpendicular
            if (rng() > 0.52) {
              dx = 0;
              dy = turnSign;
            }
          } else {
            y += dy * diag;
            x += turnSign * diag;
            pts.push({ x, y });
            if (rng() > 0.52) {
              dy = 0;
              dx = turnSign;
            }
          }
        }
      }

      const { cum, total } = computeTraceLengths(pts);
      return {
        points: pts,
        cum,
        total,
        glow: 0,
        color: rng() > 0.72 ? "52, 211, 153" : "88, 184, 232",
      };
    }

    function generateBoard() {
      const rng = mulberry32(42071);
      traces = [];
      chips = [];
      vias = [];
      signals = [];

      // Place IC chip footprints mostly in left/right flanks & corners so they frame content
      const marginX = Math.max(STEP * 2, snap(width * 0.11));
      const rightX = Math.min(width - STEP * 4, snap(width * 0.87));
      const candidateChips = [
        { x: marginX, y: snap(height * 0.18), w: STEP * 2, h: STEP * 2 },
        { x: rightX, y: snap(height * 0.22), w: STEP * 2.5, h: STEP * 2 },
        { x: marginX + STEP, y: snap(height * 0.68), w: STEP * 2.5, h: STEP * 2 },
        { x: rightX - STEP, y: snap(height * 0.72), w: STEP * 2, h: STEP * 2.5 },
      ];

      if (width > 1100) {
        candidateChips.push(
          { x: snap(width * 0.22), y: snap(height * 0.44), w: STEP * 2, h: STEP * 1.5 },
          { x: snap(width * 0.78), y: snap(height * 0.48), w: STEP * 2, h: STEP * 1.5 }
        );
      }

      for (const c of candidateChips) {
        if (c.x > STEP && c.x + c.w < width - STEP && c.y > STEP && c.y + c.h < height - STEP) {
          chips.push(c);
          // Emit 3-4 parallel bus traces from chip sides
          const sides = [
            { sx: c.x + c.w, sy: c.y + STEP * 0.5, dx: 1, dy: 0 },
            { sx: c.x + c.w, sy: c.y + STEP * 1.1, dx: 1, dy: 0 },
            { sx: c.x, sy: c.y + STEP * 0.6, dx: -1, dy: 0 },
            { sx: c.x + STEP * 0.6, sy: c.y + c.h, dx: 0, dy: 1 },
            { sx: c.x + STEP * 1.2, sy: c.y, dx: 0, dy: -1 },
          ];
          for (const side of sides) {
            if (rng() > 0.22) {
              const t = buildChamferedTrace(side.sx, side.sy, side.dx, side.dy, rng, 3 + Math.floor(rng() * 3));
              traces.push(t);
              vias.push({ x: t.points[t.points.length - 1].x, y: t.points[t.points.length - 1].y, pulse: 0, color: t.color });
            }
          }
        }
      }

      // Add edge-originated bus traces sweeping inward from left, right, top & bottom
      const edgeBusCount = Math.max(16, Math.floor((width + height) / 95));
      for (let i = 0; i < edgeBusCount; i++) {
        const edge = i % 4;
        let sx = 0;
        let sy = 0;
        let dx = 1;
        let dy = 0;

        if (edge === 0) {
          sx = 0;
          sy = snap(rng() * height);
          dx = 1;
          dy = 0;
        } else if (edge === 1) {
          sx = width;
          sy = snap(rng() * height);
          dx = -1;
          dy = 0;
        } else if (edge === 2) {
          sx = snap(rng() * width);
          sy = 0;
          dx = 0;
          dy = 1;
        } else {
          sx = snap(rng() * width);
          sy = height;
          dx = 0;
          dy = -1;
        }

        const t = buildChamferedTrace(sx, sy, dx, dy, rng, 3 + Math.floor(rng() * 3));
        traces.push(t);
        vias.push({ x: t.points[t.points.length - 1].x, y: t.points[t.points.length - 1].y, pulse: 0, color: t.color });
      }

      // Spawn only a few quiet signals so just 2–4 traces glow at once
      const signalCount = 5;
      for (let i = 0; i < signalCount; i++) {
        const sig = createSignal(rng, i < 3);
        if (i >= 3) sig.cooldown = 70 + Math.floor(rng() * 140);
        signals.push(sig);
      }

      renderStaticBoard();
    }

    function createSignal(rng = Math.random, randomStart = false) {
      const busy = new Set(signals.map((s) => s.traceIdx));
      let traceIdx = Math.floor(rng() * traces.length);
      for (let tries = 0; tries < 8 && busy.has(traceIdx); tries++) {
        traceIdx = Math.floor(rng() * traces.length);
      }
      const trace = traces[traceIdx];
      const reverse = rng() > 0.5;
      const startDist = randomStart ? rng() * trace.total : reverse ? trace.total : 0;
      return {
        traceIdx,
        dist: startDist,
        dir: reverse ? -1 : 1,
        speed: 0.24 + rng() * 0.22,
        tailLen: 90 + rng() * 85,
        color: trace.color,
        cooldown: randomStart ? 0 : 90 + Math.floor(rng() * 170),
      };
    }

    function roundedRectPath(context, x, y, w, h, r) {
      context.beginPath();
      context.moveTo(x + r, y);
      context.lineTo(x + w - r, y);
      context.quadraticCurveTo(x + w, y, x + w, y + r);
      context.lineTo(x + w, y + h - r);
      context.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      context.lineTo(x + r, y + h);
      context.quadraticCurveTo(x, y + h, x, y + h - r);
      context.lineTo(x, y + r);
      context.quadraticCurveTo(x, y, x + r, y);
      context.closePath();
    }

    function renderStaticBoard() {
      boardCanvas.width = Math.floor(width * dpr);
      boardCanvas.height = Math.floor(height * dpr);
      boardCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      boardCtx.clearRect(0, 0, width, height);

      // 1. Ultra-subtle dark PCB grid
      boardCtx.strokeStyle = "rgba(74, 120, 166, 0.022)";
      boardCtx.lineWidth = 1;
      boardCtx.beginPath();
      for (let x = 0; x <= width; x += STEP * 2) {
        boardCtx.moveTo(x + 0.5, 0);
        boardCtx.lineTo(x + 0.5, height);
      }
      for (let y = 0; y <= height; y += STEP * 2) {
        boardCtx.moveTo(0, y + 0.5);
        boardCtx.lineTo(width, y + 0.5);
      }
      boardCtx.stroke();

      // 2. Dark matte etched PCB traces (quiet until energized)
      boardCtx.lineCap = "round";
      boardCtx.lineJoin = "round";
      for (const trace of traces) {
        boardCtx.strokeStyle = "rgba(64, 112, 160, 0.095)";
        boardCtx.lineWidth = 1.5;
        boardCtx.beginPath();
        trace.points.forEach((pt, idx) => {
          if (idx === 0) boardCtx.moveTo(pt.x, pt.y);
          else boardCtx.lineTo(pt.x, pt.y);
        });
        boardCtx.stroke();
      }

      // 3. Stealth dark IC chip footprints with pin pads
      for (const c of chips) {
        boardCtx.fillStyle = "rgba(6, 10, 17, 0.92)";
        boardCtx.strokeStyle = "rgba(74, 124, 172, 0.15)";
        boardCtx.lineWidth = 1.3;
        roundedRectPath(boardCtx, c.x, c.y, c.w, c.h, 6);
        boardCtx.fill();
        boardCtx.stroke();

        // Inner die outline
        boardCtx.strokeStyle = "rgba(70, 120, 168, 0.08)";
        boardCtx.lineWidth = 1;
        boardCtx.strokeRect(c.x + 10, c.y + 10, c.w - 20, c.h - 20);

        // Pin 1 marker dot
        boardCtx.fillStyle = "rgba(88, 184, 232, 0.2)";
        boardCtx.beginPath();
        boardCtx.arc(c.x + 15, c.y + 15, 2, 0, Math.PI * 2);
        boardCtx.fill();

        // Tiny IC pins around top/bottom/left/right
        boardCtx.fillStyle = "rgba(78, 128, 176, 0.16)";
        for (let px = c.x + 12; px <= c.x + c.w - 12; px += 12) {
          boardCtx.fillRect(px - 1.5, c.y - 5, 3, 5);
          boardCtx.fillRect(px - 1.5, c.y + c.h, 3, 5);
        }
        for (let py = c.y + 12; py <= c.y + c.h - 12; py += 12) {
          boardCtx.fillRect(c.x - 5, py - 1.5, 5, 3);
          boardCtx.fillRect(c.x + c.w, py - 1.5, 5, 3);
        }
      }

      // 4. Circular solder pads / vias at trace endpoints
      for (const via of vias) {
        boardCtx.fillStyle = "#04070c";
        boardCtx.strokeStyle = "rgba(80, 134, 184, 0.18)";
        boardCtx.lineWidth = 1.4;
        boardCtx.beginPath();
        boardCtx.arc(via.x, via.y, 3.8, 0, Math.PI * 2);
        boardCtx.fill();
        boardCtx.stroke();
      }
    }

    function drawTraceSegment(trace, startD, endD) {
      const a = Math.max(0, Math.min(startD, endD));
      const b = Math.min(trace.total, Math.max(startD, endD));
      if (b - a < 1) return;

      const startPt = sampleTrace(trace, a);
      ctx.beginPath();
      ctx.moveTo(startPt.x, startPt.y);

      for (let i = 1; i < trace.cum.length; i++) {
        const d = trace.cum[i];
        if (d > a && d < b) {
          ctx.lineTo(trace.points[i].x, trace.points[i].y);
        }
      }

      const endPt = sampleTrace(trace, b);
      ctx.lineTo(endPt.x, endPt.y);
      ctx.stroke();
    }

    function drawFrame(animate = true) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(boardCanvas, 0, 0, width, height);

      if (!animate) {
        for (let i = 0; i < vias.length; i += 4) {
          const v = vias[i];
          ctx.fillStyle = `rgba(${v.color}, 0.25)`;
          ctx.beginPath();
          ctx.arc(v.x, v.y, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Update & draw slow, subtle glowing signals lighting up PCB lines
      for (let i = 0; i < signals.length; i++) {
        const sig = signals[i];
        if (sig.cooldown > 0) {
          sig.cooldown -= 1;
          continue;
        }

        const trace = traces[sig.traceIdx];
        if (!trace) continue;

        sig.dist += sig.dir * sig.speed;
        trace.glow = Math.max(trace.glow, 0.16);

        const tailStart = sig.dist - sig.dir * sig.tailLen;
        const head = sampleTrace(trace, sig.dist);
        const midTail = sampleTrace(trace, sig.dist - sig.dir * (sig.tailLen * 0.45));

        ctx.save();
        ctx.globalCompositeOperation = "lighter";

        // 1. Subtle localized ambient light pool around the active trace
        const headLight = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 92);
        headLight.addColorStop(0, `rgba(${sig.color}, 0.075)`);
        headLight.addColorStop(0.48, `rgba(${sig.color}, 0.024)`);
        headLight.addColorStop(1, `rgba(${sig.color}, 0)`);
        ctx.fillStyle = headLight;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 92, 0, Math.PI * 2);
        ctx.fill();

        const tailLight = ctx.createRadialGradient(midTail.x, midTail.y, 0, midTail.x, midTail.y, 68);
        tailLight.addColorStop(0, `rgba(${sig.color}, 0.042)`);
        tailLight.addColorStop(1, `rgba(${sig.color}, 0)`);
        ctx.fillStyle = tailLight;
        ctx.beginPath();
        ctx.arc(midTail.x, midTail.y, 68, 0, Math.PI * 2);
        ctx.fill();

        // 2. Soft light spill hugging the illuminated trace
        ctx.strokeStyle = `rgba(${sig.color}, 0.042)`;
        ctx.lineWidth = 16;
        drawTraceSegment(trace, tailStart, sig.dist);

        // 3. Gentle halo along the trace
        ctx.strokeStyle = `rgba(${sig.color}, 0.13)`;
        ctx.lineWidth = 6;
        drawTraceSegment(trace, tailStart, sig.dist);

        // 4. Crisp understated copper trace core
        ctx.strokeStyle = `rgba(${sig.color}, 0.58)`;
        ctx.lineWidth = 1.75;
        drawTraceSegment(trace, tailStart, sig.dist);

        // 5. Soft leading pulse tip
        ctx.fillStyle = `rgba(${sig.color}, 0.2)`;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 5.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "rgba(210, 240, 255, 0.72)";
        ctx.beginPath();
        ctx.arc(head.x, head.y, 1.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();

        // When signal finishes, gently pulse the endpoint via and wait before respawning
        if ((sig.dir > 0 && sig.dist >= trace.total + sig.tailLen) || (sig.dir < 0 && sig.dist <= -sig.tailLen)) {
          const endPt = sig.dir > 0 ? trace.points[trace.points.length - 1] : trace.points[0];
          for (const via of vias) {
            if (Math.hypot(via.x - endPt.x, via.y - endPt.y) < 6) {
              via.pulse = 0.65;
            }
          }
          signals[i] = createSignal(Math.random, false);
        }
      }

      // Faint residual afterglow on recently energized traces + gentle pointer proximity
      for (const trace of traces) {
        if (pointer.active) {
          const mid = trace.points[Math.floor(trace.points.length / 2)];
          if (Math.hypot(mid.x - pointer.x, mid.y - pointer.y) < 150) {
            trace.glow = Math.max(trace.glow, 0.18);
          }
        }
        if (trace.glow > 0.008) {
          ctx.strokeStyle = `rgba(${trace.color}, ${(trace.glow * 0.26).toFixed(3)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          trace.points.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
          trace.glow *= 0.975;
        }
      }

      // Soft expanding ring on energized solder vias
      for (const via of vias) {
        if (via.pulse > 0.02) {
          const radius = 4 + (1 - via.pulse) * 9;
          ctx.strokeStyle = `rgba(${via.color}, ${(via.pulse * 0.45).toFixed(3)})`;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(via.x, via.y, radius, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = `rgba(${via.color}, ${(via.pulse * 0.5).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(via.x, via.y, 1.8, 0, Math.PI * 2);
          ctx.fill();

          via.pulse *= 0.945;
        }
      }
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      generateBoard();
      drawFrame(false);
    }

    function tick() {
      if (!document.hidden) {
        drawFrame(true);
      }
      rafId = window.requestAnimationFrame(tick);
    }

    resize();
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener(
      "pointermove",
      (e) => {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
      },
      { passive: true }
    );

    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }
    window.addEventListener("beforeunload", () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    });
  }

  /* ------------------------------------------------------------------------
     2. Subtle Cursor Ambient Glow
     ------------------------------------------------------------------------ */
  const glowEl = document.getElementById("cursor-glow");
  if (glowEl && !prefersReducedMotion && window.matchMedia("(pointer: fine)").matches) {
    window.addEventListener(
      "pointermove",
      (e) => {
        glowEl.style.left = `${e.clientX}px`;
        glowEl.style.top = `${e.clientY}px`;
        glowEl.classList.add("is-active");
      },
      { passive: true }
    );
  }

  /* ------------------------------------------------------------------------
     3. Articles List (5 at a time + Show more) & Full Article Reader Modal
     ------------------------------------------------------------------------ */
  const PAGE_SIZE = 5;
  let renderedCount = 0;

  const articleListEl = document.getElementById("article-list");
  const articleCountEl = document.getElementById("article-count");
  const articlesMoreEl = document.getElementById("articles-more");
  const showMoreBtn = document.getElementById("show-more-btn");
  const showMoreMeta = document.getElementById("show-more-meta");
  const backdrop = document.getElementById("reader-backdrop");
  const readerDialog = document.getElementById("reader-dialog");
  const closeBtn = document.getElementById("reader-close");
  const readerDate = document.getElementById("reader-date");
  const readerXLink = document.getElementById("reader-x-link");
  const readerImage = document.getElementById("reader-image");
  const readerTitle = document.getElementById("reader-title");
  const readerContent = document.getElementById("reader-content");
  const prevBtn = document.getElementById("reader-prev");
  const prevTitle = document.getElementById("reader-prev-title");
  const nextBtn = document.getElementById("reader-next");
  const nextTitle = document.getElementById("reader-next-title");

  let activeArticleIdx = -1;
  let lastFocused = null;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function createArticleCardEl(post, index, animateIn) {
    const btn = document.createElement("button");
    btn.className = animateIn ? "card article-card article-card--enter" : "card article-card";
    btn.type = "button";
    btn.setAttribute("data-article-index", String(index));
    btn.innerHTML = `
      <span class="article-card__thumb">
        <img
          src="${escapeHtml(post.image)}"
          alt="${escapeHtml(post.title)}"
          width="1200"
          height="675"
          loading="lazy"
        />
      </span>
      <span class="article-card__body">
        <time class="article-card__date" datetime="${escapeHtml(post.isoDate)}">${escapeHtml(post.date)}</time>
        <strong class="article-card__title">${escapeHtml(post.title)}</strong>
        <span class="article-card__excerpt">${escapeHtml(post.preview)}</span>
      </span>
    `;
    btn.addEventListener("click", () => openArticle(index));
    return btn;
  }

  function updateShowMoreUI() {
    const remaining = ARTICLES.length - renderedCount;
    if (articleCountEl) {
      articleCountEl.textContent =
        remaining > 0 ? `Showing ${renderedCount} of ${ARTICLES.length}` : `${ARTICLES.length} articles`;
    }
    if (articlesMoreEl) {
      articlesMoreEl.hidden = remaining <= 0;
    }
    if (showMoreMeta && remaining > 0) {
      const nextBatch = Math.min(PAGE_SIZE, remaining);
      showMoreMeta.textContent = `next ${nextBatch} · ${remaining} left`;
    }
  }

  function renderNextArticles(animateIn = false) {
    if (!articleListEl) return;
    const end = Math.min(ARTICLES.length, renderedCount + PAGE_SIZE);
    const frag = document.createDocumentFragment();
    for (let i = renderedCount; i < end; i++) {
      frag.appendChild(createArticleCardEl(ARTICLES[i], i, animateIn));
    }
    articleListEl.appendChild(frag);
    renderedCount = end;
    updateShowMoreUI();
  }

  function renderArticleList() {
    if (!articleListEl) return;
    articleListEl.innerHTML = "";
    renderedCount = 0;
    renderNextArticles(false);
  }

  if (showMoreBtn) {
    showMoreBtn.addEventListener("click", () => {
      renderNextArticles(true);
    });
  }

  function populateReader(index) {
    const post = ARTICLES[index];
    if (!post) return;
    activeArticleIdx = index;

    if (readerDate) {
      readerDate.textContent = post.date;
      readerDate.setAttribute("datetime", post.isoDate);
    }
    if (readerXLink) {
      readerXLink.setAttribute("href", post.url);
    }
    if (readerImage) {
      readerImage.src = post.image;
      readerImage.alt = post.title;
    }
    if (readerTitle) {
      readerTitle.textContent = post.title;
    }
    if (readerContent) {
      readerContent.innerHTML = post.paragraphs.map((p) => `<p>${p}</p>`).join("");
    }

    const newerPost = ARTICLES[index - 1];
    const olderPost = ARTICLES[index + 1];

    if (prevBtn && prevTitle) {
      if (newerPost) {
        prevBtn.hidden = false;
        prevTitle.textContent = newerPost.title;
      } else {
        prevBtn.hidden = true;
      }
    }

    if (nextBtn && nextTitle) {
      if (olderPost) {
        nextBtn.hidden = false;
        nextTitle.textContent = olderPost.title;
      } else {
        nextBtn.hidden = true;
      }
    }

    if (readerDialog) {
      readerDialog.scrollTop = 0;
    }

    try {
      window.history.replaceState(null, "", `#article-${post.id}`);
    } catch {
      // Ignore history restrictions on file://
    }
  }

  function openArticle(index) {
    if (!backdrop || !ARTICLES[index]) return;
    if (backdrop.hidden) {
      lastFocused = document.activeElement;
    }

    populateReader(index);

    backdrop.hidden = false;
    document.body.classList.add("modal-open");
    window.requestAnimationFrame(() => {
      backdrop.classList.add("is-open");
      if (closeBtn) closeBtn.focus();
    });
  }

  function closeArticle() {
    if (!backdrop || backdrop.hidden) return;
    backdrop.classList.remove("is-open");
    document.body.classList.remove("modal-open");
    try {
      if (window.location.hash.startsWith("#article-")) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    } catch {
      // Ignore history restrictions on file://
    }
    window.setTimeout(() => {
      backdrop.hidden = true;
      activeArticleIdx = -1;
      if (lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus();
      }
    }, 220);
  }

  renderArticleList();

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      if (activeArticleIdx > 0) populateReader(activeArticleIdx - 1);
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      if (activeArticleIdx >= 0 && activeArticleIdx < ARTICLES.length - 1) {
        populateReader(activeArticleIdx + 1);
      }
    });
  }
  if (closeBtn) closeBtn.addEventListener("click", closeArticle);
  if (backdrop) {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeArticle();
    });
  }
  window.addEventListener("keydown", (e) => {
    if (backdrop && !backdrop.hidden) {
      if (e.key === "Escape") closeArticle();
    }
  });

  // Open deep-linked article if URL hash matches #article-<id>
  if (window.location.hash.startsWith("#article-")) {
    const targetId = window.location.hash.slice("#article-".length);
    const idx = ARTICLES.findIndex((a) => a.id === targetId);
    if (idx !== -1) openArticle(idx);
  }

  /* ------------------------------------------------------------------------
     4. Copy Email Button
     ------------------------------------------------------------------------ */
  const copyBtn = document.getElementById("copy-email-btn");
  if (copyBtn) {
    const defaultLabel = copyBtn.textContent.trim();
    let timer = null;

    copyBtn.addEventListener("click", async () => {
      const email = copyBtn.getAttribute("data-copy") || "hi@sedrick.cz";
      let copied = false;

      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(email);
          copied = true;
        } catch {
          copied = false;
        }
      }

      if (!copied) {
        const tmp = document.createElement("textarea");
        tmp.value = email;
        tmp.style.position = "fixed";
        tmp.style.opacity = "0";
        document.body.appendChild(tmp);
        tmp.select();
        try {
          copied = document.execCommand("copy");
        } catch {
          copied = false;
        }
        tmp.remove();
      }

      copyBtn.textContent = copied ? "Copied!" : email;
      copyBtn.classList.add("is-copied");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        copyBtn.textContent = defaultLabel;
        copyBtn.classList.remove("is-copied");
      }, 1800);
    });
  }

  /* ------------------------------------------------------------------------
     5. Scroll Reveal & Active Nav Highlight
     ------------------------------------------------------------------------ */
  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  const reveals = Array.from(document.querySelectorAll(".reveal"));
  if ("IntersectionObserver" in window) {
    document.documentElement.classList.add("js-ready");
    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  const navLinks = Array.from(document.querySelectorAll(".nav__link"));
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  if ("IntersectionObserver" in window && sections.length) {
    const spy = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = `#${entry.target.id}`;
          navLinks.forEach((link) => {
            link.classList.toggle("is-active", link.getAttribute("href") === id);
          });
        });
      },
      { rootMargin: "-35% 0px -55% 0px" }
    );
    sections.forEach((sec) => spy.observe(sec));
  }
})();
