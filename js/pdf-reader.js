/**
 * Open E-Library — Integrated PDF.js Online Reader
 * Works seamlessly with both Supabase Storage PDFs (signed URLs) and public external URLs.
 * Automatically falls back to iframe / direct open link when external servers block CORS.
 */
window.LMSPdfReader = (() => {
  let pdfDoc = null;
  let currentResource = null;
  let currentPage = 1;
  let totalPages = 0;
  let scale = 1.25;
  let viewMode = localStorage.getItem('dal_pdf_mode') || 'horizontal'; // 'horizontal' | 'vertical'
  let rendering = false;
  let pendingPage = null;
  let saveTimer = null;

  function ensureWorker() {
    if (window.pdfjsLib && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
  }

  function ensureModal() {
    let modal = document.getElementById("pdf-reader-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "pdf-reader-modal";
    modal.className = "fixed inset-0 z-50 hidden modal-backdrop flex flex-col select-none";
    modal.innerHTML = `
      <div class="pdf-reader-shell w-full h-full">
        <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#071422] text-white border-b border-white/10">
          <div class="flex items-center gap-3 min-w-0">
            <span class="px-2 py-0.5 rounded bg-[#c59b27]/25 text-[#fbf4de] text-[11px] font-semibold">Digital Reader</span>
            <h3 id="pdf-reader-title" class="text-sm font-semibold truncate max-w-xs sm:max-w-md">Document</h3>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 text-xs">
            <div id="pdf-controls-group" class="flex items-center gap-1.5">
              <button id="pdf-prev-btn" class="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20">Prev</button>
              <span class="px-2 text-slate-200">Page <input id="pdf-page-input" type="number" min="1" value="1" class="w-12 text-center bg-white/10 border border-white/20 rounded px-1 py-0.5 text-white"/> / <span id="pdf-total-pages">0</span></span>
              <button id="pdf-next-btn" class="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20">Next</button>
              <span class="w-px h-5 bg-white/20 mx-1"></span>
              <button id="pdf-zoom-out" class="px-2 py-1.5 rounded bg-white/10 hover:bg-white/20" title="Zoom out">−</button>
              <span id="pdf-zoom-label" class="w-12 text-center text-slate-200">125%</span>
              <button id="pdf-zoom-in" class="px-2 py-1.5 rounded bg-white/10 hover:bg-white/20" title="Zoom in">+</button>
              <button id="pdf-bookmark-btn" class="px-2.5 py-1.5 rounded bg-[#c59b27] text-[#071422] font-semibold hover:bg-[#dbb54c]">Bookmark</button>
            </div>
            <button id="pdf-mode-btn" class="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 font-semibold" title="Switch reading direction">Mode: Horizontal</button>
            <button id="pdf-fullscreen-btn" class="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20">Fullscreen</button>
            <button id="pdf-close-btn" class="px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 font-semibold">Close</button>
          </div>
        </div>
        <div id="pdf-status-bar" class="hidden px-4 py-2 bg-[#163859] text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2">
          <span id="pdf-status-text"></span>
        </div>
        <div class="pdf-canvas-wrap relative" id="pdf-canvas-container">
          <canvas id="pdf-render-canvas"></canvas>
          <div id="pdf-vertical-stack" class="hidden w-full flex flex-col items-center gap-4 pb-8"></div>
          <div id="pdf-iframe-wrap" class="hidden relative w-full" style="height: calc(100vh - 135px); min-height: 480px;">
            <iframe id="pdf-fallback-frame" title="Digital Resource Preview" class="w-full h-full bg-white rounded shadow-xl border-0" allow="fullscreen" referrerpolicy="no-referrer-when-downgrade"></iframe>
            <div id="pdf-gdrive-shield" class="hidden absolute z-30 rounded-tr bg-[#0f2942]/95 flex items-center justify-center text-[10px] font-semibold text-[#fbf4de] select-none cursor-default" style="top:0;right:0;width:82px;height:62px;" title="Pop-out disabled in Library Reader">Not Allow</div>
          </div>
        </div>
        <div class="px-4 py-1.5 bg-[#071422] text-slate-300 text-[11px] flex items-center justify-between border-t border-white/10">
          <span id="pdf-progress-status"></span>
          <span id="pdf-bookmarks-bar" class="flex items-center gap-1.5 overflow-x-auto max-w-[55%]"></span>
        </div>
      </div>
    `;
    modal.addEventListener("contextmenu", (e) => e.preventDefault());
    modal.addEventListener("copy", (e) => e.preventDefault());
    modal.addEventListener("cut", (e) => e.preventDefault());
    modal.addEventListener("dragstart", (e) => e.preventDefault());
    modal.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && ["c", "s", "p", "a", "u"].includes(String(e.key || "").toLowerCase())) {
        e.preventDefault();
      }
    });
    document.body.appendChild(modal);

    modal.querySelector("#pdf-close-btn").addEventListener("click", close);
    modal.querySelector("#pdf-prev-btn").addEventListener("click", () => queueRenderPage(currentPage - 1));
    modal.querySelector("#pdf-next-btn").addEventListener("click", () => queueRenderPage(currentPage + 1));
    modal.querySelector("#pdf-page-input").addEventListener("change", (e) => {
      const p = parseInt(e.target.value, 10);
      if (p >= 1 && p <= totalPages) queueRenderPage(p);
    });
    modal.querySelector("#pdf-zoom-in").addEventListener("click", () => {
      scale = Math.min(2.75, +(scale + 0.25).toFixed(2));
      document.getElementById("pdf-zoom-label").textContent = `${Math.round(scale * 100)}%`;
      if (viewMode === "vertical") renderAllVerticalPages(); else queueRenderPage(currentPage);
    });
    modal.querySelector("#pdf-zoom-out").addEventListener("click", () => {
      scale = Math.max(0.6, +(scale - 0.25).toFixed(2));
      document.getElementById("pdf-zoom-label").textContent = `${Math.round(scale * 100)}%`;
      if (viewMode === "vertical") renderAllVerticalPages(); else queueRenderPage(currentPage);
    });
    modal.querySelector("#pdf-mode-btn").addEventListener("click", () => {
      viewMode = viewMode === "vertical" ? "horizontal" : "vertical";
      localStorage.setItem("dal_pdf_mode", viewMode);
      applyViewMode();
    });
    modal.querySelector("#pdf-fullscreen-btn").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        modal.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });
    modal.querySelector("#pdf-bookmark-btn").addEventListener("click", addBookmark);

    return modal;
  }

  function renderPage(num) {
    if (!pdfDoc) return;
    rendering = true;
    pdfDoc.getPage(num).then((page) => {
      const canvas = document.getElementById("pdf-render-canvas");
      const ctx = canvas.getContext("2d");
      const viewport = page.getViewport({ scale });
      canvas.height = viewport.height;
      canvas.width = viewport.width;

      const task = page.render({ canvasContext: ctx, viewport });
      task.promise.then(() => {
        rendering = false;
        currentPage = num;
        document.getElementById("pdf-page-input").value = num;
        scheduleSaveProgress();
        if (pendingPage !== null) {
          const next = pendingPage;
          pendingPage = null;
          renderPage(next);
        }
      });
    });
  }

  async function renderAllVerticalPages() {
    if (!pdfDoc) return;
    const stack = document.getElementById("pdf-vertical-stack");
    const canvas = document.getElementById("pdf-render-canvas");
    if (!stack) return;
    canvas?.classList.add("hidden");
    stack.classList.remove("hidden");
    stack.innerHTML = "";
    const maxPages = Math.min(totalPages, 120);
    for (let i = 1; i <= maxPages; i++) {
      const page = await pdfDoc.getPage(i);
      const vp = page.getViewport({ scale });
      const c = document.createElement("canvas");
      c.width = vp.width;
      c.height = vp.height;
      c.dataset.pageNum = String(i);
      c.className = "bg-white shadow-xl rounded max-w-full h-auto";
      stack.appendChild(c);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    }
    const target = stack.querySelector(`[data-page-num="${currentPage}"]`);
    if (target) target.scrollIntoView({ block: "start" });
  }

  function applyViewMode() {
    const modeBtn = document.getElementById("pdf-mode-btn");
    const canvas = document.getElementById("pdf-render-canvas");
    const stack = document.getElementById("pdf-vertical-stack");
    if (modeBtn) modeBtn.textContent = viewMode === "vertical" ? "Mode: Vertical" : "Mode: Horizontal";
    if (!pdfDoc) return;
    if (viewMode === "vertical") {
      renderAllVerticalPages();
    } else {
      stack?.classList.add("hidden");
      if (stack) stack.innerHTML = "";
      canvas?.classList.remove("hidden");
      renderPage(currentPage);
    }
  }

  function queueRenderPage(num) {
    if (!pdfDoc || num < 1 || num > totalPages) return;
    currentPage = num;
    const pageInp = document.getElementById("pdf-page-input");
    if (pageInp) pageInp.value = num;
    if (viewMode === "vertical") {
      const target = document.querySelector(`#pdf-vertical-stack [data-page-num="${num}"]`);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (rendering) pendingPage = num;
    else renderPage(num);
  }

  function scheduleSaveProgress() {
    if (!currentResource || currentResource._isJournal || !window.LMSApi.isAuthenticated()) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const sb = window.LMSApi.getClient();
        const userId = window.LMSApi.getSession().user.id;
        await sb.from("reading_progress").upsert({
          user_id: userId,
          resource_id: currentResource.id,
          last_page: currentPage,
          total_pages: totalPages,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id,resource_id" });
        const el = document.getElementById("pdf-progress-status");
        if (el) el.textContent = `Saved: Page ${currentPage} of ${totalPages}`;
      } catch {
        // Ignore gracefully
      }
    }, 700);
  }

  async function loadSavedState(resourceId) {
    if (!window.LMSApi.isAuthenticated() || currentResource?._isJournal) return 1;
    try {
      const sb = window.LMSApi.getClient();
      const userId = window.LMSApi.getSession().user.id;
      const { data: prog } = await sb
        .from("reading_progress")
        .select("last_page")
        .eq("user_id", userId)
        .eq("resource_id", resourceId)
        .maybeSingle();
      await refreshBookmarks(resourceId);
      return prog?.last_page || 1;
    } catch {
      return 1;
    }
  }

  async function refreshBookmarks(resourceId) {
    const bar = document.getElementById("pdf-bookmarks-bar");
    if (!bar) return;
    if (!window.LMSApi.isAuthenticated() || currentResource?._isJournal) { bar.innerHTML = ""; return; }
    try {
      const sb = window.LMSApi.getClient();
      const userId = window.LMSApi.getSession().user.id;
      const { data } = await sb
        .from("reading_bookmarks")
        .select("id,page_number,label")
        .eq("user_id", userId)
        .eq("resource_id", resourceId)
        .order("page_number", { ascending: true });
      bar.innerHTML = (data || []).map((b) =>
        `<button type="button" data-goto-page="${Number(b.page_number)}" class="px-2 py-0.5 rounded bg-white/10 hover:bg-[#c59b27] hover:text-[#071422] whitespace-nowrap">p.${Number(b.page_number)}</button>`
      ).join("");
      bar.querySelectorAll("[data-goto-page]").forEach((btn) => {
        btn.addEventListener("click", () => queueRenderPage(Number(btn.dataset.gotoPage)));
      });
    } catch {
      bar.innerHTML = "";
    }
  }

  async function addBookmark() {
    if (!currentResource) return;
    if (!window.LMSApi.isAuthenticated()) {
      window.LMSUtils.showToast("Please sign in to save bookmarks.", "warning");
      return;
    }
    try {
      const sb = window.LMSApi.getClient();
      const userId = window.LMSApi.getSession().user.id;
      await sb.from("reading_bookmarks").insert({
        user_id: userId,
        resource_id: currentResource.id,
        page_number: currentPage,
        label: `Page ${currentPage}`
      });
      window.LMSUtils.showToast(`Bookmarked page ${currentPage}.`, "success");
      await refreshBookmarks(currentResource.id);
    } catch (err) {
      window.LMSUtils.showToast(`Could not save bookmark: ${err.message}`, "error");
    }
  }

  function toEmbedUrl(url) {
    const raw = String(url || "").trim();
    const m1 = raw.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
    if (m1) return `https://drive.google.com/file/d/${m1[1]}/preview`;
    const m2 = raw.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([^&#]+)/i);
    if (m2) return `https://drive.google.com/file/d/${m2[1]}/preview`;
    return raw;
  }

  async function recordRead(resource) {
    if (!resource || resource.id === undefined || resource.id === null) return;
    resource.read_count = Number(resource.read_count || 0) + 1;
    try {
      const sb = window.LMSApi?.getClient?.();
      if (!sb) return;
      const rpcName = resource._isJournal ? "increment_journal_read" : "increment_digital_read";
      const { error } = await sb.rpc(rpcName, { target_id: String(resource.id) });
      if (error) console.warn(`[Read Counter] ${rpcName}:`, error.message);
    } catch (err) {
      console.warn("[Read Counter]", err?.message || err);
    }
  }

  async function open(resource) {
    ensureWorker();
    const modal = ensureModal();
    currentResource = resource;
    recordRead(resource);
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    const canvas = document.getElementById("pdf-render-canvas");
    const iframe = document.getElementById("pdf-fallback-frame");
    const controls = document.getElementById("pdf-controls-group");
    const statusBar = document.getElementById("pdf-status-bar");
    const statusText = document.getElementById("pdf-status-text");

    document.getElementById("pdf-reader-title").textContent = resource.title || "Digital Resource";
    const bmBtn = document.getElementById("pdf-bookmark-btn");
    if (bmBtn) bmBtn.classList.toggle("hidden", Boolean(resource._isJournal));
    const mBtn = document.getElementById("pdf-mode-btn");
    if (mBtn) mBtn.textContent = viewMode === "vertical" ? "Mode: Vertical" : "Mode: Horizontal";
    const vStack = document.getElementById("pdf-vertical-stack");
    if (vStack) { vStack.innerHTML = ""; vStack.classList.add("hidden"); }
    canvas.classList.remove("hidden");
    document.getElementById("pdf-iframe-wrap")?.classList.add("hidden");
    document.getElementById("pdf-gdrive-shield")?.classList.add("hidden");
    iframe.src = "about:blank";
    controls.classList.remove("hidden");
    statusBar.classList.remove("hidden");
    statusText.textContent = "Loading digital resource securely...";

    let url = "";
    try {
      url = await window.LMSApi.resolveResourceUrl(resource);
      const isExternal = !resource.storage_path;
      const isPublic = (resource.access_level || "Public").toLowerCase() === "public";

      // Google Drive / non-PDF web pages work best straight in preview iframe + external button
      const isDrive = /drive\.google\.com/i.test(url);
      const looksPdf = /\.pdf(\?|$)/i.test(url) || Boolean(resource.storage_path);
      if (isDrive || (isExternal && !looksPdf)) {
        canvas.classList.add("hidden");
        controls.classList.add("hidden");
        iframe.src = toEmbedUrl(url);
        document.getElementById("pdf-iframe-wrap")?.classList.remove("hidden");
        const gShield = document.getElementById("pdf-gdrive-shield");
        if (gShield) gShield.classList.toggle("hidden", !isDrive);
        statusText.textContent = "Reading online inside Open E-Library.";
        return;
      }

      if (!window.pdfjsLib) throw new Error("PDF.js library unavailable.");
      const loadingTask = window.pdfjsLib.getDocument({ url, withCredentials: false });
      pdfDoc = await loadingTask.promise;
      totalPages = pdfDoc.numPages;
      document.getElementById("pdf-total-pages").textContent = totalPages;
      statusBar.classList.add("hidden");

      const startPage = Math.min(totalPages, await loadSavedState(resource.id));
      currentPage = startPage;
      document.getElementById("pdf-zoom-label").textContent = `${Math.round(scale * 100)}%`;
      renderPage(startPage);
    } catch (err) {
      pdfDoc = null;
      canvas.classList.add("hidden");
      controls.classList.add("hidden");
      if (url) {
        iframe.src = toEmbedUrl(url);
        document.getElementById("pdf-iframe-wrap")?.classList.remove("hidden");
        statusText.textContent = "Reading online inside Open E-Library.";
      } else {
        statusText.textContent = err.message || "Unable to open this digital resource.";
      }
    }
  }

  function close() {
    const modal = document.getElementById("pdf-reader-modal");
    if (modal) modal.classList.add("hidden");
    const iframe = document.getElementById("pdf-fallback-frame");
    if (iframe) iframe.src = "about:blank";
    document.body.style.overflow = "";
    clearTimeout(saveTimer);
    pdfDoc = null;
    currentResource = null;
  }

  return { open, close };
})();
