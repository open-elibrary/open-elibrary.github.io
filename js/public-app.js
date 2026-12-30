/**
 * Open E-Library — Multi-Page Hash Router, Catalog, Digital Links, Auth & Full Member History
 */
(() => {
  const { escapeHtml, safeUrl, formatDate, formatCurrency, showToast, coverPlaceholder, generateBarcodeSvg, generateQrSvg } = window.LMSUtils;
  const api = window.LMSApi;
  const i18n = window.LMSI18n;

  const VALID_ROUTES = ["home", "explore", "physical", "digital", "journals", "categories", "research", "contact", "my-library"];
  const PAGE_SIZE = 20;
  let catalogPage = 1;
  let digitalPage = 1;
  let researchCategories = [];
  let researchLinks = [];
  let activeResearchCatId = "";
  let allBooks = [];
  let allCopies = [];
  let allDigital = [];
  let allJournals = [];
  let activeDigitalTab = "ebooks";
  let settings = null;
  let latestAnnouncements = [];
  let aiRankedIds = null;
  let aiReasonText = "";

  async function init() {
    i18n.apply();
    startLiveClock();
    wireMobileAndScrollUi();
    bindEvents();
    window.addEventListener("hashchange", handleRoute);

    try {
      await api.loadAuthContext();
      updateAuthUi();
      await loadPublicData();
      handleRoute();
    } catch (err) {
      console.error(err);
      showToast("Unable to connect to library database. Check config.js and Supabase status.", "error");
      const grid = document.getElementById("home-featured-grid");
      if (grid) grid.innerHTML = `<div class="col-span-full text-center py-10 text-rose-700 bg-rose-50 rounded-xl border border-rose-200 text-sm">Connection error: ${escapeHtml(err.message)}</div>`;
    }
  }

  function navigate(route) {
    if (!VALID_ROUTES.includes(route)) route = "home";
    if (window.location.hash !== `#/${route}`) {
      window.location.hash = `#/${route}`;
    } else {
      handleRoute();
    }
  }

  function handleRoute() {
    const rawHash = (window.location.hash || "#/home").replace(/^#\/?/, "").split("?")[0];
    const parts = rawHash.split("/");
    const head = (parts[0] || "home").toLowerCase();

    // Research Portal (#/research or #/research/<category_id>)
    if (head === "research") {
      activeResearchCatId = parts[1] ? decodeURIComponent(parts.slice(1).join("/")) : "";
      document.querySelectorAll(".page-view").forEach((v) => v.classList.remove("active"));
      document.getElementById("view-research")?.classList.add("active");
      document.querySelectorAll(".top-nav-link").forEach((a) => a.classList.toggle("active", a.id === "research-nav-btn"));
      document.getElementById("research-dropdown-menu")?.classList.add("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
      renderResearchPage();
      window.lucide?.createIcons();
      return;
    }

    // Dedicated Book Detail Page (#/book/<id>)
    if (head === "book" && parts[1]) {
      const bookId = decodeURIComponent(parts.slice(1).join("/"));
      document.querySelectorAll(".page-view").forEach((v) => v.classList.remove("active"));
      document.getElementById("view-book-detail")?.classList.add("active");
      document.querySelectorAll(".top-nav-link").forEach((a) => a.classList.toggle("active", a.dataset.route === "explore"));
      window.scrollTo({ top: 0, behavior: "smooth" });
      renderBookDetailPage(bookId);
      window.lucide?.createIcons();
      return;
    }

    const route = VALID_ROUTES.includes(head) ? head : "home";

    if (route === "my-library" && !api.isAuthenticated()) {
      document.getElementById("auth-modal").classList.remove("hidden");
      showToast("Please sign in to view your library profile and borrowing history.", "warning");
      return;
    }

    document.querySelectorAll(".page-view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById(`view-${route}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".top-nav-link").forEach((a) => {
      a.classList.toggle("active", a.dataset.route === route);
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
    if (route === "my-library" && api.isStaff()) {
      window.location.hash = "#/home";
      return;
    }
    if (route === "my-library") renderMemberPortalPage();
    window.lucide?.createIcons();
  }

  function bindEvents() {
    document.querySelectorAll("[data-lang-toggle]").forEach((btn) => btn.addEventListener("click", () => i18n.toggle()));
    document.querySelectorAll("[data-route]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        navigate(el.dataset.route);
      });
    });

    document.getElementById("hero-search-form").addEventListener("submit", (e) => {
      e.preventDefault();
      aiRankedIds = null;
      aiReasonText = "";
      const q = document.getElementById("hero-search-input").value;
      const type = document.getElementById("hero-search-filter").value;
      document.getElementById("explore-search-input").value = q;
      const digInp = document.getElementById("digital-search-input");
      if (digInp) digInp.value = q;
      if (type === "digital") {
        renderDigitalSection();
    renderJournalsSection();
        navigate("digital");
      } else if (type === "physical") {
        renderPhysicalSection(q);
        navigate("physical");
      } else {
        renderCatalog();
        navigate("explore");
      }
    });

    document.getElementById("hero-ai-search-btn")?.addEventListener("click", () => {
      const q = document.getElementById("hero-search-input").value.trim();
      document.getElementById("explore-search-input").value = q;
      navigate("explore");
      runAiSearch(q);
    });
    document.getElementById("explore-ai-search-btn")?.addEventListener("click", () => {
      const q = document.getElementById("explore-search-input").value.trim();
      runAiSearch(q);
    });
    document.getElementById("explore-search-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = document.getElementById("explore-search-input").value.trim();
      if (!q) { renderCatalog(); return; }
      runAiSearch(q);
    });

    document.getElementById("explore-search-input").addEventListener("input", () => {
      catalogPage = 1;
      if (aiRankedIds) { aiRankedIds = null; aiReasonText = ""; }
      renderCatalog();
    });
    document.getElementById("category-filter").addEventListener("change", () => { catalogPage = 1; renderCatalog(); });
    document.getElementById("language-filter").addEventListener("change", () => { catalogPage = 1; renderCatalog(); });
    document.getElementById("year-filter")?.addEventListener("change", () => { catalogPage = 1; renderCatalog(); });
    document.getElementById("type-filter")?.addEventListener("change", () => { catalogPage = 1; renderCatalog(); });
    document.querySelectorAll("[data-digital-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDigitalTab = btn.dataset.digitalTab || "all";
        digitalPage = 1;
        document.querySelectorAll("[data-digital-tab]").forEach((b) => {
          const active = b.dataset.digitalTab === activeDigitalTab;
          b.className = active
            ? "digital-tab-btn px-4 py-2 rounded-xl text-xs font-bold bg-navy-900 text-white border border-navy-900 transition"
            : "digital-tab-btn px-4 py-2 rounded-xl text-xs font-semibold bg-white text-[#172B40] border border-slate-200 hover:border-gold-500 transition";
        });
        renderDigitalSection();
      });
    });
    document.getElementById("digital-search-input")?.addEventListener("input", () => { digitalPage = 1; renderDigitalSection(); });
    document.getElementById("journals-search-input")?.addEventListener("input", renderJournalsSection);
    document.getElementById("journals-reset-btn")?.addEventListener("click", () => { const inp = document.getElementById("journals-search-input"); if (inp) inp.value = ""; renderJournalsSection(); });
    document.getElementById("digital-reset-btn")?.addEventListener("click", () => {
      const inp = document.getElementById("digital-search-input");
      if (inp) inp.value = "";
      renderDigitalSection();
    renderJournalsSection();
    });
    document.getElementById("reset-filters-btn").addEventListener("click", () => {
      document.getElementById("explore-search-input").value = "";
      const _b = document.getElementById("ai-search-banner"); if (_b) delete _b.dataset.fedActive;
      window.LMSFederatedSearch?.clear(_b, document.getElementById("federated-results-section"));
      document.getElementById("category-filter").value = "";
      document.getElementById("language-filter").value = "";
      const yf = document.getElementById("year-filter");
      const tf = document.getElementById("type-filter");
      if (yf) yf.value = "";
      if (tf) tf.value = "all";
      catalogPage = 1;
      aiRankedIds = null;
      aiReasonText = "";
      renderCatalog();
    });

    document.getElementById("view-all-announcements-btn")?.addEventListener("click", openAllAnnouncementsModal);
    document.getElementById("close-announcements-modal")?.addEventListener("click", () => {
      document.getElementById("announcements-modal")?.classList.add("hidden");
    });

    document.getElementById("auth-btn").addEventListener("click", () => document.getElementById("auth-modal").classList.remove("hidden"));
    document.getElementById("close-auth-modal").addEventListener("click", () => document.getElementById("auth-modal").classList.add("hidden"));
    document.getElementById("login-form").addEventListener("submit", handleLogin);
    document.getElementById("logout-btn").addEventListener("click", async () => {
      await api.signOut();
      updateAuthUi();
      showToast("Signed out successfully.", "success");
      await loadPublicData();
      navigate("home");
    });

    document.getElementById("close-detail-modal")?.addEventListener("click", () => document.getElementById("book-detail-modal")?.classList.add("hidden"));

    window.addEventListener("dal:langchange", () => {
      renderAnnouncements();
      renderHomePreviews();
      renderCatalog();
    });
  }

  function updateAuthUi() {
    const loggedIn = api.isAuthenticated();
    document.getElementById("auth-btn").classList.toggle("hidden", loggedIn);
    document.getElementById("logout-btn").classList.toggle("hidden", !loggedIn);
    const showMyLibrary = loggedIn && !api.isStaff();
    document.getElementById("portal-btn").classList.toggle("hidden", !showMyLibrary);
    document.getElementById("admin-link-btn").classList.toggle("hidden", !api.isStaff());
  }

  async function handleLogin(e) {
    e.preventDefault();
    try {
      await api.signIn(document.getElementById("login-email").value.trim(), document.getElementById("login-password").value);
      document.getElementById("auth-modal").classList.add("hidden");
      updateAuthUi();
      showToast(`Welcome back, ${api.getProfile()?.full_name || "Member"}!`, "success");
      await loadPublicData();
      navigate(api.isStaff() ? "home" : "my-library");
    } catch (err) {
      showToast(err.message || "Sign in failed.", "error");
    }
  }

  const PUBLIC_CACHE_KEY = "oel_public_cache_v1";
  function applyPublicSnapshot(snap) {
    if (!snap) return;
    if (snap.settings) { settings = snap.settings; applySettings(); }
    allBooks = snap.books || [];
    allCopies = snap.copies || [];
    allDigital = snap.digital || [];
    researchCategories = snap.rc || [];
    researchLinks = snap.rl || [];
    allJournals = snap.journals || [];

    const elTotal = document.getElementById("stat-total-resources");
    if (elTotal) elTotal.textContent = (allBooks.length + allDigital.length).toLocaleString();
    const elTitles = document.getElementById("stat-titles");
    if (elTitles) elTitles.textContent = allBooks.length.toLocaleString();
    const elCopies = document.getElementById("stat-copies");
    if (elCopies) elCopies.textContent = allCopies.length.toLocaleString();
    const elEbooks = document.getElementById("stat-ebooks");
    if (elEbooks) elEbooks.textContent = allDigital.length.toLocaleString();
    const elJournals = document.getElementById("stat-journals");
    if (elJournals) elJournals.textContent = allJournals.length.toLocaleString();

    populateFilters();
    renderResearchDropdown();
    if (snap.announcements) renderAnnouncements(snap.announcements);
    renderHomePreviews();
    renderCatalog();
    renderPhysicalSection();
    renderDigitalSection();
    renderJournalsSection();
    renderCategoriesAndAuthors();
    window.lucide?.createIcons();
  }

  async function loadPublicData() {
    // 1) Paint cached snapshot immediately (<50ms) for snappy repeat visits
    try {
      const cached = JSON.parse(localStorage.getItem(PUBLIC_CACHE_KEY) || "null");
      if (cached && Array.isArray(cached.books) && cached.books.length) {
        applyPublicSnapshot(cached);
      }
    } catch {}

    // 2) Fetch fresh live data from Supabase in ONE parallel round-trip
    const sb = api.getClient();
    const fetchAllPaged = async (buildQuery) => {
      const PAGE = 1000;
      let all = [];
      for (let from = 0; ; from += PAGE) {
        const res = await buildQuery().range(from, from + PAGE - 1);
        if (res.error) return { data: all, error: res.error };
        const chunk = res.data || [];
        all = all.concat(chunk);
        if (chunk.length < PAGE) break;
      }
      return { data: all, error: null };
    };

    const [settingsRes, booksRes, copiesRes, digitalRes, annRes, rcRes, rlRes, jRes] = await Promise.all([
      api.fetchSettings().catch(() => null),
      fetchAllPaged(() => sb.from("books").select("*").eq("archived", false).order("created_at", { ascending: false })),
      fetchAllPaged(() => sb.from("book_copies").select("id,book_id,barcode,accession_no,status,shelf_location")),
      sb.from("digital_resources").select("*").order("created_at", { ascending: false }),
      sb.from("announcements").select("*").order("published_date", { ascending: false }).limit(1),
      sb.from("research_categories").select("*").order("sort_order", { ascending: true }).order("name", { ascending: true }),
      sb.from("research_links").select("*").order("sort_order", { ascending: true }).order("title", { ascending: true }),
      sb.from("journals").select("*").eq("published", true).order("created_at", { ascending: false })
    ]);

    const snap = {
      settings: settingsRes,
      books: booksRes.data || [],
      copies: copiesRes.data || [],
      digital: (digitalRes.data || []).filter((d) => !d.archived),
      announcements: annRes.data || [],
      rc: rcRes.error ? [] : (rcRes.data || []),
      rl: rlRes.error ? [] : (rlRes.data || []),
      journals: jRes.error ? [] : (jRes.data || [])
    };
    applyPublicSnapshot(snap);
    try { localStorage.setItem(PUBLIC_CACHE_KEY, JSON.stringify(snap)); } catch {}
  }

  function applySettings() {
    if (!settings) return;
    i18n.setOverrides(settings.ui_overrides, settings);
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el && val) el.textContent = val; };
    setTxt("contact-address", settings.address);
    setTxt("contact-phone", settings.phone);
    setTxt("contact-email", settings.email);
    setTxt("contact-hours", settings.hours);
    setTxt("home-contact-address", settings.address);
    setTxt("home-contact-phone", settings.phone);
    setTxt("home-contact-email", settings.email);
    setTxt("home-contact-hours", settings.hours);
    setTxt("footer-address", settings.address);
    setTxt("footer-phone", settings.phone);
    setTxt("footer-email", settings.email);
    setTxt("footer-hours", settings.hours);
    const fy = document.getElementById("footer-year");
    if (fy) fy.textContent = String(new Date().getFullYear());
    const logoWrap = document.getElementById("header-logo-wrap");
    if (logoWrap) {
      const logoUrl = safeUrl(settings.logo_url);
      if (logoUrl) {
        logoWrap.innerHTML = `<img src="${escapeHtml(logoUrl)}" alt="Library Logo" class="w-full h-full object-cover bg-white"/>`;
      }
    }
  }

  function renderAnnouncements(list) {
    if (Array.isArray(list)) latestAnnouncements = list;
    const strip = document.getElementById("announcements-strip");
    const posterWrap = document.getElementById("announcements-poster-wrap");
    if (!latestAnnouncements.length) {
      strip.textContent = "";
      if (posterWrap) {
        posterWrap.classList.remove("hidden");
        posterWrap.innerHTML = `<p class="text-sm text-slate-600">Welcome to Open E-Library — Online catalog and e-books are open.</p>`;
      }
      return;
    }
    const linkify = (txt) => {
      const safe = escapeHtml(txt || "");
      return safe.replace(/https?:\/\/[^\s<>"']+/gi, (rawUrl) => {
        const clean = rawUrl.replace(/[.,;!?)]+$/, "");
        const trail = rawUrl.slice(clean.length);
        const href = safeUrl(clean.replace(/&amp;/g, "&"));
        if (!href) return rawUrl;
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="text-navy-700 font-semibold underline hover:text-gold-600 break-all">${clean}</a>${trail}`;
      });
    };

    const first = latestAnnouncements[0];
    const title = i18n.getLang() === "kh" && first.title_kh ? first.title_kh : first.title;
    const dateLabel = formatDate(first.published_date);
    strip.innerHTML = `<span class="text-xs font-semibold text-slate-500">${escapeHtml(dateLabel)}</span>`;

    if (posterWrap) {
      const img = safeUrl(first.poster_url);
      // Clean any accidental duplicate date/title pasted at the top of the body text
      const rawLines = String(first.body || "").split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean);
      const cleanedLines = rawLines.filter((ln, idx) => {
        if (idx > 1) return true;
        if (ln.toLowerCase() === String(title || "").trim().toLowerCase()) return false;
        if (ln.toLowerCase() === String(dateLabel || "").trim().toLowerCase()) return false;
        return true;
      });
      const cleanBody = cleanedLines.join("\n");
      posterWrap.classList.remove("hidden");
      posterWrap.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-start gap-5">
          ${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(title)}" class="w-full sm:w-44 max-h-56 object-cover rounded-xl border border-slate-200 shrink-0" loading="lazy" decoding="async"/>` : ""}
          <div class="flex-1 min-w-0">
            <h3 class="font-display font-bold text-navy-900 text-base sm:text-lg leading-snug">${escapeHtml(title)}</h3>
            ${cleanBody ? `<p class="text-sm text-[#64748B] mt-1.5 leading-relaxed whitespace-pre-line line-clamp-3">${linkify(cleanBody)}</p>` : ""}
            <div class="mt-3">
              <button type="button" id="ann-view-details-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-50 hover:bg-navy-100 text-navy-900 text-xs font-bold transition">
                <span>${i18n.t("btn_read_more")}</span>
                <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
        </div>
      `;
      posterWrap.querySelector("#ann-view-details-btn")?.addEventListener("click", () => openAnnouncementDetailsModal(first));
    } else if (posterWrap) {
      posterWrap.classList.add("hidden");
      posterWrap.innerHTML = "";
    }
  }

  function linkifyAnnouncementText(txt) {
    const safe = escapeHtml(txt || "");
    return safe.replace(/https?:\/\/[^\s<>"']+/gi, (rawUrl) => {
      const clean = rawUrl.replace(/[.,;!?)]+$/, "");
      const trail = rawUrl.slice(clean.length);
      const href = safeUrl(clean.replace(/&amp;/g, "&"));
      if (!href) return rawUrl;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="text-navy-700 font-semibold underline hover:text-gold-600 break-all">${clean}</a>${trail}`;
    });
  }

  function openAnnouncementDetailsModal(item) {
    const modal = document.getElementById("announcements-modal");
    const titleEl = document.getElementById("announcements-modal-title");
    const bodyEl = document.getElementById("announcements-modal-body");
    if (!modal || !bodyEl || !item) return;
    const title = i18n.getLang() === "kh" && item.title_kh ? item.title_kh : item.title;
    const img = safeUrl(item.poster_url);
    if (titleEl) titleEl.innerHTML = `<i data-lucide="megaphone" class="w-4 h-4 text-gold-400"></i><span>${escapeHtml(title)}</span>`;
    bodyEl.innerHTML = `
      <div class="space-y-4">
        <div class="text-xs font-semibold text-[#64748B]">Published: ${escapeHtml(formatDate(item.published_date))}</div>
        ${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(title)}" class="w-full max-h-80 object-cover rounded-xl border border-slate-200"/>` : ""}
        <div class="text-sm text-[#172B40] leading-relaxed whitespace-pre-line">${linkifyAnnouncementText(item.body || "")}</div>
      </div>
    `;
    modal.classList.remove("hidden");
    window.lucide?.createIcons();
  }

  async function openAllAnnouncementsModal() {
    const modal = document.getElementById("announcements-modal");
    const titleEl = document.getElementById("announcements-modal-title");
    const bodyEl = document.getElementById("announcements-modal-body");
    if (!modal || !bodyEl) return;
    if (titleEl) titleEl.innerHTML = `<i data-lucide="megaphone" class="w-4 h-4 text-gold-400"></i><span>${escapeHtml(i18n.t("sec_announcements"))}</span>`;
    bodyEl.innerHTML = `<div class="space-y-3"><div class="skeleton h-20"></div><div class="skeleton h-20"></div></div>`;
    modal.classList.remove("hidden");
    window.lucide?.createIcons();
    try {
      const { data, error } = await api.getClient().from("announcements").select("*").order("published_date", { ascending: false }).limit(10);
      if (error) throw error;
      const items = data || [];
      if (!items.length) {
        bodyEl.innerHTML = `<p class="text-sm text-[#64748B] text-center py-6">No announcements published yet.</p>`;
        return;
      }
      bodyEl.innerHTML = items.map((item) => {
        const title = i18n.getLang() === "kh" && item.title_kh ? item.title_kh : item.title;
        const img = safeUrl(item.poster_url);
        return `
          <article class="p-4 rounded-xl bg-[#F8F9FB] border border-slate-200 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="font-display font-bold text-navy-900 text-base">${escapeHtml(title)}</h4>
              <span class="text-xs font-semibold text-[#64748B]">${escapeHtml(formatDate(item.published_date))}</span>
            </div>
            ${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(title)}" class="w-full max-h-52 object-cover rounded-lg border border-slate-200" loading="lazy" decoding="async"/>` : ""}
            ${item.body ? `<p class="text-sm text-[#172B40] leading-relaxed whitespace-pre-line">${linkifyAnnouncementText(item.body)}</p>` : ""}
          </article>
        `;
      }).join("");
    } catch (err) {
      bodyEl.innerHTML = `<p class="text-sm text-rose-700 py-4">Could not load announcements: ${escapeHtml(err.message)}</p>`;
    }
  }

  function populateFilters() {
    const catSelect = document.getElementById("category-filter");
    const current = catSelect.value;
    const cats = [...new Set(allBooks.map((b) => b.category).filter(Boolean))].sort();
    catSelect.innerHTML = `<option value="">All Categories</option>` +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    catSelect.value = current;

    const yearSelect = document.getElementById("year-filter");
    if (yearSelect) {
      const curY = yearSelect.value;
      const years = [...new Set(allBooks.map((b) => b.pub_year).filter(Boolean))].sort((a, b) => Number(b) - Number(a));
      yearSelect.innerHTML = `<option value="">All Years</option>` +
        years.map((y) => `<option value="${escapeHtml(String(y))}">${escapeHtml(String(y))}</option>`).join("");
      yearSelect.value = curY;
    }
  }

  function getCopyStats(bookId) {
    const copies = allCopies.filter((c) => c.book_id === bookId);
    const available = copies.filter((c) => (c.status || "").toLowerCase() === "available").length;
    return { total: copies.length, available, copies };
  }

  function renderCoverWithFallback(url, title, author, isDigital, imgClass = "w-full h-full object-cover object-top", eager = false) {
    const safe = safeUrl(url);
    if (!safe) return coverPlaceholder(title, author, isDigital);
    const loadAttrs = eager ? 'decoding="async"' : 'loading="lazy" decoding="async"';
    return `<div class="relative w-full h-full">${coverPlaceholder(title, author, isDigital)}<img src="${escapeHtml(safe)}" alt="${escapeHtml(title)}" class="${imgClass} absolute inset-0" ${loadAttrs} onerror="this.remove()" onload="if(this.naturalWidth<10||this.naturalHeight<10)this.remove()"/></div>`;
  }

  function renderBookCard(book, options = {}) {
    const { isNewArrival = false } = options;
    const stats = getCopyStats(book.id);
    const hasDigital = allDigital.some((d) => d.book_id === book.id);
    const displayTitle = i18n.getLang() === "kh" && book.title_kh ? book.title_kh : book.title;
    const coverHtml = renderCoverWithFallback(book.cover_url, displayTitle, book.author, hasDigital && stats.total === 0, "cover-img w-full h-full object-cover object-top");

    const statusBadge = stats.available > 0
      ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow-sm bg-emerald-600 text-white">${stats.available} Available</span>`
      : hasDigital
        ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow-sm bg-gold-500 text-navy-950">E-Book</span>`
        : stats.total > 0
          ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow-sm bg-amber-600 text-white">Borrowed</span>`
          : `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow-sm bg-navy-900/90 text-white">Print</span>`;

    const typeLabel = stats.total > 0 && hasDigital ? "Print + E-Book" : hasDigital ? "Digital" : "Physical";
    const metaRight = isNewArrival && book.created_at
      ? formatDate(book.created_at)
      : `${escapeHtml(book.pub_year || "—")} · ${escapeHtml(book.language || "EN")}`;

    return `
      <article data-open-book="${escapeHtml(book.id)}" class="book-card bg-white border border-slate-200 border-t-4 border-t-[#10243A] hover:border-t-[#D4A72C] hover:border-gold-400/70 hover:-translate-y-1.5 hover:scale-[1.015] hover:shadow-xl active:scale-[0.985] rounded-2xl overflow-hidden flex flex-col cursor-pointer h-full shadow-sm transition-all duration-200">
        <div class="aspect-[3/4] w-full book-jacket relative bg-navy-900 overflow-hidden">
          ${coverHtml}
          ${isNewArrival ? `<span class="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold uppercase tracking-wide shadow-sm bg-gold-500 text-navy-950">${escapeHtml(i18n.t("badge_new_arrival"))}</span>` : ""}
          <div class="absolute top-2 right-2 z-10">${statusBadge}</div>
        </div>
        <div class="p-2.5 sm:p-3.5 flex-1 flex flex-col">
          <div class="flex items-center justify-between gap-1.5">
            <span class="text-[9px] sm:text-[10px] font-bold text-gold-600 uppercase tracking-wide truncate">${escapeHtml(book.category || "General")}</span>
            <span class="hidden sm:inline text-[10px] font-semibold text-[#64748B] shrink-0">${typeLabel}</span>
          </div>
          <h3 class="font-bold text-[13px] sm:text-[14px] text-navy-900 mt-1 line-clamp-2 leading-snug">${escapeHtml(displayTitle)}</h3>
          <p class="text-[11px] text-[#64748B] mt-0.5 truncate">${escapeHtml(book.author || "Unknown Author")}</p>
          <div class="mt-auto pt-2.5 flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] text-[#64748B] border-t border-slate-100">
            <span class="truncate">${metaRight}</span>
            <span class="px-2 sm:px-2.5 py-1 rounded-md bg-navy-900 hover:bg-navy-800 text-white text-[10px] font-semibold transition shrink-0">${i18n.t("btn_details")}</span>
          </div>
        </div>
      </article>
    `;
  }

  function renderDigitalCard(d) {
    const level = String(d.access_level || "Public").trim();
    const levelLow = level.toLowerCase();
    const isPublic = levelLow === "public";
    const isFaculty = levelLow === "faculty";
    const isStaffOnly = isFaculty;
    const canAccess = api.canAccessDigital ? api.canAccessDigital(d) : isPublic;

    let actionBtn = "";
    if (canAccess) {
      actionBtn = `<button type="button" data-read-digital="${escapeHtml(d.id)}" class="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition whitespace-nowrap">${i18n.t("btn_read")}</button>`;
    } else if (!api.isAuthenticated()) {
      actionBtn = `<button type="button" data-prompt-login class="px-3 py-1.5 rounded-lg bg-gold-100 text-navy-900 border border-gold-500/40 text-xs font-semibold transition whitespace-nowrap">Sign in to Read</button>`;
    } else if (isFaculty) {
      actionBtn = `<span class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold whitespace-nowrap">Faculty Only</span>`;
    } else {
      actionBtn = `<button type="button" data-prompt-login class="px-3 py-1.5 rounded-lg bg-gold-100 text-navy-900 border border-gold-500/40 text-xs font-semibold transition whitespace-nowrap">Sign in to Read</button>`;
    }

    const linkedBook = d.book_id ? allBooks.find((b) => b.id === d.book_id) : null;
    const rawCover = d.cover_url || linkedBook?.cover_url || "";
    const digCoverHtml = renderCoverWithFallback(rawCover, d.title, linkedBook?.author || d.category || "", true);

    const authorLabel = linkedBook?.author || "";
    return `
      <article class="ebook-card bg-white border border-slate-200 border-l-4 border-l-[#10243A] hover:border-l-[#D4A72C] hover:-translate-y-1.5 hover:scale-[1.015] hover:shadow-xl active:scale-[0.985] rounded-2xl p-4 sm:p-5 flex flex-col justify-between shadow-sm transition-all duration-200">
        <div class="flex gap-4">
          <div class="w-24 sm:w-28 aspect-[2/3] book-jacket rounded-xl overflow-hidden bg-navy-900 shrink-0 shadow-md">
            ${digCoverHtml}
          </div>
          <div class="min-w-0 flex-1 flex flex-col">
            <div class="flex flex-wrap items-center justify-between gap-1.5 mb-2">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isPublic ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : isStaffOnly ? "bg-rose-50 text-rose-700 border border-rose-200" : "badge-gold"}">${escapeHtml(level)}</span>
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-navy-50 text-navy-900 text-[10px] font-bold uppercase border border-navy-100">
                <i data-lucide="file-text" class="w-3 h-3 text-gold-600"></i>${escapeHtml(d.file_format || "PDF")}
              </span>
            </div>
            <h3 class="font-display font-bold text-navy-900 text-base leading-snug line-clamp-2">${escapeHtml(d.title)}</h3>
            ${authorLabel ? `<p class="text-[11px] font-medium text-[#64748B] mt-0.5 truncate">${escapeHtml(authorLabel)}</p>` : ""}
            <p class="text-xs text-[#64748B] mt-1.5 line-clamp-3 leading-relaxed">${escapeHtml(d.description || d.category || "Digital academic resource.")}</p>
          </div>
        </div>
        <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <span class="text-[11px] font-semibold text-[#64748B] truncate">${escapeHtml(d.category || "E-Book")}</span>
          ${actionBtn}
        </div>
      </article>
    `;
  }

  function wireBookAndDigitalButtons(scope) {
    scope.querySelectorAll("[data-open-book]").forEach((btn) => btn.addEventListener("click", () => openBookDetail(btn.dataset.openBook)));
    scope.querySelectorAll("[data-read-digital]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = allDigital.find((x) => x.id === btn.dataset.readDigital);
        if (res) window.LMSPdfReader.open(res);
      });
    });
    scope.querySelectorAll("[data-prompt-login]").forEach((btn) => {
      btn.addEventListener("click", () => document.getElementById("auth-modal").classList.remove("hidden"));
    });
  }

  function renderHomePreviews() {
    const featured = allBooks.slice(0, 4);
    const featuredIds = new Set(featured.map((b) => String(b.id)));
    const fGrid = document.getElementById("home-featured-grid");
    fGrid.innerHTML = featured.map((b) => renderBookCard(b)).join("") || `<div class="col-span-full text-sm text-[#64748B] bg-white rounded-2xl border border-slate-200 p-8 text-center">No books added yet.</div>`;
    wireBookAndDigitalButtons(fGrid);

    const dGrid = document.getElementById("home-digital-grid");
    dGrid.innerHTML = allDigital.slice(0, 3).map(renderDigitalCard).join("") || `<div class="col-span-full text-sm text-[#64748B] bg-white rounded-2xl border border-slate-200 p-8 text-center">No digital e-books published yet.</div>`;
    wireBookAndDigitalButtons(dGrid);

    const arrGrid = document.getElementById("home-arrivals-grid");
    if (arrGrid) {
      const sorted = [...allBooks].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
      const distinct = sorted.filter((b) => !featuredIds.has(String(b.id)));
      const arrivals = (distinct.length >= 4 ? distinct : sorted).slice(0, 4);
      arrGrid.innerHTML = arrivals.map((b) => renderBookCard(b, { isNewArrival: true })).join("") || `<div class="col-span-full text-sm text-[#64748B] bg-white rounded-2xl border border-slate-200 p-8 text-center">No new arrivals yet.</div>`;
      wireBookAndDigitalButtons(arrGrid);
    }
    window.lucide?.createIcons();
  }


  function renderHomeResearchPreview() {
    const rGrid = document.getElementById("home-research-grid");
    if (!rGrid) return;
    if (!researchCategories.length && !researchLinks.length) {
      rGrid.innerHTML = `<div class="col-span-full text-sm text-[#64748B] bg-[#F8F9FB] rounded-2xl border border-slate-200 p-8 text-center">Curated research databases and journals will appear here as staff add them in Admin Center.</div>`;
      return;
    }
    const items = researchLinks.slice(0, 6);
    if (items.length) {
      rGrid.innerHTML = items.map((l) => {
        const href = safeUrl(l.url) || "#";
        return `
          <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="group p-5 rounded-2xl bg-[#F8F9FB] border border-slate-200 hover:bg-white hover:border-gold-500 hover:shadow-md transition flex flex-col justify-between gap-3">
            <div>
              ${l.source_name ? `<div class="text-[10px] font-bold uppercase tracking-wider text-gold-600 mb-1">${escapeHtml(l.source_name)}</div>` : ""}
              <h3 class="font-display font-bold text-navy-900 group-hover:text-gold-600 text-base leading-snug">${escapeHtml(l.title)} ↗</h3>
              ${l.description ? `<p class="text-xs text-[#64748B] mt-1.5 line-clamp-2">${escapeHtml(l.description)}</p>` : ""}
            </div>
            <div class="text-[11px] font-semibold text-navy-700 group-hover:text-gold-600">Open Resource →</div>
          </a>`;
      }).join("");
      return;
    }
    rGrid.innerHTML = researchCategories.slice(0, 6).map((c) => `
      <a href="#/research/${encodeURIComponent(c.id)}" class="group p-5 rounded-2xl bg-[#F8F9FB] border border-slate-200 hover:bg-white hover:border-gold-500 hover:shadow-md transition">
        <h3 class="font-display font-bold text-navy-900 group-hover:text-gold-600 text-base">${escapeHtml(c.name)}</h3>
        ${c.description ? `<p class="text-xs text-[#64748B] mt-1.5 line-clamp-2">${escapeHtml(c.description)}</p>` : ""}
        <div class="mt-3 text-[11px] font-semibold text-navy-700">Explore Category →</div>
      </a>`).join("");
  }


  function openJournalAsEbook(journal) {
    if (!journal) return;
    const url = journal.file_url || journal.external_url || "";
    const resourceObj = {
      id: journal.id,
      title: journal.title || "Academic Journal",
      access_level: "Public",
      storage_path: journal.storage_path || null,
      resource_url: url,
      file_format: "PDF",
      _isJournal: true
    };
    journal.read_count = Number(journal.read_count || 0) + 1;
    window.LMSPdfReader.open(resourceObj);
  }

  function renderJournalsSection() {
    const grid = document.getElementById("journals-grid");
    if (!grid) return;
    const q = (document.getElementById("journals-search-input")?.value || "").trim().toLowerCase();
    const filtered = allJournals.filter((j) => {
      if (!q) return true;
      const hay = `${j.title || ""} ${j.authors || ""} ${j.publisher || ""} ${j.category || ""} ${j.volume_issue || ""} ${j.description || ""}`.toLowerCase();
      return hay.includes(q);
    });
    if (!filtered.length) {
      grid.innerHTML = `<div class="col-span-full text-center py-10 text-[#64748B] bg-white rounded-2xl border border-slate-200 text-sm">${allJournals.length ? "No matching journals found." : "No journals published yet. Staff can add journals, upload files, or paste links in Admin Center → Journals."}</div>`;
      return;
    }
    grid.innerHTML = filtered.map((j) => renderJournalCard(j)).join("");
    grid.querySelectorAll("[data-read-journal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const j = allJournals.find((x) => String(x.id) === String(btn.dataset.readJournal));
        if (j) openJournalAsEbook(j);
      });
    });
  }

  function renderCatalog() {
    const q = document.getElementById("explore-search-input").value.trim().toLowerCase();
    const cat = document.getElementById("category-filter").value;
    const lang = document.getElementById("language-filter").value;
    const yr = document.getElementById("year-filter")?.value || "";
    const rType = document.getElementById("type-filter")?.value || "all";
    const banner = document.getElementById("ai-search-banner");

    let filtered = allBooks.filter((b) => {
      if (cat && b.category !== cat) return false;
      if (lang && b.language !== lang) return false;
      if (yr && String(b.pub_year || "") !== yr) return false;
      if (rType === "physical" && !allCopies.some((c) => c.book_id === b.id)) return false;
      if (rType === "digital" && !allDigital.some((d) => d.book_id === b.id)) return false;
      if (aiRankedIds && aiRankedIds.length) return aiRankedIds.includes(String(b.id));
      if (q) {
        const hay = `${b.title || ""} ${b.title_kh || ""} ${b.author || ""} ${b.isbn || ""} ${b.call_number || ""} ${b.keywords || ""} ${b.category || ""} ${b.description || ""}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    if (aiRankedIds && aiRankedIds.length) {
      const orderMap = new Map(aiRankedIds.map((id, idx) => [String(id), idx]));
      filtered.sort((a, b) => (orderMap.get(String(a.id)) ?? 999) - (orderMap.get(String(b.id)) ?? 999));
      if (banner) {
        banner.classList.remove("hidden");
        banner.innerHTML = `<span><strong>AI Search Results:</strong> ${escapeHtml(aiReasonText)} (${filtered.length} match${filtered.length === 1 ? "" : "es"})</span><button type="button" id="clear-ai-btn" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-semibold hover:bg-slate-50 shrink-0">Clear AI</button>`;
        banner.querySelector("#clear-ai-btn")?.addEventListener("click", () => {
          aiRankedIds = null; aiReasonText = "";
          renderCatalog();
        });
      }
    } else if (banner) {
      banner.classList.add("hidden");
      banner.innerHTML = "";
    }

    // Also search digital e-books so unified search covers both books & e-books
    const matchedDigital = allDigital.filter((d) => {
      if (cat && d.category && d.category !== cat) return false;
      if (aiRankedIds && aiRankedIds.length) {
        return d.book_id && aiRankedIds.includes(String(d.book_id));
      }
      if (q) {
        const linkedBook = d.book_id ? allBooks.find((b) => b.id === d.book_id) : null;
        const hay = `${d.title || ""} ${d.category || ""} ${d.description || ""} ${d.access_level || ""} ${linkedBook?.author || ""} ${linkedBook?.title || ""}`.toLowerCase();
        return hay.includes(q);
      }
      return false;
    });

    const grid = document.getElementById("catalog-grid");
    const totalCatPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (catalogPage > totalCatPages) catalogPage = totalCatPages;
    const catSlice = filtered.slice((catalogPage - 1) * PAGE_SIZE, catalogPage * PAGE_SIZE);
    if (filtered.length) {
      grid.innerHTML = catSlice.map((b) => renderBookCard(b)).join("");
    } else if (!matchedDigital.length) {
      grid.innerHTML = `<div class="col-span-full text-center py-10 text-slate-500 bg-slate-50 rounded-xl border border-slate-200 text-sm">No matching books or e-books found. Try clicking <strong>AI Search</strong> for broader recommendations.</div>`;
    } else {
      grid.innerHTML = `<div class="col-span-full text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200 px-4 py-3">No physical catalog titles matched directly — see matching <strong>Digital E-Books</strong> below.</div>`;
    }
    wireBookAndDigitalButtons(grid);
    renderPager("catalog-pagination", catalogPage, totalCatPages, filtered.length, (nextP) => {
      catalogPage = nextP;
      renderCatalog();
      document.getElementById("catalog-grid")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    const digWrap = document.getElementById("catalog-digital-results");
    const digGrid = document.getElementById("catalog-digital-grid");
    const digCount = document.getElementById("catalog-digital-count");
    if (digWrap && digGrid && digCount) {
      if (matchedDigital.length) {
        digWrap.classList.remove("hidden");
        digCount.textContent = String(matchedDigital.length);
        digGrid.innerHTML = matchedDigital.map(renderDigitalCard).join("");
        wireBookAndDigitalButtons(digGrid);
      } else {
        digWrap.classList.add("hidden");
        digGrid.innerHTML = "";
      }
    }
  }

  async function runAiSearch(rawQuery) {
    const q = (rawQuery || "").trim();
    if (!q) { showToast("Enter a topic, question, or book idea for AI Search.", "warning"); return; }
    if (window.LMSFederatedSearch?.isSafeQuery && !window.LMSFederatedSearch.isSafeQuery(q)) {
      aiRankedIds = [];
      aiReasonText = "";
      const b = document.getElementById("ai-search-banner");
      const r = document.getElementById("federated-results-section");
      if (b) {
        b.dataset.fedActive = "1";
        b.className = "mb-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center justify-between gap-3";
        b.innerHTML = `<span><strong>Ethical Safety Filter:</strong> Explicit adult, sexual, or harmful searches are blocked.</span>`;
      }
      if (r) { r.classList.add("hidden"); r.innerHTML = ""; }
      const grid = document.getElementById("catalog-grid");
      if (grid) grid.innerHTML = `<div class="col-span-full text-center py-10 text-rose-700 bg-rose-50/50 rounded-xl border border-rose-200 text-sm">This search was blocked by our ethical content filter.</div>`;
      return;
    }

    const banner = document.getElementById("ai-search-banner");
    if (banner) {
      banner.classList.remove("hidden");
      banner.innerHTML = `<span class="inline-flex items-center gap-2"><i data-lucide="sparkles" class="w-4 h-4 text-gold-600 animate-pulse"></i> Searching catalog with AI for "<strong>${escapeHtml(q)}</strong>"...</span>`;
      window.lucide?.createIcons();
    }

    // Smart local fuzzy fallback scorer
    const localScore = () => {
      const STOP = new Set(["and","or","the","in","on","of","for","to","a","an","with","by","at","from","is","are","was","were","be","about","how","what","why","when","where","between","into","that","this","these","those","as","it","its","their","your","our"]);
      const rawTokens = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);
      const tokens = rawTokens.filter((t) => !STOP.has(t));
      const useTokens = tokens.length ? tokens : rawTokens;
      const phrase = useTokens.join(" ");
      const scored = allBooks
        .map((b) => {
          const titleHay = `${b.title || ""} ${b.title_kh || ""}`.toLowerCase();
          const metaHay = `${b.author || ""} ${b.category || ""} ${b.keywords || ""} ${b.language || ""}`.toLowerCase();
          const descHay = `${b.description || ""}`.toLowerCase();
          const fullHay = `${titleHay} ${metaHay} ${descHay}`;
          let score = 0;
          let matchedCount = 0;
          if (phrase && titleHay.includes(phrase)) score += 40;
          else if (phrase && fullHay.includes(phrase)) score += 22;
          useTokens.forEach((tok) => {
            let hit = false;
            if (titleHay.includes(tok)) { score += 14; hit = true; }
            else if (metaHay.includes(tok)) { score += 8; hit = true; }
            else if (descHay.includes(tok)) { score += 3; hit = true; }
            if (hit) matchedCount += 1;
          });
          if (useTokens.length > 1 && matchedCount === useTokens.length) score += 20;
          return { id: String(b.id), score, matchedCount };
        })
        .filter((x) => x.score > 0);

      // Prefer exact multi-keyword matches if enough exist; otherwise keep strong matches
      const strong = useTokens.length > 1 ? scored.filter((x) => x.matchedCount === useTokens.length) : scored;
      const finalList = strong.length >= 1 ? strong : scored;
      return finalList
        .sort((a, b) => b.score - a.score)
        .map((x) => x.id);
    };

    const apiKey = (localStorage.getItem("dal_gemini_api_key") || "").trim();
    const localHits = localScore();
    const fedResultsEl = document.getElementById("federated-results-section");
    if (banner) banner.dataset.fedActive = "1";
    const fedPromise = window.LMSFederatedSearch
      ? window.LMSFederatedSearch.run(q, localHits.length, { bannerEl: banner, resultsEl: fedResultsEl })
      : null;

    if (!apiKey) {
      aiRankedIds = localHits;
      aiReasonText = `Smart keyword match for "${q}"`;
      renderCatalog();
      if (fedPromise) await fedPromise;
      return;
    }

    const catalogCompact = allBooks.slice(0, 150).map((b) => ({
      id: String(b.id),
      title: b.title,
      author: b.author || "",
      category: b.category || "",
      keywords: b.keywords || "",
      lang: b.language || ""
    }));
    const prompt = `You are a library catalog search assistant. Given the user's query: "${q}", return ONLY a valid JSON object with keys: "ids" (array of up to 12 matching book "id" strings ordered by best relevance) and "summary" (one short sentence explaining the matches). Catalog:\n${JSON.stringify(catalogCompact)}`;

    const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
    let parsed = null;
    for (const model of models) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
        });
        if (!res.ok) continue;
        const json = await res.json();
        const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const m = txt.match(/\{[\s\S]*\}/);
        if (m) {
          parsed = JSON.parse(m[0]);
          break;
        }
      } catch {
        // try next fallback model
      }
    }

    if (parsed && Array.isArray(parsed.ids) && parsed.ids.length) {
      aiRankedIds = parsed.ids.map(String);
      aiReasonText = parsed.summary || `AI-ranked matches for "${q}"`;
    } else {
      aiRankedIds = localScore();
      aiReasonText = `Smart match for "${q}"`;
    }
    renderCatalog();
  }

  function renderPhysicalSection(query = "") {
    const q = String(query || "").trim().toLowerCase();
    const physicalBooks = allBooks.filter((b) => {
      if (!allCopies.some((c) => c.book_id === b.id)) return false;
      if (!q) return true;
      const hay = `${b.title || ""} ${b.title_kh || ""} ${b.author || ""} ${b.isbn || ""} ${b.category || ""} ${b.keywords || ""}`.toLowerCase();
      return hay.includes(q);
    });
    const el = document.getElementById("physical-grid");
    el.innerHTML = physicalBooks.map((b) => renderBookCard(b)).join("") || `<div class="col-span-full text-sm text-slate-500">No matching physical books found.</div>`;
    wireBookAndDigitalButtons(el);
  }

  function renderJournalCard(j) {
    const hasFile = Boolean(j.storage_path || safeUrl(j.file_url) || safeUrl(j.external_url));
    const coverHtml = renderCoverWithFallback(j.cover_url, j.title, j.authors || j.publisher || "", true);
    return `
      <article class="ebook-card bg-white border border-slate-200 border-l-4 border-l-[#10243A] hover:border-l-[#D4A72C] hover:-translate-y-1.5 hover:scale-[1.015] hover:shadow-xl active:scale-[0.985] rounded-2xl p-4 sm:p-5 flex flex-col justify-between shadow-sm transition-all duration-200">
        <div class="flex gap-4">
          <div class="w-24 sm:w-28 aspect-[2/3] book-jacket rounded-xl overflow-hidden bg-navy-900 shrink-0 shadow-md">
            ${coverHtml}
          </div>
          <div class="min-w-0 flex-1 flex flex-col">
            <div class="flex flex-wrap items-center justify-between gap-1.5 mb-2">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-gold-100 text-gold-600 border border-gold-200">Journal</span>
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-navy-50 text-navy-900 text-[10px] font-bold uppercase border border-navy-100">
                <i data-lucide="file-text" class="w-3 h-3 text-gold-600"></i>${escapeHtml([j.pub_year, j.volume_issue].filter(Boolean).join(" · ") || "PDF")}
              </span>
            </div>
            <h3 class="font-display font-bold text-navy-900 text-base leading-snug line-clamp-2">${escapeHtml(j.title)}</h3>
            ${j.authors ? `<p class="text-[11px] font-medium text-[#172B40] mt-0.5 truncate">${escapeHtml(j.authors)}</p>` : ""}
            ${j.publisher ? `<p class="text-[11px] text-[#64748B] mt-0.5 truncate">${escapeHtml(j.publisher)}</p>` : ""}
            ${j.description ? `<p class="text-xs text-[#64748B] mt-1.5 line-clamp-3 leading-relaxed">${escapeHtml(j.description)}</p>` : ""}
          </div>
        </div>
        <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <span class="text-[11px] font-semibold text-[#64748B] truncate">${escapeHtml(j.category || "Journal")}</span>
          ${hasFile
            ? `<button type="button" data-read-journal="${escapeHtml(j.id)}" class="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition whitespace-nowrap">${i18n.t("btn_read")}</button>`
            : `<span class="text-[11px] text-slate-400">No file attached</span>`}
        </div>
      </article>`;
  }

  function renderDigitalSection() {
    if (activeDigitalTab !== "journals") activeDigitalTab = "ebooks";
    const q = (document.getElementById("digital-search-input")?.value || "").trim().toLowerCase();
    const matchedEbooks = allDigital.filter((d) => {
      if (!q) return true;
      const linkedBook = d.book_id ? allBooks.find((b) => b.id === d.book_id) : null;
      const hay = `${d.title || ""} ${d.category || ""} ${d.description || ""} ${d.access_level || ""} ${linkedBook?.author || ""} ${linkedBook?.title || ""}`.toLowerCase();
      return hay.includes(q);
    });
    const matchedJournals = allJournals.filter((j) => {
      if (!q) return true;
      const hay = `${j.title || ""} ${j.authors || ""} ${j.publisher || ""} ${j.category || ""} ${j.volume_issue || ""} ${j.description || ""}`.toLowerCase();
      return hay.includes(q);
    });

    const cEb = document.getElementById("dig-tab-count-ebooks");
    const cJr = document.getElementById("dig-tab-count-journals");
    if (cEb) cEb.textContent = `(${matchedEbooks.length})`;
    if (cJr) cJr.textContent = `(${matchedJournals.length})`;

    const items = activeDigitalTab === "journals"
      ? matchedJournals.map((item) => ({ kind: "journal", item }))
      : matchedEbooks.map((item) => ({ kind: "ebook", item }));

    const totalDigPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    if (digitalPage > totalDigPages) digitalPage = totalDigPages;
    const digSlice = items.slice((digitalPage - 1) * PAGE_SIZE, digitalPage * PAGE_SIZE);
    const el = document.getElementById("digital-grid");
    if (el) {
      el.innerHTML = digSlice.map((entry) => entry.kind === "journal" ? renderJournalCard(entry.item) : renderDigitalCard(entry.item)).join("")
        || `<div class="col-span-full text-center py-10 text-sm text-[#64748B] bg-white rounded-2xl border border-slate-200">${activeDigitalTab === "journals" ? (q ? "No matching journals found." : "No journals published yet.") : (q ? "No matching digital e-books found." : "No digital e-books added yet.")}</div>`;
      if (activeDigitalTab === "journals") {
        el.querySelectorAll("[data-read-journal]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const j = allJournals.find((x) => String(x.id) === String(btn.dataset.readJournal));
            if (j) openJournalAsEbook(j);
          });
        });
      } else {
        wireBookAndDigitalButtons(el);
      }
    }
    renderPaginationBar("digital-pagination", digitalPage, totalDigPages, items.length, (p) => {
      digitalPage = p;
      renderDigitalSection();
      document.getElementById("view-digital")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    window.lucide?.createIcons();
  }

  function renderPaginationBar(containerId, page, totalPages, totalItems, onPage) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (totalPages <= 1) {
      el.innerHTML = totalItems ? `<span class="text-xs text-[#64748B]">Showing all ${totalItems} items</span>` : "";
      return;
    }
    el.innerHTML = `
      <button type="button" data-page-prev class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B40] disabled:opacity-40" ${page <= 1 ? "disabled" : ""}>← Prev</button>
      <span class="text-xs font-semibold text-[#172B40] px-2">Page ${page} of ${totalPages} <span class="text-[#64748B] font-normal">(${totalItems} total)</span></span>
      <button type="button" data-page-next class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B40] disabled:opacity-40" ${page >= totalPages ? "disabled" : ""}>Next →</button>
    `;
    el.querySelector("[data-page-prev]")?.addEventListener("click", () => { if (page > 1) onPage(page - 1); });
    el.querySelector("[data-page-next]")?.addEventListener("click", () => { if (page < totalPages) onPage(page + 1); });
  }

  function renderCategoriesAndAuthors() {
    const catCounts = {};
    const authCounts = {};
    allBooks.forEach((b) => {
      if (b.category) catCounts[b.category] = (catCounts[b.category] || 0) + 1;
      if (b.author) authCounts[b.author] = (authCounts[b.author] || 0) + 1;
    });

    const catEl = document.getElementById("categories-list");
    catEl.innerHTML = Object.entries(catCounts).sort((a, b) => b[1] - a[1]).map(([cat, count]) => `
      <button type="button" data-pick-cat="${escapeHtml(cat)}" class="p-5 rounded-2xl bg-white border border-slate-200 hover:border-gold-500 hover:shadow-md text-left transition">
        <div class="font-bold text-navy-900 text-sm">${escapeHtml(cat)}</div>
        <div class="text-xs text-slate-500 mt-1">${count} title${count > 1 ? "s" : ""} →</div>
      </button>
    `).join("") || `<span class="text-sm text-slate-500">Categories will appear as books are added.</span>`;
    catEl.querySelectorAll("[data-pick-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("category-filter").value = btn.dataset.pickCat;
        renderCatalog();
        navigate("explore");
      });
    });

  }

  function openBookDetail(bookId) {
    window.location.hash = `#/book/${encodeURIComponent(bookId)}`;
  }

  function renderBookDetailPage(bookId) {
    const body = document.getElementById("book-detail-page-body");
    if (!body) return;
    const book = allBooks.find((b) => String(b.id) === String(bookId));
    if (!book) {
      body.innerHTML = `<div class="p-8 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-3">
        <h2 class="font-display text-xl font-bold text-navy-900">Book Not Found</h2>
        <p class="text-sm text-slate-600">This title may have been archived or removed.</p>
        <a href="#/explore" data-route="explore" class="inline-block px-5 py-2.5 rounded-xl bg-navy-900 text-white text-xs font-bold">Browse Full Catalog</a>
      </div>`;
      return;
    }

    const copies = allCopies.filter((c) => c.book_id === book.id);
    const availableCount = copies.filter((c) => String(c.status || "").toLowerCase() === "available").length;
    const linkedDigital = allDigital.filter((d) => d.book_id === book.id);
    const displayTitle = i18n.getLang() === "kh" && book.title_kh ? book.title_kh : book.title;

    // Similar & Recommended Books matched by category, author, and language
    const similar = allBooks
      .filter((b) => b.id !== book.id)
      .map((b) => {
        let score = 0;
        if (book.category && b.category === book.category) score += 4;
        if (book.author && b.author && b.author.toLowerCase() === book.author.toLowerCase()) score += 5;
        if (book.language && b.language === book.language) score += 2;
        return { book: b, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((x) => x.book);

    body.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-10">
        <div class="grid md:grid-cols-12 gap-8 items-start">
          <div class="md:col-span-4 lg:col-span-3">
            <div class="aspect-[2/3] book-jacket rounded-2xl overflow-hidden shadow-lg bg-navy-900">
              ${renderCoverWithFallback(book.cover_url, displayTitle, book.author, linkedDigital.length > 0 && copies.length === 0, "w-full h-full object-cover object-top", true)}
            </div>
            <div class="mt-4 flex flex-col gap-2">
              <button type="button" id="btn-reserve-copy" class="w-full py-2.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold shadow-sm transition">${i18n.t("btn_reserve")}</button>
              <button type="button" id="btn-save-reading-list" class="w-full py-2.5 rounded-xl border border-gold-500 text-navy-900 hover:bg-gold-100/70 text-xs font-bold transition">Save to Reading List</button>
            </div>
          </div>

          <div class="md:col-span-8 lg:col-span-9 space-y-5">
            <div>
              <div class="flex flex-wrap items-center gap-2 mb-2">
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gold-100 text-gold-700 uppercase tracking-wide">${escapeHtml(book.category || "General")}</span>
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${availableCount > 0 ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : linkedDigital.length ? "bg-gold-500 text-navy-950" : "bg-slate-100 text-slate-700"}">
                  ${availableCount > 0 ? `${availableCount} Physical Available` : linkedDigital.length ? "Digital E-Book Ready" : "Cataloged"}
                </span>
              </div>
              <h1 class="font-display text-2xl sm:text-4xl font-bold text-navy-900 leading-tight">${escapeHtml(book.title)}</h1>
              ${book.title_kh ? `<div class="text-lg font-semibold text-slate-600 mt-1">${escapeHtml(book.title_kh)}</div>` : ""}
              <p class="text-sm font-medium text-navy-800 mt-2">By ${escapeHtml(book.author || "Unknown Author")}</p>
            </div>

            <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(book.description || "No description provided for this title yet.")}</p>

            <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div><span class="text-slate-400 block">ISBN</span><span class="font-mono font-semibold text-navy-900">${escapeHtml(book.isbn || "—")}</span></div>
              <div><span class="text-slate-400 block">Call Number</span><span class="font-mono font-semibold text-navy-900">${escapeHtml(book.call_number || "—")}</span></div>
              <div><span class="text-slate-400 block">Book ID</span><span class="font-mono font-semibold text-navy-900">${escapeHtml(book.book_code || "—")}</span></div>
              <div><span class="text-slate-400 block">Publisher</span><span class="font-semibold text-navy-900">${escapeHtml(book.publisher || "—")}</span></div>
              <div><span class="text-slate-400 block">Publication Year</span><span class="font-semibold text-navy-900">${escapeHtml(book.pub_year || "—")}</span></div>
              <div><span class="text-slate-400 block">Language</span><span class="font-semibold text-navy-900">${escapeHtml(book.language || "—")}</span></div>
              <div><span class="text-slate-400 block">Shelf Location</span><span class="font-semibold text-navy-900">${escapeHtml(book.shelf_location || "—")}</span></div>
              ${book.keywords ? `<div class="sm:col-span-2"><span class="text-slate-400 block">Keywords</span><span class="font-semibold text-navy-900">${escapeHtml(book.keywords)}</span></div>` : ""}
            </div>

            ${linkedDigital.length ? `
              <div class="space-y-2 pt-2">
                <h3 class="font-display font-bold text-navy-900 text-base">Digital Versions (${linkedDigital.length})</h3>
                ${linkedDigital.map((d) => `
                  <div class="flex flex-wrap items-center justify-between gap-2 p-3.5 bg-navy-50 rounded-xl border border-navy-100 text-xs">
                    <div>
                      <strong class="text-navy-900">${escapeHtml(d.title)}</strong>
                      <span class="ml-2 px-2 py-0.5 rounded-full bg-white text-slate-600 text-[10px] font-semibold">${escapeHtml(d.access_level || "Public")}</span>
                    </div>
                    <button type="button" data-read-detail="${escapeHtml(d.id)}" class="px-4 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold">Read Online</button>
                  </div>
                `).join("")}
              </div>
            ` : ""}

            <div class="space-y-2 pt-2">
              <h3 class="font-display font-bold text-navy-900 text-base">Physical Copies (${copies.length})</h3>
              ${copies.length ? `<div class="overflow-x-auto"><table class="w-full text-xs border border-slate-200 rounded-xl overflow-hidden">
                <thead class="bg-slate-100 text-slate-700"><tr><th class="p-2.5 text-left">Accession No</th><th class="p-2.5 text-left">Barcode</th><th class="p-2.5 text-left">Shelf Location</th><th class="p-2.5 text-left">Status</th></tr></thead>
                <tbody>${copies.map((c) => `<tr class="border-t border-slate-100"><td class="p-2.5 font-mono">${escapeHtml(c.accession_no)}</td><td class="p-2.5 font-mono">${escapeHtml(c.barcode)}</td><td class="p-2.5">${escapeHtml(c.location || book.shelf_location || "—")}</td><td class="p-2.5 font-semibold ${String(c.status).toLowerCase() === "available" ? "text-emerald-700" : "text-amber-700"}">${escapeHtml(c.status)}</td></tr>`).join("")}</tbody>
              </table></div>` : `<p class="text-xs text-slate-500">No physical copies registered for this title.</p>`}
            </div>
          </div>
        </div>
      </div>

      ${similar.length ? `
        <section>
          <div class="gold-rule mb-2.5"></div>
          <h2 class="font-display text-2xl font-bold text-navy-900 mb-6">Similar &amp; Recommended Books</h2>
          <div id="similar-books-grid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            ${similar.map((b) => renderBookCard(b)).join("")}
          </div>
        </section>
      ` : ""}
    `;

    body.querySelector("#btn-reserve-copy")?.addEventListener("click", () => reserveBook(book.id));
    body.querySelector("#btn-save-reading-list")?.addEventListener("click", () => saveToReadingList(book.id));
    body.querySelectorAll("[data-read-detail]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = allDigital.find((d) => d.id === btn.dataset.readDetail);
        if (res) window.LMSPdfReader.open(res);
      });
    });
    const simGrid = body.querySelector("#similar-books-grid");
    if (simGrid) wireBookAndDigitalButtons(simGrid);
  }

  async function reserveBook(bookId) {
    if (!api.isAuthenticated() || !api.getMember()) {
      document.getElementById("auth-modal").classList.remove("hidden");
      showToast("Please sign in with an active member account to reserve a book.", "warning");
      return;
    }
    const sb = api.getClient();
    const memberId = api.getMember().id;
    try {
      if (api.isMemberIdSession && api.isMemberIdSession()) {
        const tok = api.getMemberToken ? api.getMemberToken() : null;
        if (!tok) throw new Error("Your session expired. Please sign in again.");
        const { data: rpcRes, error: rpcErr } = await sb.rpc("create_member_reservation", {
          p_token: tok,
          p_book_id: bookId
        });
        if (rpcErr) {
          throw new Error(rpcErr.message.includes("create_member_reservation")
            ? "Reservation setup needed: run sql/007_v12_member_portal_and_reservations.sql in Supabase."
            : rpcErr.message);
        }
        if (!rpcRes?.ok) {
          throw new Error(rpcRes?.error || "Could not submit reservation.");
        }
      } else {
        const { error } = await sb.from("reservations").insert({
          member_id: memberId,
          book_id: bookId,
          request_date: new Date().toISOString().slice(0, 10),
          status: "Pending"
        });
        if (error) throw error;
      }
      showToast("Reservation submitted! Now visible to Admin under Books on Hold.", "success");
    } catch (err) {
      showToast(err.message || "Reservation failed.", "error");
    }
  }

  async function saveToReadingList(bookId) {
    if (!api.isAuthenticated()) {
      document.getElementById("auth-modal").classList.remove("hidden");
      return;
    }
    const sessionUserId = api.getSession()?.user?.id || null;
    if (!sessionUserId && api.getMember()?.id) {
      const key = `dal_member_reading_list_${api.getMember().id}`;
      const list = JSON.parse(localStorage.getItem(key) || "[]");
      if (!list.includes(String(bookId))) {
        list.push(String(bookId));
        localStorage.setItem(key, JSON.stringify(list));
      }
      showToast("Saved to your reading list.", "success");
      return;
    }
    try {
      const { error } = await api.getClient().from("reading_lists").upsert({
        user_id: sessionUserId,
        book_id: bookId,
        list_name: "My Reading List"
      }, { onConflict: "user_id,book_id,list_name" });
      if (error) throw error;
      showToast("Saved to your reading list.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  /**
   * FULL DEDICATED MEMBER PROFILE & COMPLETE HISTORY PAGE (#/my-library)
   */
  async function renderMemberPortalPage() {
    if (!api.isAuthenticated()) return;
    const body = document.getElementById("portal-body");
    const profile = api.getProfile();
    const member = api.getMember();
    const portalSubEl = document.getElementById("portal-subtitle");
      if (portalSubEl) portalSubEl.textContent = `${profile?.full_name || profile?.email} · ${profile?.role || "Member"}`;
    body.innerHTML = `<div class="text-sm text-slate-500 py-8">Loading your full profile and library history...</div>`;

    const sb = api.getClient();
    const userId = api.getSession()?.user?.id || null;
    const memberId = member?.id || null;

    let txns = [], resvs = [], renewals = [], fines = [], progs = [], savedList = [];
    try {
      if (!userId && memberId) {
        const tok = api.getMemberToken ? api.getMemberToken() : null;
        const { data: rpcRes, error: rpcErr } = tok ? await sb.rpc("get_member_portal_data", { p_token: tok }) : { data: null, error: { message: "No session token" } };
        if (!rpcErr && rpcRes?.ok) {
          txns = rpcRes.txns || [];
          resvs = rpcRes.reservations || [];
          renewals = rpcRes.renewals || [];
          fines = rpcRes.fines || [];
        } else {
          // Graceful fallback if RPC not yet installed
          const [tR, rR, nR, fR] = await Promise.all([
            sb.from("borrowing_transactions").select("*").eq("member_id", memberId).order("created_at", { ascending: false }),
            sb.from("reservations").select("*").eq("member_id", memberId).order("created_at", { ascending: false }),
            sb.from("renewals").select("*").eq("member_id", memberId).order("created_at", { ascending: false }),
            sb.from("fines").select("*").eq("member_id", memberId).order("created_at", { ascending: false })
          ]);
          txns = tR.data || [];
          resvs = rR.data || [];
          renewals = nR.data || [];
          fines = fR.data || [];
        }
        const localIds = JSON.parse(localStorage.getItem(`dal_member_reading_list_${memberId}`) || "[]");
        savedList = localIds.map((bid) => ({ book_id: bid }));
      } else {
        const [txnsRes, resvRes, renRes, finesRes, progRes, listRes] = await Promise.all([
          memberId ? sb.from("borrowing_transactions").select("*").eq("member_id", memberId).order("created_at", { ascending: false }) : { data: [] },
          memberId ? sb.from("reservations").select("*").eq("member_id", memberId).order("created_at", { ascending: false }) : { data: [] },
          memberId ? sb.from("renewals").select("*").eq("member_id", memberId).order("created_at", { ascending: false }) : { data: [] },
          memberId ? sb.from("fines").select("*").eq("member_id", memberId).order("created_at", { ascending: false }) : { data: [] },
          userId ? sb.from("reading_progress").select("*").eq("user_id", userId).order("updated_at", { ascending: false }) : { data: [] },
          userId ? sb.from("reading_lists").select("*").eq("user_id", userId).order("created_at", { ascending: false }) : { data: [] }
        ]);
        txns = txnsRes.data || [];
        resvs = resvRes.data || [];
        renewals = renRes.data || [];
        fines = finesRes.data || [];
        progs = progRes.data || [];
        savedList = listRes.data || [];
      }
    } catch (err) {
      console.error("Portal load error:", err);
      showToast("Some history could not load: " + (err.message || "Unknown error"), "warning");
    }

    const activeLoans = txns.filter((t) => String(t.status).toLowerCase() === "borrowed").length;
    const returnedLoans = txns.filter((t) => String(t.status).toLowerCase() === "returned").length;
    const unpaidTotal = fines.filter((f) => String(f.status).toLowerCase() !== "paid")
      .reduce((s, f) => s + Number(f.amount_usd || 0) - Number(f.paid_usd || 0), 0);

    body.innerHTML = `
      <!-- Profile + Printable Digital Member Card -->
      <div class="grid lg:grid-cols-12 gap-6">
        <div class="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 class="font-display font-bold text-lg text-navy-900 mb-4">Member Profile Information</h2>
          <div class="grid sm:grid-cols-2 gap-4 text-sm">
            <div><div class="text-xs text-slate-500">Full Name (English)</div><div class="font-semibold text-navy-900">${escapeHtml(member?.name_en || profile?.full_name || "—")}</div></div>
            <div><div class="text-xs text-slate-500">Full Name (Khmer)</div><div class="font-semibold text-navy-900">${escapeHtml(member?.name_kh || "—")}</div></div>
            <div><div class="text-xs text-slate-500">Email Address</div><div class="font-medium">${escapeHtml(member?.email || profile?.email || "—")}</div></div>
            <div><div class="text-xs text-slate-500">Phone</div><div class="font-medium">${escapeHtml(member?.phone || "—")}</div></div>
            <div><div class="text-xs text-slate-500">Membership Code</div><div class="font-mono font-bold text-navy-900">${escapeHtml(member?.membership_code || "Pending Issue")}</div></div>
            <div><div class="text-xs text-slate-500">Account Role &amp; Status</div><div><span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">${escapeHtml(member?.status || profile?.status || "Active")}</span> <span class="text-xs text-slate-500 ml-1">${escapeHtml(profile?.role || "Member")}</span></div></div>
          </div>
        </div>
        <div class="lg:col-span-5">
          ${member ? `
            <div class="printable-area bg-navy-900 text-white rounded-2xl p-6 shadow-lg flex items-center justify-between gap-4">
              <div class="space-y-1 min-w-0">
                <div class="text-[10px] uppercase tracking-widest text-gold-400 font-bold">Digital Member Card</div>
                <div class="font-display text-lg font-bold truncate">${escapeHtml(member.name_en)}</div>
                <div class="text-xs font-mono text-gold-100">${escapeHtml(member.membership_code)}</div>
                <div class="pt-2 bg-white p-1 rounded inline-block">${generateBarcodeSvg(member.membership_code, 165, 34)}</div>
              </div>
              <div class="bg-white p-2 rounded-xl shrink-0">${generateQrSvg(member.membership_code, 78)}</div>
            </div>
            <button type="button" onclick="window.print()" class="mt-2.5 w-full py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-navy-900 no-print">Print Member Card</button>
            ${api.getMemberToken && api.getMemberToken() ? `
              <details class="mt-2.5 bg-white border border-slate-200 rounded-xl p-3 text-xs no-print">
                <summary class="font-semibold text-navy-900 cursor-pointer select-none">Change My Password</summary>
                <form id="member-change-pw-form" class="mt-3 space-y-2.5">
                  <input type="password" name="current_password" required placeholder="Current password" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
                  <input type="password" name="new_password" required minlength="6" placeholder="New password (min 6 chars)" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
                  <input type="password" name="confirm_password" required minlength="6" placeholder="Confirm new password" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
                  <button type="submit" class="w-full py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold">Update Password</button>
                </form>
              </details>
            ` : ""}
          ` : `<div class="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">Your login is active, but no member card is linked yet. Ask the library desk to issue your Member ID.</div>`}
        </div>
      </div>

      <!-- Member KPI Summary -->
      <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div class="bg-white p-5 rounded-2xl border border-slate-200"><div class="text-xs text-slate-500">Active Loans</div><div class="text-2xl font-extrabold text-navy-900 mt-1">${activeLoans}</div></div>
        <div class="bg-white p-5 rounded-2xl border border-slate-200"><div class="text-xs text-slate-500">Returned Loans</div><div class="text-2xl font-extrabold text-emerald-700 mt-1">${returnedLoans}</div></div>
        <div class="bg-white p-5 rounded-2xl border border-slate-200"><div class="text-xs text-slate-500">Reservations</div><div class="text-2xl font-extrabold text-gold-600 mt-1">${resvs.length}</div></div>
        <div class="bg-white p-5 rounded-2xl border border-slate-200"><div class="text-xs text-slate-500">Unpaid Fines</div><div class="text-2xl font-extrabold text-rose-700 mt-1">${formatCurrency(unpaidTotal, settings?.khr_rate).usd}</div></div>
      </div>

      <!-- Full Borrowing & Loan History Table -->
      <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div class="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 class="font-display font-bold text-navy-900 text-base">Borrowing &amp; Loan History (${txns.length})</h3>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs">
            <thead class="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr><th class="p-3 text-left">Transaction</th><th class="p-3 text-left">Book Title</th><th class="p-3 text-left">Copy Barcode</th><th class="p-3 text-left">Borrowed</th><th class="p-3 text-left">Due Date</th><th class="p-3 text-left">Status</th></tr>
            </thead>
            <tbody>
              ${txns.length ? txns.map((t) => {
                const bk = allBooks.find((b) => b.id === t.book_id);
                const cp = allCopies.find((c) => c.id === t.copy_id);
                const isActive = String(t.status).toLowerCase() === "borrowed";
                return `<tr class="border-t border-slate-100">
                  <td class="p-3 font-mono font-semibold">${escapeHtml(t.txn_code)}</td>
                  <td class="p-3 font-medium text-navy-900">${escapeHtml(bk?.title || "Book")}</td>
                  <td class="p-3 font-mono">${escapeHtml(cp?.barcode || "—")}</td>
                  <td class="p-3">${formatDate(t.created_at)}</td>
                  <td class="p-3">${formatDate(t.due_date)}</td>
                  <td class="p-3"><span class="px-2 py-0.5 rounded-full font-semibold ${isActive ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}">${escapeHtml(t.status)}</span></td>
                </tr>`;
              }).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No borrowing transactions recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Reservations, Renewals & Fines -->
      <div class="grid lg:grid-cols-3 gap-6">
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 class="font-display font-bold text-navy-900 text-sm mb-3">Reservations History (${resvs.length})</h3>
          ${resvs.length ? `<div class="space-y-2">${resvs.map((r) => {
            const bk = allBooks.find((b) => b.id === r.book_id);
            return `<div class="p-3 rounded-xl bg-slate-50 text-xs flex justify-between gap-2"><div><div class="font-semibold text-navy-900">${escapeHtml(bk?.title || "Book")}</div><div class="text-slate-500">${formatDate(r.request_date)}</div></div><span class="font-semibold text-gold-600">${escapeHtml(r.status)}</span></div>`;
          }).join("")}</div>` : `<p class="text-xs text-slate-500">No reservations yet.</p>`}
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 class="font-display font-bold text-navy-900 text-sm mb-3">Renewals History (${renewals.length})</h3>
          ${renewals.length ? `<div class="space-y-2">${renewals.map((r) => `<div class="p-3 rounded-xl bg-slate-50 text-xs flex justify-between"><span>Due: ${formatDate(r.requested_due_date)}</span><span class="font-semibold">${escapeHtml(r.status)}</span></div>`).join("")}</div>` : `<p class="text-xs text-slate-500">No renewal requests yet.</p>`}
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 class="font-display font-bold text-navy-900 text-sm mb-3">Fines &amp; Payments (${fines.length})</h3>
          ${fines.length ? `<div class="space-y-2">${fines.map((f) => `<div class="p-3 rounded-xl bg-slate-50 text-xs flex justify-between"><div><div class="font-semibold">${escapeHtml(f.fine_type || "Fine")}</div><div class="text-slate-500">${formatCurrency(f.amount_usd, settings?.khr_rate).both}</div></div><span class="font-semibold">${escapeHtml(f.status)}</span></div>`).join("")}</div>` : `<p class="text-xs text-slate-500">No fines recorded.</p>`}
        </div>
      </div>

      <!-- Digital Reading History & Saved List -->
      <div class="grid lg:grid-cols-2 gap-6">
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 class="font-display font-bold text-navy-900 text-sm mb-3">Digital Reading History (${progs.length})</h3>
          ${progs.length ? `<div class="space-y-3">${progs.map((p) => {
            const res = allDigital.find((d) => d.id === p.resource_id);
            const pct = Math.min(100, Math.round((Number(p.last_page) / Math.max(1, Number(p.total_pages))) * 100));
            return `<div class="p-3 rounded-xl bg-navy-50 text-xs space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-navy-900 truncate">${escapeHtml(res?.title || "Digital Resource")}</span>
                ${res ? `<button type="button" data-resume-read="${escapeHtml(res.id)}" class="px-2.5 py-1 rounded bg-navy-900 text-white font-semibold shrink-0">Resume</button>` : ""}
              </div>
              <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden"><div class="h-full bg-gold-500" style="width:${pct}%"></div></div>
              <div class="text-[11px] text-slate-500">Page ${Number(p.last_page)} / ${Number(p.total_pages)} (${pct}%) · Updated ${formatDate(p.updated_at)}</div>
            </div>`;
          }).join("")}</div>` : `<p class="text-xs text-slate-500">Open any digital e-book to start tracking progress.</p>`}
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 class="font-display font-bold text-navy-900 text-sm mb-3">Saved Reading List (${savedList.length})</h3>
          ${savedList.length ? `<div class="space-y-2">${savedList.map((item) => {
            const bk = allBooks.find((b) => b.id === item.book_id);
            return `<div class="p-3 rounded-xl bg-slate-50 text-xs flex items-center justify-between">
              <span class="font-semibold text-navy-900">${escapeHtml(bk?.title || "Saved Book")}</span>
              ${bk ? `<button type="button" data-open-book="${escapeHtml(bk.id)}" class="text-navy-900 font-semibold underline">Details</button>` : ""}
            </div>`;
          }).join("")}</div>` : `<p class="text-xs text-slate-500">Save any book from the catalog to keep it here.</p>`}
        </div>
      </div>
    `;

    body.querySelectorAll("[data-resume-read]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = allDigital.find((d) => d.id === btn.dataset.resumeRead);
        if (res) window.LMSPdfReader.open(res);
      });
    });
    const pwForm = body.querySelector("#member-change-pw-form");
    if (pwForm) {
      pwForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(pwForm);
        const curPw = String(fd.get("current_password") || "");
        const newPw = String(fd.get("new_password") || "").trim();
        const confPw = String(fd.get("confirm_password") || "").trim();
        if (newPw.length < 6) { showToast("New password must be at least 6 characters.", "error"); return; }
        if (newPw !== confPw) { showToast("New password and confirmation do not match.", "error"); return; }
        const tok = api.getMemberToken ? api.getMemberToken() : null;
        if (!tok) { showToast("Session expired. Please sign in again.", "error"); return; }
        const { data: res, error } = await api.getClient().rpc("change_member_password", {
          p_token: tok,
          p_current_password: curPw,
          p_new_password: newPw
        });
        if (error || !res?.ok) {
          showToast(res?.error || error?.message || "Could not update password.", "error");
          return;
        }
        pwForm.reset();
        const det = pwForm.closest("details");
        if (det) det.open = false;
        showToast("Password updated successfully! Use your new password next time you sign in.", "success");
      });
    }
    wireBookAndDigitalButtons(body);
  }

  function wireMobileAndScrollUi() {
    const mBtn = document.getElementById("mobile-menu-btn");
    const mMenu = document.getElementById("mobile-menu");
    if (mBtn && mMenu) {
      mBtn.addEventListener("click", () => mMenu.classList.toggle("hidden"));
      mMenu.addEventListener("click", (e) => {
        if (e.target.closest("a")) mMenu.classList.add("hidden");
      });
    }
    const btt = document.getElementById("back-to-top-btn");
    if (btt) {
      window.addEventListener("scroll", () => {
        btt.classList.toggle("hidden", window.scrollY < 400);
      }, { passive: true });
      btt.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    }
  }

  function startLiveClock() {
    const tick = () => {
      const el = document.getElementById("live-datetime");
      if (!el) return;
      const now = new Date();
      const datePart = now.toLocaleDateString("en-GB", {
        weekday: "long", day: "numeric", month: "long", year: "numeric"
      });
      const timePart = now.toLocaleTimeString("en-GB", {
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true
      }).toUpperCase();
      el.textContent = `${datePart} · ${timePart}`;
    };
    tick();
    setInterval(tick, 1000);
  }

  function renderPager(containerId, page, totalPages, totalItems, onChange) {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    if (totalItems <= PAGE_SIZE) { wrap.innerHTML = ""; return; }
    wrap.innerHTML = `
      <button type="button" data-pg="prev" ${page <= 1 ? "disabled" : ""} class="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-navy-900 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed">← Previous</button>
      <span class="text-xs font-semibold text-slate-600">Page ${page} of ${totalPages} (${totalItems} items)</span>
      <button type="button" data-pg="next" ${page >= totalPages ? "disabled" : ""} class="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-navy-900 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed">Next →</button>
    `;
    wrap.querySelector('[data-pg="prev"]')?.addEventListener("click", () => { if (page > 1) onChange(page - 1); });
    wrap.querySelector('[data-pg="next"]')?.addEventListener("click", () => { if (page < totalPages) onChange(page + 1); });
  }

  function renderResearchDropdown() {
    const mWrap = document.getElementById("mobile-research-links");
    if (mWrap) {
      mWrap.innerHTML = researchCategories.map((c) =>
        `<a href="#/research/${encodeURIComponent(c.id)}" class="mobile-nav-link block py-1.5 hover:text-gold-300">• ${escapeHtml(c.name)}</a>`
      ).join("");
    }
    const wrap = document.getElementById("research-dropdown-items");
    if (!wrap) return;
    if (!researchCategories.length) {
      wrap.innerHTML = `<a href="#/research" class="block px-3.5 py-2 text-xs text-slate-600 hover:bg-navy-50 hover:text-navy-900">View Research Portal →</a>`;
    } else {
      wrap.innerHTML =
        `<a href="#/research" class="block px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-navy-50 border-b border-slate-100">All Research Categories</a>` +
        researchCategories.map((c) => `
          <a href="#/research/${encodeURIComponent(c.id)}" class="block px-3.5 py-2 text-xs text-slate-700 hover:bg-navy-50 hover:text-navy-900">
            <div class="font-semibold">${escapeHtml(c.name)}</div>
            ${c.description ? `<div class="text-[11px] text-slate-400 truncate">${escapeHtml(c.description)}</div>` : ""}
          </a>
        `).join("");
    }
    const btn = document.getElementById("research-nav-btn");
    const menu = document.getElementById("research-dropdown-menu");
    if (btn && menu && !btn.dataset.wired) {
      btn.dataset.wired = "1";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        menu.classList.toggle("hidden");
      });
      document.addEventListener("click", (e) => {
        if (!e.target.closest("#research-nav-wrap")) menu.classList.add("hidden");
      });
    }
  }

  function renderResearchPage() {
    const titleEl = document.getElementById("research-page-title");
    const descEl = document.getElementById("research-page-desc");
    const body = document.getElementById("research-links-body");
    const sw = document.getElementById("research-cat-switcher");
    if (!body) return;

    if (sw) {
      sw.innerHTML = `<option value="" class="text-navy-900">All Categories</option>` +
        researchCategories.map((c) => `<option value="${escapeHtml(c.id)}" class="text-navy-900" ${c.id === activeResearchCatId ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("");
      sw.onchange = () => {
        window.location.hash = sw.value ? `#/research/${encodeURIComponent(sw.value)}` : "#/research";
      };
    }

    const activeCat = researchCategories.find((c) => String(c.id) === String(activeResearchCatId));
    if (titleEl) titleEl.textContent = activeCat ? activeCat.name : "Research Resources";
    if (descEl) descEl.textContent = activeCat?.description || "Curated external journals, databases, and academic sources.";

    const catsToShow = activeCat ? [activeCat] : researchCategories;
    if (!catsToShow.length) {
      body.innerHTML = `<div class="p-10 text-center rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-500">No research categories added yet. Staff can add categories and links from <strong>Admin Center → Research Links</strong>.</div>`;
      return;
    }

    body.innerHTML = catsToShow.map((cat) => {
      const links = researchLinks.filter((l) => String(l.category_id) === String(cat.id));
      return `<section class="mb-10">
        <div class="mb-4">
          <h2 class="font-display text-2xl font-bold text-navy-900">${escapeHtml(cat.name)}</h2>
          ${cat.description ? `<p class="text-sm text-slate-600 mt-1">${escapeHtml(cat.description)}</p>` : ""}
        </div>
        ${links.length ? `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">${links.map((l) => {
          const href = safeUrl(l.url) || "#";
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="group p-5 rounded-2xl bg-white border border-slate-200 hover:border-gold-500 hover:shadow-md transition flex flex-col justify-between gap-3">
            <div>
              ${l.source_name ? `<div class="text-[11px] font-bold uppercase tracking-wider text-gold-600 mb-1">${escapeHtml(l.source_name)}</div>` : ""}
              <div class="font-display font-bold text-navy-900 group-hover:text-gold-600 text-base">${escapeHtml(l.title)} ↗</div>
              ${l.description ? `<p class="text-xs text-slate-600 mt-1.5 line-clamp-3">${escapeHtml(l.description)}</p>` : ""}
            </div>
            <div class="text-[11px] font-mono text-slate-400 truncate">${escapeHtml(l.url)}</div>
          </a>`;
        }).join("")}</div>` : `<div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-500">No links in this category yet.</div>`}
      </section>`;
    }).join("");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
