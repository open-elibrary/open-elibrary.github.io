/**
 * Open E-Library — Administrative Control Center Controller
 * Includes safe DOM rendering (no inline onclick XSS), soft-delete Recycle Bin,
 * atomic checkout/return RPCs, PDF Storage uploads, RFC-4180 CSV import/export, and JSON backup.
 */
(() => {
  const { escapeHtml, formatDate, formatCurrency, showToast, parseCsv, exportCsv, downloadFile, generateBarcodeSvg, generateQrSvg, generateAccessionNo } = window.LMSUtils;
  const api = window.LMSApi;

  let activeTab = "dashboard";
  let state = {
    books: [], copies: [], digital: [], members: [], txns: [],
    reservations: [], fines: [], announcements: [], acquisitions: [],
    deleted: [], logs: [], settings: {}
  };
  let charts = [];

  const DEFAULT_ROLE_PERMS = {
    librarian: {
      dashboard: true, catalog: true, copies: true, digital: true,
      circulation: true, members: true, acquisitions: false, announcements: true,
      reports: false, recycle: false, settings: false
    },
    admin: {
      dashboard: true, catalog: true, copies: true, digital: true,
      circulation: true, members: true, acquisitions: true, announcements: true,
      reports: true, recycle: true, settings: false
    }
  };

  function getRolePerms() {
    const saved = state.settings?.role_permissions;
    return {
      librarian: { ...DEFAULT_ROLE_PERMS.librarian, ...(saved?.librarian || {}) },
      admin: { ...DEFAULT_ROLE_PERMS.admin, ...(saved?.admin || {}) }
    };
  }

  function canAccessTab(tab) {
    if (api.isSuperAdmin()) return true;
    if (tab === "permissions") return false;
    const role = (api.getProfile()?.role || "").toLowerCase();
    const perms = getRolePerms();
    if (role === "librarian") return Boolean(perms.librarian[tab]);
    if (role === "admin" || role === "administrator") return Boolean(perms.admin[tab]);
    return false;
  }

  function applySidebarPermissions() {
    document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
      const allowed = canAccessTab(btn.dataset.tab);
      btn.classList.toggle("hidden", !allowed);
    });
  }

  async function init() {
    window.lucide?.createIcons();
    document.getElementById("admin-modal-close").addEventListener("click", closeModal);
    document.getElementById("admin-refresh-btn").addEventListener("click", loadAllData);
    document.getElementById("admin-logout-btn").addEventListener("click", async () => {
      await api.signOut();
      window.location.href = "./index.html";
    });
    document.getElementById("admin-login-form").addEventListener("submit", handleStaffLogin);
    document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    try {
      await api.loadAuthContext();
      if (api.isAuthenticated() && api.isStaff()) {
        enterAdmin();
      } else if (api.isAuthenticated() && !api.isStaff()) {
        document.getElementById("gate-msg").textContent = "Your account does not have Librarian or Administrator permissions.";
      }
    } catch (err) {
      document.getElementById("gate-msg").textContent = `Connection error: ${err.message}`;
    }
  }

  async function handleStaffLogin(e) {
    e.preventDefault();
    try {
      await api.signIn(
        document.getElementById("admin-email").value.trim(),
        document.getElementById("admin-password").value
      );
      if (!api.isStaff()) {
        showToast("Access denied: Staff role required.", "error");
        return;
      }
      enterAdmin();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function enterAdmin() {
    document.getElementById("admin-gate").classList.add("hidden");
    document.getElementById("admin-shell").classList.remove("hidden");
    const p = api.getProfile();
    document.getElementById("staff-badge").textContent = `${p?.full_name || p?.email} (${p?.role})`;
    await loadAllData();
  }

  function applyAdminSubtitle() {
    const subEl = document.getElementById("admin-sidebar-subtitle");
    if (!subEl) return;
    const saved = (state.settings && state.settings.admin_subtitle) ? String(state.settings.admin_subtitle).trim() : "";
    subEl.textContent = saved || "";
    if (api.isSuperAdmin()) {
      subEl.classList.add("cursor-pointer", "hover:underline");
      subEl.title = "Click to edit Admin Center subtitle (Super Admin only)";
      if (!subEl.dataset.editWired) {
        subEl.dataset.editWired = "1";
        subEl.addEventListener("click", async () => {
          if (!api.isSuperAdmin()) return;
          const next = prompt("Edit Admin Center label (Super Admin only):", subEl.textContent.trim());
          if (next === null) return;
          const clean = next.trim() || "";
          const { error } = await api.getClient().from("settings").update({ admin_subtitle: clean }).eq("id", 1);
          if (error) {
            showToast(`Run sql/015_v25_admin_subtitle.sql in Supabase first (${error.message}).`, "error");
            return;
          }
          if (!state.settings) state.settings = { id: 1 };
          state.settings.admin_subtitle = clean;
          subEl.textContent = clean;
          showToast("Admin Center label updated!", "success");
        });
      }
    }
  }

  async function loadAllData() {
    const sb = api.getClient();
    const safeFetch = async (table, orderCol = "created_at") => {
      const PAGE = 1000;
      let all = [];
      for (let from = 0; ; from += PAGE) {
        let q = sb.from(table).select("*");
        if (orderCol) q = q.order(orderCol, { ascending: false });
        const { data, error } = await q.range(from, from + PAGE - 1);
        if (error) return all;
        if (!data || !data.length) break;
        all = all.concat(data);
        if (data.length < PAGE) break;
      }
      return all;
    };

    const [
      books, copies, digital, members, txns, reservations, fines, announcements,
      acquisitions, deleted, logs, settings
    ] = await Promise.all([
      safeFetch("books"),
      safeFetch("book_copies", null),
      safeFetch("digital_resources"),
      safeFetch("members"),
      safeFetch("borrowing_transactions"),
      safeFetch("reservations"),
      safeFetch("fines"),
      safeFetch("announcements", "published_date"),
      safeFetch("acquisitions"),
      safeFetch("deleted_records", "deleted_at"),
      safeFetch("audit_logs"),
      api.fetchSettings()
    ]);

    state = { books, copies, digital, members, txns, reservations, fines, announcements, acquisitions, deleted, logs, settings };
    const logoWrap = document.getElementById("admin-sidebar-logo");
    if (logoWrap) {
      const logoUrl = window.LMSUtils.safeUrl(settings?.logo_url);
      if (logoUrl) {
        logoWrap.innerHTML = `<img src="${escapeHtml(logoUrl)}" alt="Library Logo" class="w-full h-full object-cover bg-white"/>`;
      } else {
        logoWrap.innerHTML = `<i data-lucide="book-open" class="w-4 h-4"></i>`;
      }
    }
    applySidebarPermissions();
    renderTab();
  }

  function switchTab(tab) {
    if (!canAccessTab(tab)) { showToast("Access restricted by Super Administrator.", "warning"); return; }
    activeTab = tab;
    document.querySelectorAll(".admin-nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    renderTab();
  }

  function openModal(title, html) {
    document.getElementById("admin-modal-title").textContent = title;
    document.getElementById("admin-modal-body").innerHTML = html;
    document.getElementById("admin-modal").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("admin-modal").classList.add("hidden");
  }

  function destroyCharts() {
    charts.forEach((c) => c.destroy?.());
    charts = [];
  }

  function renderTab() {
    destroyCharts();
    const titles = {
      dashboard: "Dashboard Overview",
      catalog: "Book Catalog Management",
      copies: "Physical Book Inventory",
      digital: "Digital E-Book Management",
      journals: "Academic Journals Management",
      circulation: "Circulation & Borrowing",
      members: "Member & Card Management",
      acquisitions: "Acquisitions & Donations",
      announcements: "Announcements CMS",
      reports: "Reports, Exports & Backups",
      recycle: "Soft-Delete Recycle Bin",
      permissions: "Staff Role Permissions (Super Admin)",
      settings: "Library Settings"
    };
    applyAdminSubtitle();
    const sbEl = document.getElementById("admin-sidebar");
    const sbBg = document.getElementById("admin-sidebar-backdrop");
    sbEl?.classList.add("-translate-x-full");
    sbBg?.classList.add("hidden");
    const menuBtn = document.getElementById("admin-menu-btn");
    if (menuBtn && !menuBtn.dataset.wired) {
      menuBtn.dataset.wired = "1";
      menuBtn.addEventListener("click", () => {
        const open = sbEl?.classList.contains("-translate-x-full");
        sbEl?.classList.toggle("-translate-x-full", !open);
        sbBg?.classList.toggle("hidden", !open);
      });
      sbBg?.addEventListener("click", () => {
        sbEl?.classList.add("-translate-x-full");
        sbBg?.classList.add("hidden");
      });
    }
    document.getElementById("admin-page-title").textContent = titles[activeTab] || activeTab;
    const container = document.getElementById("admin-content");
    if (!canAccessTab(activeTab)) {
      container.innerHTML = `<div class="p-6 bg-amber-50 border border-amber-200 rounded-2xl text-sm text-amber-900">Access restricted. Only a <strong>Super Administrator</strong> can grant access to this module.</div>`;
      window.lucide?.createIcons();
      return;
    }

    switch (activeTab) {
      case "permissions": renderPermissions(container); break;
      case "dashboard": renderDashboard(container); break;
      case "catalog": renderCatalog(container); break;
      case "copies": renderCopies(container); break;
      case "digital": renderDigital(container); break;
      case "journals": renderJournalsAdmin(container); break;
      case "circulation":
        if (window.LMSCirculation) {
          window.LMSCirculation.render(container, {
            getState: () => state,
            reload: loadAllData,
            openModal,
            switchTab
          });
        } else {
          renderCirculation(container);
        }
        break;
      case "members": renderMembers(container); break;
      case "acquisitions": renderAcquisitions(container); break;
      case "announcements": renderAnnouncements(container); break;
      case "research": renderResearchAdmin(container); break;
      case "reports": renderReports(container); break;
      case "recycle": renderRecycleBin(container); break;
      case "settings": renderSettings(container); break;
    }
    window.lucide?.createIcons();
  }

  function generateStrongPassword(len = 10) {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lower = "abcdefghijkmnpqrstuvwxyz";
    const digits = "23456789";
    const symbols = "@#$%&*!";
    const all = upper + lower + digits + symbols;
    const pick = (set) => {
      if (window.crypto?.getRandomValues) {
        const arr = new Uint32Array(1);
        window.crypto.getRandomValues(arr);
        return set[arr[0] % set.length];
      }
      return set[Math.floor(Math.random() * set.length)];
    };
    const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
    for (let i = chars.length; i < len; i++) chars.push(pick(all));
    // Shuffle
    for (let i = chars.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      if (window.crypto?.getRandomValues) {
        const arr = new Uint32Array(1);
        window.crypto.getRandomValues(arr);
        j = arr[0] % (i + 1);
      }
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
  }

  function nextSequentialMemberId() {
    let maxNum = 0;
    for (const m of state.members || []) {
      const match = String(m.membership_code || "").trim().match(/^DAL-(\d{1,6})$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!Number.isNaN(n) && n > maxNum) maxNum = n;
      }
    }
    return `DAL-${String(maxNum + 1).padStart(5, "0")}`;
  }

  function renderDashboard(el) {
    const activeBooks = state.books.filter((b) => !b.archived);
    const availableCopies = state.copies.filter((c) => String(c.status).toLowerCase() === "available");
    const activeLoans = state.txns.filter((t) => String(t.status).toLowerCase() === "borrowed");
    const now = Date.now();
    const overdueLoans = activeLoans.filter((t) => t.due_date && new Date(t.due_date).getTime() < now);
    const unpaidFines = state.fines.filter((f) => String(f.status).toLowerCase() !== "paid")
      .reduce((sum, f) => sum + Number(f.amount_usd || 0) - Number(f.paid_usd || 0), 0);
    const holdsList = state.reservations.filter((r) => ["pending", "ready", "held"].includes(String(r.status || "").toLowerCase()));

    const primaryKpi = (label, value, icon, iconBg, iconFg, valueCls = "text-navy-900") => `
      <div class="saas-card p-6 flex items-center gap-4">
        <div class="w-12 h-12 rounded-xl ${iconBg} ${iconFg} flex items-center justify-center shrink-0">
          <i data-lucide="${icon}" class="w-5 h-5"></i>
        </div>
        <div class="min-w-0">
          <div class="text-xs font-medium text-slate-500 truncate">${label}</div>
          <div class="text-3xl font-extrabold ${valueCls} leading-tight mt-0.5 tabular-nums">${value}</div>
        </div>
      </div>`;

    const miniKpi = (label, value, icon) => `
      <div class="saas-card px-4 py-3.5 flex items-center justify-between gap-3">
        <div class="flex items-center gap-2.5 min-w-0">
          <i data-lucide="${icon}" class="w-4 h-4 text-slate-400 shrink-0"></i>
          <span class="text-xs font-medium text-slate-600 truncate">${label}</span>
        </div>
        <span class="text-sm font-bold text-navy-900 tabular-nums">${value}</span>
      </div>`;

    // Build inventory status data for horizontal legend + centered donut total
    const statusCounts = {};
    state.copies.forEach((c) => { const s = c.status || "Available"; statusCounts[s] = (statusCounts[s] || 0) + 1; });
    const statusLabels = Object.keys(statusCounts).length ? Object.keys(statusCounts) : ["No Copies"];
    const statusData = Object.values(statusCounts).length ? Object.values(statusCounts) : [1];
    const statusColors = ["#0F172A", "#D9A441", "#2563EB", "#DC2626", "#64748B"];

    el.innerHTML = `
      <!-- Clean Light Header Bar -->
      <div class="bg-white border border-[#E5E7EB] rounded-2xl px-6 py-5 mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 class="font-display text-xl font-bold text-navy-900">Welcome back, ${escapeHtml(api.getProfile()?.full_name || "Administrator")}</h3>
          <p class="text-xs text-slate-500 mt-1">Manage catalog inventory, digital e-books, loans, members, and backups.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" data-quick-tab="catalog" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition"><i data-lucide="plus" class="w-3.5 h-3.5"></i> Add Book</button>
          <button type="button" data-quick-tab="circulation" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#E5E7EB] hover:bg-slate-50 text-navy-900 text-xs font-semibold transition"><i data-lucide="arrow-left-right" class="w-3.5 h-3.5"></i> Checkout / Return</button>
          <button type="button" data-quick-tab="digital" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#E5E7EB] hover:bg-slate-50 text-navy-900 text-xs font-semibold transition"><i data-lucide="upload" class="w-3.5 h-3.5"></i> E-Books</button>
          <button type="button" data-quick-tab="members" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#E5E7EB] hover:bg-slate-50 text-navy-900 text-xs font-semibold transition"><i data-lucide="user-plus" class="w-3.5 h-3.5"></i> Members</button>
          <button type="button" data-quick-tab="reports" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#E5E7EB] hover:bg-slate-50 text-navy-900 text-xs font-semibold transition"><i data-lucide="download" class="w-3.5 h-3.5"></i> Backups</button>
        </div>
      </div>

      <!-- Top 4 Priority KPI Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        ${primaryKpi("Active Titles", activeBooks.length, "book-marked", "bg-slate-100", "text-navy-900")}
        ${primaryKpi("Active Loans", activeLoans.length, "book-open", "bg-amber-50", "text-gold-600")}
        ${primaryKpi("Overdue Loans", overdueLoans.length, "alert-triangle", overdueLoans.length ? "bg-rose-50" : "bg-slate-100", overdueLoans.length ? "text-rose-600" : "text-slate-400", overdueLoans.length ? "text-rose-600" : "text-navy-900")}
        ${primaryKpi("Total Members", state.members.length, "users", "bg-sky-50", "text-sky-700")}
      </div>

      <!-- Compact Secondary Metrics Row -->
      <div class="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
        ${miniKpi("Physical Copies", state.copies.length, "barcode")}
        ${miniKpi("Available Copies", availableCopies.length, "check-circle-2")}
        ${miniKpi("Books on Hold", holdsList.length, "bookmark")}
        ${miniKpi("Digital E-Books", state.digital.length, "file-text")}
        ${miniKpi("E-Book Reads", state.digital.reduce((s, x) => s + Number(x.read_count || 0), 0).toLocaleString(), "eye")}
        ${miniKpi("Journal Reads", (state.journals || []).reduce((s, x) => s + Number(x.read_count || 0), 0).toLocaleString(), "book-open-text")}
      </div>

      <!-- Inventory Status, Books on Hold & Attention Needed -->
      <div class="grid lg:grid-cols-12 gap-5">
        <div class="lg:col-span-5 saas-card p-6">
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-display font-bold text-sm text-navy-900">Physical Inventory Status</h3>
            <span class="text-[11px] font-medium text-slate-500">${state.copies.length} total</span>
          </div>
          <div class="relative h-56 flex items-center justify-center">
            <canvas id="chart-copies"></canvas>
            <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <div class="text-3xl font-extrabold text-navy-900 leading-none tabular-nums">${state.copies.length}</div>
              <div class="text-[11px] font-medium text-slate-500 mt-1">Total Copies</div>
            </div>
          </div>
          <div class="mt-4 pt-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
            ${statusLabels.map((lbl, idx) => `
              <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${statusColors[idx % statusColors.length]}"></span>
                <span class="font-medium">${escapeHtml(lbl)}</span>
                <span class="text-slate-400">(${Object.values(statusCounts).length ? statusData[idx] : 0})</span>
              </span>
            `).join("")}
          </div>
        </div>

        <div class="lg:col-span-4 saas-card p-6">
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-display font-bold text-sm text-navy-900">Books on Hold</h3>
            <button type="button" data-quick-tab="circulation" class="text-xs font-semibold text-navy-900 hover:text-gold-600 transition">Manage →</button>
          </div>
          <div class="space-y-2 text-xs max-h-64 overflow-y-auto">
            ${holdsList.slice(0, 6).map((r) => {
              const bk = state.books.find((b) => b.id === r.book_id);
              const mem = state.members.find((m) => m.id === r.member_id);
              return `<div class="p-3 rounded-lg bg-slate-50 border border-[#E5E7EB] flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-semibold text-navy-900 truncate">${escapeHtml(bk?.title || "Book")}</div>
                  <div class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHtml(mem?.name_en || "Member")} · ${formatDate(r.request_date)}</div>
                </div>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200/70 text-slate-700 shrink-0">${escapeHtml(r.status)}</span>
              </div>`;
            }).join("") || `<p class="text-slate-400 py-8 text-center">No books currently on hold.</p>`}
          </div>
        </div>

        <div class="lg:col-span-3 saas-card p-6">
          <h3 class="font-display font-bold text-sm text-navy-900 mb-4">Attention Needed</h3>
          <div class="space-y-2.5 text-xs">
            <div class="p-3.5 rounded-lg ${overdueLoans.length > 0 ? "bg-rose-50 border border-rose-200 text-rose-800" : "bg-slate-50 border border-[#E5E7EB] text-slate-600"}">
              <div class="font-bold flex items-center gap-1.5">
                <i data-lucide="${overdueLoans.length > 0 ? "alert-circle" : "check-circle-2"}" class="w-3.5 h-3.5 ${overdueLoans.length > 0 ? "text-rose-600" : "text-slate-400"}"></i>
                <span>${overdueLoans.length} Overdue Loan${overdueLoans.length === 1 ? "" : "s"}</span>
              </div>
              <div class="mt-1 opacity-80">${overdueLoans.length > 0 ? "Follow up in Circulation." : "All loans are on time."}</div>
            </div>
            <div class="p-3.5 rounded-lg ${unpaidFines > 0 ? "bg-amber-50 border border-amber-200 text-amber-900" : "bg-slate-50 border border-[#E5E7EB] text-slate-600"}">
              <div class="font-bold">Unpaid Fines: ${formatCurrency(unpaidFines, state.settings.khr_rate).usd}</div>
              <div class="mt-1 opacity-80">${unpaidFines > 0 ? "Outstanding fine balance." : "No unpaid fines."}</div>
            </div>
            <div class="p-3.5 rounded-lg bg-slate-50 border border-[#E5E7EB] text-slate-600">
              <div class="font-bold">${state.deleted.length} Item(s) in Recycle Bin</div>
              <div class="mt-1 opacity-80">Restorable anytime.</div>
            </div>
          </div>
        </div>
      </div>
    `;

    el.querySelectorAll("[data-quick-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.quickTab));
    });

    if (window.Chart) {
      charts.push(new Chart(document.getElementById("chart-copies"), {
        type: "doughnut",
        data: {
          labels: statusLabels,
          datasets: [{ data: statusData, backgroundColor: statusColors, borderWidth: 0 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "72%",
          plugins: {
            legend: { display: false }
          }
        }
      }));
    }
  }

  const catalogState = {
    query: "",
    category: "",
    language: "",
    status: "active",
    page: 1,
    pageSize: 20,
    selected: new Set()
  };

  function renderCatalog(el) {
    const activeCount = state.books.filter((b) => !b.archived).length;
    const archivedCount = state.books.length - activeCount;
    const categories = Array.from(new Set(state.books.map((b) => b.category).filter(Boolean))).sort();
    const languages = Array.from(new Set(state.books.map((b) => b.language).filter(Boolean))).sort();

    // Filter books
    const q = catalogState.query.trim().toLowerCase();
    const filtered = state.books.filter((b) => {
      if (catalogState.status === "active" && b.archived) return false;
      if (catalogState.status === "archived" && !b.archived) return false;
      if (catalogState.category && (b.category || "") !== catalogState.category) return false;
      if (catalogState.language && (b.language || "") !== catalogState.language) return false;
      if (q) {
        const hay = `${b.book_code || ""} ${b.isbn || ""} ${b.title || ""} ${b.title_kh || ""} ${b.author || ""} ${b.category || ""} ${b.publisher || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / catalogState.pageSize));
    if (catalogState.page > totalPages) catalogState.page = totalPages;
    if (catalogState.page < 1) catalogState.page = 1;
    const startIdx = (catalogState.page - 1) * catalogState.pageSize;
    const pageBooks = filtered.slice(startIdx, startIdx + catalogState.pageSize);
    const showingFrom = filtered.length ? startIdx + 1 : 0;
    const showingTo = Math.min(filtered.length, startIdx + pageBooks.length);
    const allPageSelected = pageBooks.length > 0 && pageBooks.every((b) => catalogState.selected.has(b.id));

    el.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div class="text-sm text-slate-600 whitespace-nowrap">${activeCount} active catalog titles (${archivedCount} archived)</div>
        <div class="flex flex-wrap gap-2">
          ${catalogState.selected.size > 0 ? `<button type="button" id="btn-bulk-delete-books" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Delete Selected (${catalogState.selected.size})</button>` : ""}
          <button type="button" id="btn-find-dupes" class="px-4 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-semibold">Find Duplicates</button>
          <button type="button" id="btn-add-book" class="px-4 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold">+ Add Book</button>
          <button type="button" id="btn-import-csv" class="px-4 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 text-xs font-semibold">Import CSV</button>
          <button type="button" id="btn-export-books" class="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold">Export CSV</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 mb-4 bg-white p-3 rounded-xl border border-slate-200">
        <input id="admin-catalog-search" type="search" value="${escapeHtml(catalogState.query)}" placeholder="Search Book ID, ISBN, title, author, publisher..." class="flex-1 min-w-[200px] px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:border-navy-700"/>
        <select id="admin-catalog-cat" class="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="">All Categories</option>
          ${categories.map((c) => `<option value="${escapeHtml(c)}" ${catalogState.category === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
        </select>
        <select id="admin-catalog-lang" class="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="">All Languages</option>
          ${languages.map((l) => `<option value="${escapeHtml(l)}" ${catalogState.language === l ? "selected" : ""}>${escapeHtml(l)}</option>`).join("")}
        </select>
        <select id="admin-catalog-status" class="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="active" ${catalogState.status === "active" ? "selected" : ""}>Active</option>
          <option value="archived" ${catalogState.status === "archived" ? "selected" : ""}>Archived</option>
          <option value="all" ${catalogState.status === "all" ? "selected" : ""}>All Status</option>
        </select>
        <button type="button" id="admin-catalog-reset" class="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700">Reset</button>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="bg-slate-50 border-b border-slate-200 text-slate-700">
            <tr>
              <th class="p-3 w-8"><input type="checkbox" id="catalog-select-all" ${allPageSelected ? "checked" : ""} class="rounded border-slate-300"/></th>
              <th class="p-3 text-left">Book ID</th>
              <th class="p-3 text-left">ISBN</th>
              <th class="p-3 text-left">Title</th>
              <th class="p-3 text-left">Author</th>
              <th class="p-3 text-left">Category</th>
              <th class="p-3 text-left">Year</th>
              <th class="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody id="admin-catalog-tbody">
            ${pageBooks.length ? pageBooks.map((b) => `
              <tr class="border-t border-slate-100 hover:bg-slate-50">
                <td class="p-3"><input type="checkbox" data-select-book="${escapeHtml(b.id)}" ${catalogState.selected.has(b.id) ? "checked" : ""} class="rounded border-slate-300"/></td>
                <td class="p-3 font-mono font-semibold text-navy-900 whitespace-nowrap">${escapeHtml(b.book_code || "—")}</td>
                <td class="p-3 font-mono whitespace-nowrap">${escapeHtml(b.isbn || "—")}</td>
                <td class="p-3 font-semibold text-navy-900">${escapeHtml(b.title)}${b.archived ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px]">Archived</span>` : ""}</td>
                <td class="p-3">${escapeHtml(b.author || "—")}</td>
                <td class="p-3">${escapeHtml(b.category || "—")}</td>
                <td class="p-3">${escapeHtml(b.pub_year || "—")}</td>
                <td class="p-3 text-right whitespace-nowrap space-x-1">
                  <button type="button" data-edit-book="${escapeHtml(b.id)}" class="px-2 py-1 rounded bg-sky-50 text-sky-700 hover:bg-sky-100 font-semibold">Edit</button>
                  ${b.archived
                    ? `<button type="button" data-restore-book="${escapeHtml(b.id)}" class="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold">Restore</button>`
                    : `<button type="button" data-del-book="${escapeHtml(b.id)}" class="px-2 py-1 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 font-semibold">Archive</button>`}
                  <button type="button" data-hard-del-book="${escapeHtml(b.id)}" class="px-2 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold">Delete</button>
                </td>
              </tr>
            `).join("") : `<tr><td colspan="8" class="p-8 text-center text-slate-500">No books match your filters.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3 mt-4 text-xs text-slate-600">
        <div>Showing <strong>${showingFrom}–${showingTo}</strong> of <strong>${filtered.length}</strong> book${filtered.length === 1 ? "" : "s"} (20 per page)</div>
        <div class="flex items-center gap-2">
          <button type="button" id="catalog-prev-page" ${catalogState.page <= 1 ? "disabled" : ""} class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50">Prev</button>
          <span class="px-2 font-semibold text-navy-900">Page ${catalogState.page} of ${totalPages}</span>
          <button type="button" id="catalog-next-page" ${catalogState.page >= totalPages ? "disabled" : ""} class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50">Next</button>
        </div>
      </div>
    `;

    // Keep focus inside search input when typing
    const searchInput = el.querySelector("#admin-catalog-search");
    let searchTimer = null;
    searchInput?.addEventListener("input", (e) => {
      catalogState.query = e.target.value;
      catalogState.page = 1;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        const pos = searchInput.selectionStart;
        renderCatalog(el);
        const nextInput = el.querySelector("#admin-catalog-search");
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(pos, pos); } catch {}
        }
      }, 180);
    });
    el.querySelector("#admin-catalog-cat")?.addEventListener("change", (e) => {
      catalogState.category = e.target.value;
      catalogState.page = 1;
      renderCatalog(el);
    });
    el.querySelector("#admin-catalog-lang")?.addEventListener("change", (e) => {
      catalogState.language = e.target.value;
      catalogState.page = 1;
      renderCatalog(el);
    });
    el.querySelector("#admin-catalog-status")?.addEventListener("change", (e) => {
      catalogState.status = e.target.value;
      catalogState.page = 1;
      renderCatalog(el);
    });
    el.querySelector("#admin-catalog-reset")?.addEventListener("click", () => {
      catalogState.query = "";
      catalogState.category = "";
      catalogState.language = "";
      catalogState.status = "active";
      catalogState.page = 1;
      catalogState.selected.clear();
      renderCatalog(el);
    });
    el.querySelector("#catalog-prev-page")?.addEventListener("click", () => {
      if (catalogState.page > 1) { catalogState.page -= 1; renderCatalog(el); }
    });
    el.querySelector("#catalog-next-page")?.addEventListener("click", () => {
      if (catalogState.page < totalPages) { catalogState.page += 1; renderCatalog(el); }
    });
    el.querySelector("#catalog-select-all")?.addEventListener("change", (e) => {
      pageBooks.forEach((b) => {
        if (e.target.checked) catalogState.selected.add(b.id);
        else catalogState.selected.delete(b.id);
      });
      renderCatalog(el);
    });
    el.querySelectorAll("[data-select-book]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) catalogState.selected.add(cb.dataset.selectBook);
        else catalogState.selected.delete(cb.dataset.selectBook);
        renderCatalog(el);
      });
    });
    el.querySelector("#btn-find-dupes")?.addEventListener("click", () => {
      const normIsbn = (s) => String(s || "").replace(/[^0-9Xx]/g, "").toUpperCase();
      const normText = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\u1780-\u17FF]+/g, "").trim();
      const richness = (b) =>
        (b.cover_url ? 4 : 0) +
        (normIsbn(b.isbn) ? 3 : 0) +
        (b.author ? 2 : 0) +
        (b.publisher ? 1 : 0) +
        (b.pub_year ? 1 : 0) +
        (b.description ? 2 : 0) +
        (b.title_kh ? 2 : 0);

      // Union-find grouping by normalized ISBN or normalized (title + author)
      const byIsbn = new Map();
      const byTitleAuth = new Map();
      const groupsMap = new Map();

      state.books.forEach((b) => {
        const isbn = normIsbn(b.isbn);
        const ta = normText(b.title) + "|" + normText(b.author);
        let key = null;
        if (isbn && byIsbn.has(isbn)) key = byIsbn.get(isbn);
        else if (ta.length > 2 && byTitleAuth.has(ta)) key = byTitleAuth.get(ta);
        else key = `g_${b.id}`;
        if (isbn && !byIsbn.has(isbn)) byIsbn.set(isbn, key);
        if (ta.length > 2 && !byTitleAuth.has(ta)) byTitleAuth.set(ta, key);
        if (!groupsMap.has(key)) groupsMap.set(key, []);
        groupsMap.get(key).push(b);
      });

      const dupGroups = [];
      const toDelete = [];
      groupsMap.forEach((items) => {
        if (items.length < 2) return;
        items.sort((a, b) => richness(b) - richness(a) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
        const keep = items[0];
        const extras = items.slice(1);
        dupGroups.push({ keep, extras });
        extras.forEach((x) => toDelete.push(x));
      });

      if (!dupGroups.length) {
        openModal("Duplicate Book Scanner", `
          <div class="p-6 text-center space-y-2">
            <div class="text-2xl">✓</div>
            <div class="text-sm font-bold text-emerald-800">No duplicate books found!</div>
            <p class="text-xs text-slate-500">Scanned all <strong>${state.books.length}</strong> catalog records by ISBN and Title + Author.</p>
          </div>
        `);
        return;
      }

      const previewRows = dupGroups.slice(0, 60).map((g) => `
        <tr class="border-t border-slate-100">
          <td class="p-2.5 font-semibold text-navy-900">${escapeHtml(g.keep.title)}</td>
          <td class="p-2.5 font-mono text-[11px]">${escapeHtml(g.keep.isbn || "—")}</td>
          <td class="p-2.5 text-center font-bold text-emerald-700">1 Kept</td>
          <td class="p-2.5 text-center font-bold text-rose-700">${g.extras.length} Remove</td>
        </tr>
      `).join("");

      openModal(`Duplicate Book Scanner (${toDelete.length} Extra Found)`, `
        <div class="space-y-3 text-xs">
          <p class="text-slate-600">
            Found <strong>${dupGroups.length}</strong> duplicate group(s) with <strong>${toDelete.length} extra copy/copies</strong> to remove.
            For each group, the system automatically keeps the <strong>most complete record</strong> (with cover, ISBN, author &amp; publisher).
          </p>
          <div class="max-h-64 overflow-y-auto border border-slate-200 rounded-xl">
            <table class="w-full text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-700">
                <tr>
                  <th class="p-2.5 text-left">Title</th>
                  <th class="p-2.5 text-left">ISBN</th>
                  <th class="p-2.5 text-center">Keep</th>
                  <th class="p-2.5 text-center">Remove</th>
                </tr>
              </thead>
              <tbody>${previewRows}</tbody>
            </table>
          </div>
          ${dupGroups.length > 60 ? `<div class="text-[11px] text-slate-500">Showing first 60 of ${dupGroups.length} duplicate groups.</div>` : ""}
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" id="cancel-dupes-btn" class="px-4 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700">Cancel</button>
            <button type="button" id="confirm-remove-dupes" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold">Remove ${toDelete.length} Duplicates</button>
          </div>
        </div>
      `);

      document.getElementById("cancel-dupes-btn")?.addEventListener("click", closeModal);
      document.getElementById("confirm-remove-dupes")?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        btn.textContent = "Removing...";
        try {
          const sb = api.getClient();
          const ids = toDelete.map((b) => b.id);
          for (let i = 0; i < ids.length; i += 100) {
            const chunk = ids.slice(i, i + 100);
            const { error } = await sb.from("books").delete().in("id", chunk);
            if (error) throw error;
          }
          await api.logAudit("BOOK_DEDUPE", `${ids.length}`, `Removed ${ids.length} duplicate books`);
          catalogState.selected.clear();
          showToast(`Removed ${ids.length} duplicate book(s).`, "success");
          closeModal();
          await loadAllData();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = `Remove ${toDelete.length} Duplicates`;
          showToast(err.message, "error");
        }
      });
    });

    el.querySelector("#btn-bulk-delete-books")?.addEventListener("click", async () => {
      const ids = Array.from(catalogState.selected);
      if (!ids.length) return;
      if (!confirm(`Permanently DELETE ${ids.length} selected book(s)? This cannot be undone.`)) return;
      try {
        const sb = api.getClient();
        for (let i = 0; i < ids.length; i += 100) {
          const chunk = ids.slice(i, i + 100);
          const { error } = await sb.from("books").delete().in("id", chunk);
          if (error) throw error;
        }
        await api.logAudit("BOOK_BULK_DELETE", `${ids.length}`, `Deleted ${ids.length} books`);
        catalogState.selected.clear();
        showToast(`Deleted ${ids.length} book(s).`, "success");
        await loadAllData();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    el.querySelectorAll("[data-restore-book]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const book = state.books.find((b) => b.id === btn.dataset.restoreBook);
        if (!book) return;
        const { error } = await api.getClient().from("books").update({ archived: false }).eq("id", book.id);
        if (error) { showToast(error.message, "error"); return; }
        showToast("Book restored to catalog.", "success");
        await loadAllData();
      });
    });
    el.querySelectorAll("[data-hard-del-book]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const book = state.books.find((b) => b.id === btn.dataset.hardDelBook);
        if (!book || !confirm(`Permanently DELETE "${book.title}"? This cannot be undone.`)) return;
        try {
          const { error } = await api.getClient().from("books").delete().eq("id", book.id);
          if (error) throw error;
          catalogState.selected.delete(book.id);
          await api.logAudit("BOOK_DELETE", book.book_code || book.id, book.title);
          showToast("Book permanently deleted.", "success");
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    el.querySelector("#btn-add-book").addEventListener("click", () => {
      const nextBookId = `DAL-B-${String(state.books.length + 1).padStart(5, "0")}`;
      const savedAiKey = localStorage.getItem("dal_gemini_api_key") || "";
      openModal("Add New Book (ISBN Lookup + AI Assistant)", `
        <div class="mb-4 p-3.5 rounded-xl bg-navy-50 border border-navy-100 text-xs space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-bold text-navy-900">1. Auto-Fill Bibliographic Info by ISBN</span>
            <button type="button" id="toggle-ai-key-btn" class="text-[11px] font-semibold text-gold-600 hover:underline">AI Key Settings</button>
          </div>
          <div id="ai-key-panel" class="hidden p-2.5 rounded-lg bg-white border border-slate-200 space-y-1.5">
            <label class="text-[11px] font-semibold text-slate-700">Optional Gemini API Key (saved only in this browser, never uploaded to GitHub):</label>
            <div class="flex gap-2">
              <input id="ai-api-key-input" type="password" value="${escapeHtml(savedAiKey)}" placeholder="AIza..." class="flex-1 px-2.5 py-1.5 border rounded-lg text-xs font-mono"/>
              <button type="button" id="save-ai-key-btn" class="px-3 py-1.5 rounded-lg bg-navy-900 text-white font-semibold">Save</button>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <input id="isbn-lookup-input" type="text" placeholder="Enter ISBN-10 or ISBN-13 (e.g., 9780262046305)" class="flex-1 min-w-[180px] px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono"/>
            <button type="button" id="isbn-lookup-btn" class="px-3.5 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold whitespace-nowrap">Search ISBN</button>
            <button type="button" id="ai-enrich-btn" class="px-3.5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold whitespace-nowrap">AI Enrich</button>
          </div>
          <div id="isbn-lookup-status" class="text-[11px] text-slate-600">Free ISBN lookup uses Open Library &amp; Google Books. <strong>AI Enrich</strong> adds Khmer title, summary, keywords &amp; call number.</div>
        </div>
        <form id="new-book-form" class="grid sm:grid-cols-2 gap-3 text-xs">
          <div><label class="font-semibold">Book ID *</label><input name="book_code" required value="${escapeHtml(nextBookId)}" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono bg-slate-50"/></div>
          <div><label class="font-semibold">ISBN</label><input name="isbn" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
          <div class="sm:col-span-2"><label class="font-semibold">Title (English) *</label><input name="title" required class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div class="sm:col-span-2"><label class="font-semibold">Title (Khmer)</label><input name="title_kh" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Author *</label><input name="author" required class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Co-Author(s)</label><input name="co_author" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Category</label><input name="category" placeholder="e.g., History, Computer Science" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Language</label><select name="language" class="w-full mt-1 px-3 py-2 border rounded-lg"><option>English</option><option>Khmer</option><option>French</option></select></div>
          <div><label class="font-semibold">Publisher</label><input name="publisher" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Publication Year</label><input name="pub_year" type="number" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Edition</label><input name="edition" placeholder="e.g., 4th Edition" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Pages</label><input name="page_count" type="number" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Call Number</label><input name="call_number" placeholder="e.g., QA76.6 .C66" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
          <div><label class="font-semibold">Shelf Location</label><input name="shelf_location" placeholder="e.g., Floor 2 · Shelf B3" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div class="sm:col-span-2"><label class="font-semibold">Keywords</label><input name="keywords" placeholder="comma, separated, keywords" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div class="sm:col-span-2"><label class="font-semibold">Cover Image URL (optional)</label><div class="flex gap-2 mt-1"><input name="cover_url" type="url" class="flex-1 px-3 py-2 border rounded-lg"/><button type="button" onclick="this.previousElementSibling.value=''" class="px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold whitespace-nowrap">Remove Cover</button></div></div>
          <div class="sm:col-span-2"><label class="font-semibold">Description / Abstract</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border rounded-lg"></textarea></div>
          <div class="sm:col-span-2 pt-2"><button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold">Save Book Record</button></div>
        </form>
      `);

      const form = document.getElementById("new-book-form");
      const lookupInput = document.getElementById("isbn-lookup-input");
      const lookupBtn = document.getElementById("isbn-lookup-btn");
      const aiBtn = document.getElementById("ai-enrich-btn");
      const statusEl = document.getElementById("isbn-lookup-status");

      document.getElementById("toggle-ai-key-btn").addEventListener("click", () => {
        document.getElementById("ai-key-panel").classList.toggle("hidden");
      });
      document.getElementById("save-ai-key-btn").addEventListener("click", () => {
        const val = document.getElementById("ai-api-key-input").value.trim();
        if (val) localStorage.setItem("dal_gemini_api_key", val);
        else localStorage.removeItem("dal_gemini_api_key");
        showToast(val ? "Gemini API key saved in this browser." : "AI API key cleared.", "success");
      });

      async function lookupIsbn() {
        const clean = lookupInput.value.replace(/[^0-9Xx]/g, "");
        if (clean.length < 10) {
          statusEl.className = "text-[11px] text-amber-700 font-semibold";
          statusEl.textContent = "Please enter a valid 10- or 13-digit ISBN.";
          return;
        }
        lookupBtn.disabled = true;
        statusEl.className = "text-[11px] text-navy-900";
        statusEl.textContent = `Searching bibliographic databases for ISBN ${clean}...`;

        let found = null;
        try {
          const olRes = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(clean)}&format=json&jscmd=data`);
          if (olRes.ok) {
            const olData = await olRes.json();
            const item = olData[`ISBN:${clean}`];
            if (item) {
              const yearMatch = String(item.publish_date || "").match(/\d{4}/);
              const authors = (item.authors || []).map((a) => a.name);
              found = {
                source: "Open Library",
                title: item.title || "",
                author: authors[0] || "",
                co_author: authors.slice(1).join(", "),
                publisher: (item.publishers || []).map((p) => p.name).join(", "),
                pub_year: yearMatch ? yearMatch[0] : "",
                page_count: item.number_of_pages || "",
                category: (item.subjects || []).slice(0, 1).map((s) => s.name).join(""),
                keywords: (item.subjects || []).slice(0, 5).map((s) => s.name).join(", "),
                cover_url: item.cover?.large || item.cover?.medium || "",
                description: typeof item.notes === "string" ? item.notes : (item.subtitle || "")
              };
            }
          }
          if (!found) {
            const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(clean)}`);
            if (gbRes.ok) {
              const gbData = await gbRes.json();
              const info = gbData.items?.[0]?.volumeInfo;
              if (info) {
                const yearMatch = String(info.publishedDate || "").match(/\d{4}/);
                const authors = info.authors || [];
                found = {
                  source: "Google Books",
                  title: info.title || "",
                  author: authors[0] || "",
                  co_author: authors.slice(1).join(", "),
                  publisher: info.publisher || "",
                  pub_year: yearMatch ? yearMatch[0] : "",
                  page_count: info.pageCount || "",
                  category: (info.categories || [])[0] || "",
                  keywords: (info.categories || []).join(", "),
                  cover_url: (info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || "").replace(/^http:/, "https:"),
                  description: info.description || "",
                  lang: info.language === "km" ? "Khmer" : info.language === "fr" ? "French" : "English"
                };
              }
            }
          }
        } catch (err) {
          statusEl.className = "text-[11px] text-rose-700 font-semibold";
          statusEl.textContent = `Lookup error: ${err.message}. Enter details manually below.`;
          lookupBtn.disabled = false;
          return;
        }
        lookupBtn.disabled = false;
        if (!found) {
          statusEl.className = "text-[11px] text-amber-700 font-semibold";
          statusEl.textContent = `No external match found for ISBN ${clean}. Enter details manually or try AI Enrich.`;
          form.elements.isbn.value = clean;
          return;
        }
        form.elements.isbn.value = clean;
        ["title", "author", "co_author", "publisher", "pub_year", "page_count", "category", "keywords", "cover_url", "description"].forEach((k) => {
          if (found[k] && form.elements[k]) form.elements[k].value = found[k];
        });
        if (found.lang) form.elements.language.value = found.lang;

        const isDup = state.books.some((b) => String(b.isbn || "").replace(/[^0-9Xx]/g, "") === clean && !b.archived);
        statusEl.className = isDup ? "text-[11px] text-amber-700 font-semibold" : "text-[11px] text-emerald-700 font-semibold";
        statusEl.textContent = isDup
          ? `Found via ${found.source}, but this ISBN already exists in your catalog!`
          : `Auto-filled from ${found.source}! Click "AI Enrich" to add Khmer title, call number & keywords.`;
      }

      async function aiEnrich() {
        const key = (localStorage.getItem("dal_gemini_api_key") || "").trim();
        if (!key) {
          document.getElementById("ai-key-panel").classList.remove("hidden");
          statusEl.className = "text-[11px] text-amber-700 font-semibold";
          statusEl.textContent = "Paste your free Gemini API key above and click Save to enable AI cataloging.";
          return;
        }
        const title = form.elements.title.value.trim() || lookupInput.value.trim();
        if (!title) {
          statusEl.className = "text-[11px] text-amber-700 font-semibold";
          statusEl.textContent = "Enter a book Title or ISBN first.";
          return;
        }
        aiBtn.disabled = true;
        statusEl.className = "text-[11px] text-navy-900";
        statusEl.textContent = "AI is generating Khmer title, category, call number, keywords & description...";
        try {
          const prompt = `You are a professional academic librarian. Return ONLY valid JSON (no markdown) with keys: title_kh, category, call_number, keywords, description for this book: Title="${title}", Author="${form.elements.author.value}", ISBN="${form.elements.isbn.value || lookupInput.value}".`;
          const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
          let data = null;
          let lastErr = "";
          for (const model of models) {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } })
            });
            if (res.ok) {
              data = await res.json();
              break;
            }
            const errJson = await res.json().catch(() => ({}));
            lastErr = errJson.error?.message || `HTTP ${res.status}`;
            if (res.status !== 404) break;
          }
          if (!data) throw new Error(lastErr || "AI request failed");
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          const ai = JSON.parse(text);
          if (ai.title_kh && !form.elements.title_kh.value) form.elements.title_kh.value = ai.title_kh;
          if (ai.category && !form.elements.category.value) form.elements.category.value = ai.category;
          if (ai.call_number && !form.elements.call_number.value) form.elements.call_number.value = ai.call_number;
          if (ai.keywords && !form.elements.keywords.value) form.elements.keywords.value = ai.keywords;
          if (ai.description && !form.elements.description.value) form.elements.description.value = ai.description;
          statusEl.className = "text-[11px] text-emerald-700 font-semibold";
          statusEl.textContent = "AI enrichment complete! Review and click Save Book Record.";
        } catch (err) {
          statusEl.className = "text-[11px] text-rose-700 font-semibold";
          statusEl.textContent = `AI request failed (${err.message}). Check your API key or network.`;
        } finally {
          aiBtn.disabled = false;
        }
      }

      lookupBtn.addEventListener("click", lookupIsbn);
      lookupInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); lookupIsbn(); } });
      aiBtn.addEventListener("click", aiEnrich);

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = Object.fromEntries(fd.entries());
        if (payload.isbn && state.books.some((b) => b.isbn === payload.isbn && !b.archived)) {
          showToast("Warning: Duplicate ISBN already exists in catalog.", "warning");
        }
        payload.pub_year = payload.pub_year ? Number(payload.pub_year) : null;
        payload.page_count = payload.page_count ? Number(payload.page_count) : null;
        if (!payload.book_code) payload.book_code = nextBookId;
        payload.archived = false;
        try {
          const { error } = await api.getClient().from("books").insert(payload);
          if (error) throw error;
          await api.logAudit("BOOK_CREATE", payload.book_code, payload.title);
          showToast(`Book ${payload.book_code} added to catalog.`, "success");
          closeModal();
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    el.querySelector("#btn-import-csv").addEventListener("click", () => {
      openModal("Bulk Import Books (RFC-4180 CSV)", `
        <p class="text-xs text-slate-600 mb-3">Headers supported: <code>title,title_kh,author,isbn,publisher,pub_year,language,category,call_number,shelf_location</code>. Quoted commas are safely parsed.</p>
        <input type="file" id="csv-file-input" accept=".csv,text/csv" class="block w-full text-xs mb-3"/>
        <div id="csv-preview" class="text-xs text-slate-500"></div>
      `);
      document.getElementById("csv-file-input").addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        const { records } = parseCsv(text);
        if (!records.length) { showToast("No valid rows found in CSV.", "warning"); return; }
        const preview = document.getElementById("csv-preview");
        preview.innerHTML = `<div class="mb-3 font-semibold text-navy-900">Parsed ${records.length} rows ready for import.</div>
          <button type="button" id="confirm-csv-import" class="px-4 py-2 rounded-lg bg-navy-900 text-white font-semibold">Import All Rows</button>`;
        preview.querySelector("#confirm-csv-import").addEventListener("click", async () => {
          const rows = records.map((r, i) => ({
            book_code: `DAL-B-${String(Date.now()).slice(-5)}${i}`,
            title: r.title || "Untitled",
            title_kh: r.title_kh || null,
            author: r.author || null,
            isbn: r.isbn || null,
            publisher: r.publisher || null,
            pub_year: r.pub_year ? Number(r.pub_year) : null,
            language: r.language || "English",
            category: r.category || "General",
            call_number: r.call_number || null,
            shelf_location: r.shelf_location || null,
            archived: false
          }));
          const { error } = await api.getClient().from("books").insert(rows);
          if (error) { showToast(error.message, "error"); return; }
          await api.logAudit("BOOK_BULK_IMPORT", `${rows.length} rows`, file.name);
          showToast(`Imported ${rows.length} books.`, "success");
          closeModal();
          await loadAllData();
        });
      });
    });

    el.querySelector("#btn-export-books").addEventListener("click", () => exportCsv("digital-angkor-catalog.csv", activeBooks));
    el.querySelectorAll("[data-edit-book]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const b = state.books.find((x) => x.id === btn.dataset.editBook);
        if (!b) return;
        openModal(`Edit Book — ${b.title}`, `
          <form id="edit-book-form" class="grid sm:grid-cols-2 gap-3 text-xs">
            <div><label class="font-semibold">Book ID *</label><input name="book_code" required value="${escapeHtml(b.book_code || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono bg-slate-50"/></div>
            <div><label class="font-semibold">ISBN</label><input name="isbn" value="${escapeHtml(b.isbn || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
            <div class="sm:col-span-2"><label class="font-semibold">Title (English) *</label><input name="title" required value="${escapeHtml(b.title || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div class="sm:col-span-2"><label class="font-semibold">Title (Khmer)</label><input name="title_kh" value="${escapeHtml(b.title_kh || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Author *</label><input name="author" required value="${escapeHtml(b.author || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Co-Author(s)</label><input name="co_author" value="${escapeHtml(b.co_author || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Category</label><input name="category" value="${escapeHtml(b.category || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Language</label><select name="language" class="w-full mt-1 px-3 py-2 border rounded-lg">
              ${["English", "Khmer", "French"].map((lg) => `<option ${(b.language || "English") === lg ? "selected" : ""}>${lg}</option>`).join("")}
            </select></div>
            <div><label class="font-semibold">Publisher</label><input name="publisher" value="${escapeHtml(b.publisher || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Publication Year</label><input name="pub_year" type="number" value="${escapeHtml(b.pub_year || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Edition</label><input name="edition" value="${escapeHtml(b.edition || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Pages</label><input name="page_count" type="number" value="${escapeHtml(b.page_count || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Call Number</label><input name="call_number" value="${escapeHtml(b.call_number || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
            <div><label class="font-semibold">Shelf Location</label><input name="shelf_location" value="${escapeHtml(b.shelf_location || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div class="sm:col-span-2"><label class="font-semibold">Keywords</label><input name="keywords" value="${escapeHtml(b.keywords || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div class="sm:col-span-2">
              <label class="font-semibold">Cover Image URL (optional)</label>
              <div class="flex gap-2 mt-1">
                <input id="edit-book-cover" name="cover_url" type="url" value="${escapeHtml(b.cover_url || "")}" class="flex-1 px-3 py-2 border rounded-lg"/>
                <button type="button" id="btn-rm-book-cover" class="px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold whitespace-nowrap">Remove Cover</button>
              </div>
              <img id="edit-book-cover-prev" src="${escapeHtml(window.LMSUtils.safeUrl(b.cover_url || ""))}" class="${b.cover_url ? "" : "hidden "}mt-2 w-16 h-24 object-cover rounded-lg border border-slate-200" alt="Book cover"/>
            </div>
            <div class="sm:col-span-2"><label class="font-semibold">Description / Abstract</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border rounded-lg">${escapeHtml(b.description || "")}</textarea></div>
            <div class="sm:col-span-2 pt-2"><button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold">Save Book Changes</button></div>
          </form>
        `);
        document.getElementById("btn-rm-book-cover")?.addEventListener("click", () => {
          document.getElementById("edit-book-cover").value = "";
          const prev = document.getElementById("edit-book-cover-prev");
          if (prev) { prev.src = ""; prev.classList.add("hidden"); }
        });
        document.getElementById("edit-book-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(e.target).entries());
          payload.pub_year = payload.pub_year ? Number(payload.pub_year) : null;
          payload.page_count = payload.page_count ? Number(payload.page_count) : null;
          payload.cover_url = String(payload.cover_url || "").trim() || null;
          Object.keys(payload).forEach((k) => { if (payload[k] === "") payload[k] = null; });
          const { error } = await api.getClient().from("books").update(payload).eq("id", b.id);
          if (error) { showToast(error.message, "error"); return; }
          showToast("Book updated successfully.", "success");
          closeModal();
          await loadAllData();
        });
      });
    });

    el.querySelectorAll("[data-del-book]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const book = state.books.find((b) => b.id === btn.dataset.delBook);
        if (!book || !confirm(`Move "${book.title}" to Recycle Bin / Archive?`)) return;
        try {
          await api.softDelete("books", book, "Archived from catalog");
          showToast("Book moved to Recycle Bin.", "success");
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function renderCopies(el) {
    el.innerHTML = `
      <div class="flex items-center justify-between mb-4">
        <span class="text-sm text-slate-600">${state.copies.length} physical copies registered</span>
        <button type="button" id="btn-add-copy" class="px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold">+ Register Copy</button>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="bg-slate-50 border-b text-slate-700">
            <tr><th class="p-3 text-left">Accession No</th><th class="p-3 text-left">Barcode</th><th class="p-3 text-left">Book</th><th class="p-3 text-left">Location</th><th class="p-3 text-left">Status</th><th class="p-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            ${state.copies.map((c) => {
              const book = state.books.find((b) => b.id === c.book_id);
              const loc = c.shelf_location || c.location || "—";
              return `<tr class="border-t border-slate-100">
                <td class="p-3 font-mono">${escapeHtml(c.accession_no)}</td>
                <td class="p-3 font-mono">${escapeHtml(c.barcode)}</td>
                <td class="p-3 font-medium">${escapeHtml(book?.title || c.book_id)}</td>
                <td class="p-3">${escapeHtml(loc)}</td>
                <td class="p-3 font-semibold">${escapeHtml(c.status)}</td>
                <td class="p-3 text-right whitespace-nowrap space-x-1.5">
                  <button type="button" data-edit-copy="${escapeHtml(c.id)}" class="px-2.5 py-1 rounded bg-gold-100 hover:bg-gold-200 text-navy-900 font-semibold border border-gold-300/60">Edit</button>
                  <button type="button" data-print-barcode="${escapeHtml(c.barcode)}" data-book-title="${escapeHtml(book?.title || "")}" class="px-2.5 py-1 rounded bg-navy-50 hover:bg-navy-100 text-navy-900 font-semibold">Barcode</button>
                </td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;

    el.querySelector("#btn-add-copy").addEventListener("click", () => {
      const nextAcc = generateAccessionNo(state.copies.length + 1);
      openModal("Register Physical Copy", `
        <form id="new-copy-form" class="space-y-3 text-xs">
          <div><label class="font-semibold">Book *</label>
            <select name="book_id" required class="w-full mt-1 px-3 py-2 border rounded-lg">
              ${state.books.filter((b) => !b.archived).map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)}</option>`).join("")}
            </select>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <div><label class="font-semibold">Accession No</label><input name="accession_no" value="${escapeHtml(nextAcc)}" required class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
            <div><label class="font-semibold">Barcode</label><input name="barcode" value="${escapeHtml(nextAcc)}" required class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
            <div><label class="font-semibold">Shelf Location</label><input name="location" placeholder="A1-Shelf-2" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Status</label><select name="status" class="w-full mt-1 px-3 py-2 border rounded-lg"><option>Available</option><option>Under Repair</option><option>Damaged</option><option>Lost</option></select></div>
          </div>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Register Copy</button>
        </form>
      `);
      document.getElementById("new-copy-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        const { error } = await api.getClient().from("book_copies").insert(payload);
        if (error) { showToast(error.message, "error"); return; }
        await api.logAudit("COPY_CREATE", payload.accession_no, payload.barcode);
        showToast("Physical copy registered.", "success");
        closeModal();
        await loadAllData();
      });
    });

    el.querySelectorAll("[data-edit-copy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const copy = state.copies.find((x) => String(x.id) === String(btn.dataset.editCopy));
        if (!copy) return;
        const curLoc = copy.shelf_location || copy.location || "";
        const statuses = ["Available", "Borrowed", "Reserved", "Under Repair", "Damaged", "Lost"];
        openModal("Edit Physical Copy", `
          <form id="edit-copy-form" class="space-y-3 text-xs">
            <div><label class="font-semibold">Book *</label>
              <select name="book_id" required class="w-full mt-1 px-3 py-2 border rounded-lg">
                ${state.books.filter((b) => !b.archived || b.id === copy.book_id).map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === copy.book_id ? "selected" : ""}>${escapeHtml(b.title)}</option>`).join("")}
              </select>
            </div>
            <div class="grid sm:grid-cols-2 gap-3">
              <div><label class="font-semibold">Accession No</label><input name="accession_no" value="${escapeHtml(copy.accession_no || "")}" required class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
              <div><label class="font-semibold">Barcode</label><input name="barcode" value="${escapeHtml(copy.barcode || "")}" required class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
              <div><label class="font-semibold">Shelf Location</label><input name="location" value="${escapeHtml(curLoc)}" placeholder="A1-Shelf-2" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
              <div><label class="font-semibold">Status</label><select name="status" class="w-full mt-1 px-3 py-2 border rounded-lg">${statuses.map((s) => `<option ${copy.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
            </div>
            <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Changes</button>
          </form>
        `);
        document.getElementById("edit-copy-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(e.target).entries());
          const payload = {
            book_id: fd.book_id,
            accession_no: fd.accession_no.trim(),
            barcode: fd.barcode.trim(),
            status: fd.status
          };
          if ("shelf_location" in copy) payload.shelf_location = fd.location.trim();
          else payload.location = fd.location.trim();
          const { error } = await api.getClient().from("book_copies").update(payload).eq("id", copy.id);
          if (error) { showToast(error.message, "error"); return; }
          await api.logAudit("COPY_UPDATE", payload.accession_no, payload.barcode);
          showToast("Physical copy updated.", "success");
          closeModal();
          await loadAllData();
        });
      });
    });

    el.querySelectorAll("[data-print-barcode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openModal("Printable Barcode Label", `
          <div class="printable-area text-center p-4 border rounded-xl">
            <div class="text-xs font-bold text-navy-900 mb-1">Open E-Library</div>
            <div class="text-[11px] text-slate-600 mb-2">${escapeHtml(btn.dataset.bookTitle)}</div>
            <div class="flex justify-center">${generateBarcodeSvg(btn.dataset.printBarcode, 260, 56)}</div>
          </div>
          <button type="button" onclick="window.print()" class="mt-4 w-full py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold no-print">Print Label</button>
        `);
      });
    });
  }

  async function findBookCoverUrl(title, isbn = "") {
    const cleanIsbn = String(isbn || "").replace(/[^0-9Xx]/g, "").trim();
    const cleanTitle = String(title || "").trim();

    // 1) Exact ISBN match via Open Library Covers
    if (cleanIsbn.length >= 10) {
      try {
        const olUrl = `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg?default=false`;
        const head = await fetch(olUrl, { method: "HEAD" });
        if (head.ok) return `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`;
      } catch {}
      // 2) ISBN match via Google Books
      try {
        const r = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(cleanIsbn)}&maxResults=3`);
        if (r.ok) {
          const data = await r.json();
          const item = (data.items || []).find((i) => i.volumeInfo?.imageLinks?.thumbnail);
          const url = item?.volumeInfo?.imageLinks?.thumbnail;
          if (url) return url.replace(/^http:\/\//i, "https://").replace("&edge=curl", "");
        }
      } catch {}
    }

    // 3) Title search via Open Library
    const q = cleanTitle || cleanIsbn;
    if (!q) return "";
    try {
      const r = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=5`);
      if (r.ok) {
        const data = await r.json();
        const doc = (data.docs || []).find((d) => d.cover_i);
        if (doc?.cover_i) {
          return `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
        }
      }
    } catch {}

    // 4) Title search fallback via Google Books
    try {
      const r = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5`);
      if (r.ok) {
        const data = await r.json();
        const item = (data.items || []).find((i) => i.volumeInfo?.imageLinks?.thumbnail);
        const url = item?.volumeInfo?.imageLinks?.thumbnail;
        if (url) return url.replace(/^http:\/\//i, "https://").replace("&edge=curl", "");
      }
    } catch {}
    return "";
  }

  function renderDigital(el) {
    el.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div class="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>${state.digital.length} digital e-books &amp; resources</span>
          <span class="px-2.5 py-0.5 rounded-full bg-gold-100 text-navy-900 border border-gold-200 text-xs font-bold tabular-nums">Total Reads: ${state.digital.reduce((s, x) => s + Number(x.read_count || 0), 0).toLocaleString()}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="btn-export-digital-report" class="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-navy-900 text-xs font-semibold">Download Report (CSV)</button>
          <button type="button" id="btn-add-digital" class="px-4 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold">+ Add E-Book / Upload PDF</button>
        </div>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="bg-slate-50 border-b text-slate-700">
            <tr><th class="p-3 text-left">Title</th><th class="p-3 text-left">Category</th><th class="p-3 text-left">Access</th><th class="p-3 text-left">Storage</th><th class="p-3 text-center">Reads</th><th class="p-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            ${state.digital.map((d) => `<tr class="border-t border-slate-100">
              <td class="p-3 font-semibold text-navy-900">
                <div class="flex items-center gap-2.5">
                  ${d.cover_url ? `<img src="${escapeHtml(window.LMSUtils.safeUrl(d.cover_url))}" alt="" class="w-8 h-12 object-cover rounded border border-slate-200 shrink-0 bg-slate-100"/>` : `<div class="w-8 h-12 rounded border border-dashed border-slate-300 bg-slate-50 shrink-0 flex items-center justify-center text-[9px] text-slate-400">PDF</div>`}
                  <span>${escapeHtml(d.title)}</span>
                </div>
              </td>
              <td class="p-3">${escapeHtml(d.category || "—")}</td>
              <td class="p-3">${escapeHtml(d.access_level || "Public")}</td>
              <td class="p-3">${d.storage_path ? "Supabase Storage" : "External URL"}</td>
              <td class="p-3 text-center font-bold text-navy-900 tabular-nums">${Number(d.read_count || 0).toLocaleString()}</td>
              <td class="p-3 text-right whitespace-nowrap space-x-1">
                <button type="button" data-preview-pdf="${escapeHtml(d.id)}" class="px-2 py-1 rounded bg-navy-50 text-navy-900 hover:bg-navy-100 font-semibold">Read</button>
                <button type="button" data-edit-digital="${escapeHtml(d.id)}" class="px-2 py-1 rounded bg-sky-50 text-sky-700 hover:bg-sky-100 font-semibold">Edit</button>
                <button type="button" data-del-digital="${escapeHtml(d.id)}" class="px-2 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold">Delete</button>
              </td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;

    el.querySelector("#btn-export-digital-report")?.addEventListener("click", () => {
      const rows = state.digital.map((d) => ({
        Title: d.title || "",
        Category: d.category || "",
        Format: d.file_format || "PDF",
        "Access Level": d.access_level || "Public",
        Storage: d.storage_path ? "Supabase Storage" : "External URL",
        "Total Reads": Number(d.read_count || 0),
        "Created Date": d.created_at ? String(d.created_at).slice(0, 10) : ""
      }));
      exportCsv(`digital-ebooks-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    });
    el.querySelector("#btn-add-digital").addEventListener("click", () => {
      openModal("Add Digital Resource / Upload PDF", `
        <form id="new-digital-form" class="space-y-3 text-xs">
          <div><label class="font-semibold">Title *</label><input name="title" required class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div class="grid sm:grid-cols-2 gap-3">
            <div><label class="font-semibold">Category</label><input name="category" placeholder="E-Book" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Access Level</label><select name="access_level" class="w-full mt-1 px-3 py-2 border rounded-lg"><option>Public</option><option>Register Member</option><option>Faculty</option></select></div>
          </div>
          <div><label class="font-semibold">Link to Catalog Book (optional)</label>
            <select name="book_id" class="w-full mt-1 px-3 py-2 border rounded-lg">
              <option value="">— Standalone Resource —</option>
              ${state.books.filter((b) => !b.archived).map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)}</option>`).join("")}
            </select>
          </div>
          <div><label class="font-semibold">Upload PDF File (stored privately in Supabase Storage)</label><input id="digital-pdf-file" type="file" accept="application/pdf" class="w-full mt-1 text-xs"/></div>
          <div>
            <label class="font-semibold">Cover Image URL (optional)</label>
            <div class="flex gap-2 mt-1">
              <input id="add-dig-isbn" type="text" placeholder="ISBN (optional)" class="w-32 px-2.5 py-2 border rounded-lg font-mono"/>
              <input id="add-dig-cover" name="cover_url" type="url" placeholder="Cover URL or Find Cover" class="flex-1 px-3 py-2 border rounded-lg"/>
              <button type="button" id="btn-find-dig-cover" class="px-3 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold whitespace-nowrap">Find Cover</button>
            </div>
            <img id="add-dig-cover-preview" class="hidden mt-2 w-16 h-24 object-cover rounded-lg border border-slate-200" alt="Cover preview"/>
          </div>
          <div><label class="font-semibold">Or External PDF URL</label><input name="resource_url" type="url" placeholder="https://..." class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border rounded-lg"></textarea></div>
          <label class="flex items-center gap-2"><input type="checkbox" name="allow_download" /> Allow authorized download button</label>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Digital Resource</button>
        </form>
      `);
      document.getElementById("btn-find-dig-cover")?.addEventListener("click", async () => {
        const title = document.querySelector('#new-digital-form [name="title"]')?.value || "";
        const isbn = document.getElementById("add-dig-isbn")?.value || "";
        if (!title.trim() && !isbn.trim()) { showToast("Enter an ISBN or E-Book title first.", "warning"); return; }
        showToast("Searching Open Library & Google Books for cover...", "info");
        const url = await findBookCoverUrl(title, isbn);
        if (!url) { showToast("No cover found automatically. You can paste a cover URL manually.", "warning"); return; }
        document.getElementById("add-dig-cover").value = url;
        const prev = document.getElementById("add-dig-cover-preview");
        prev.src = url;
        prev.classList.remove("hidden");
        showToast("Book cover found!", "success");
      });
      document.getElementById("new-digital-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const file = document.getElementById("digital-pdf-file").files?.[0];
        let storagePath = null;
        try {
          if (file) {
            const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const { error: upErr } = await api.getClient().storage
              .from(window.LMS_CONFIG.STORAGE_BUCKET_EBOOKS || "ebooks")
              .upload(safeName, file, { contentType: "application/pdf" });
            if (upErr) throw upErr;
            storagePath = safeName;
          }
          const payload = {
            title: fd.get("title"),
            category: fd.get("category") || "E-Book",
            access_level: fd.get("access_level") || "Public",
            book_id: fd.get("book_id") || null,
            cover_url: String(fd.get("cover_url") || "").trim() || null,
            resource_url: fd.get("resource_url") || null,
            storage_path: storagePath,
            file_format: "PDF",
            file_size_bytes: file ? file.size : null,
            allow_download: fd.get("allow_download") === "on",
            allow_online_reading: true,
            description: fd.get("description") || null
          };
          const { error } = await api.getClient().from("digital_resources").insert(payload);
          if (error) throw error;
          showToast("Digital resource saved.", "success");
          closeModal();
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-preview-pdf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = state.digital.find((d) => d.id === btn.dataset.previewPdf);
        if (res) window.LMSPdfReader.open(res);
      });
    });
    el.querySelectorAll("[data-edit-digital]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = state.digital.find((x) => x.id === btn.dataset.editDigital);
        if (!d) return;
        const accessOptions = ["Public", "Register Member", "Faculty"];
        openModal(`Edit Digital E-Book — ${d.title}`, `
          <form id="edit-digital-form" class="space-y-3 text-xs">
            <div><label class="font-semibold">Title *</label><input name="title" required value="${escapeHtml(d.title || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div class="grid sm:grid-cols-2 gap-3">
              <div><label class="font-semibold">Category</label><input name="category" value="${escapeHtml(d.category || "")}" placeholder="E-Book" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
              <div><label class="font-semibold">Access Level</label><select name="access_level" class="w-full mt-1 px-3 py-2 border rounded-lg">
                ${accessOptions.map((lvl) => `<option ${(d.access_level || "Public") === lvl ? "selected" : ""}>${lvl}</option>`).join("")}
              </select></div>
            </div>
            <div><label class="font-semibold">Link to Catalog Book (optional)</label>
              <select name="book_id" class="w-full mt-1 px-3 py-2 border rounded-lg">
                <option value="">— Standalone Resource —</option>
                ${state.books.filter((b) => !b.archived).map((b) => `<option value="${escapeHtml(b.id)}" ${d.book_id === b.id ? "selected" : ""}>${escapeHtml(b.title)}</option>`).join("")}
              </select>
            </div>
            <div><label class="font-semibold">Replace PDF File in Supabase Storage (optional)</label><input id="edit-digital-pdf-file" type="file" accept="application/pdf" class="w-full mt-1 text-xs"/></div>
            <div><label class="font-semibold">Current Storage Path</label><input name="storage_path" value="${escapeHtml(d.storage_path || "")}" placeholder="e.g. 1735000000-book.pdf" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/><label class="inline-flex items-center gap-1.5 mt-1 text-[11px] text-rose-700"><input type="checkbox" name="remove_storage_file" /> Remove existing PDF file from Supabase Storage</label></div>
            <div>
              <label class="font-semibold">Cover Image URL (optional)</label>
              <div class="flex gap-2 mt-1">
                <input id="edit-dig-isbn" type="text" placeholder="ISBN (optional)" class="w-32 px-2.5 py-2 border rounded-lg font-mono"/>
                <input id="edit-dig-cover" name="cover_url" type="url" value="${escapeHtml(d.cover_url || "")}" placeholder="Cover URL or Find Cover" class="flex-1 px-3 py-2 border rounded-lg"/>
                <button type="button" id="btn-edit-find-dig-cover" class="px-3 py-2 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold whitespace-nowrap">Find Cover</button>
                <button type="button" id="btn-edit-rm-dig-cover" class="px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold whitespace-nowrap">Remove</button>
              </div>
              <img id="edit-dig-cover-preview" src="${escapeHtml(window.LMSUtils.safeUrl(d.cover_url || ""))}" class="${d.cover_url ? "" : "hidden "}mt-2 w-16 h-24 object-cover rounded-lg border border-slate-200" alt="Cover preview"/>
            </div>
            <div><label class="font-semibold">External PDF URL (optional)</label><input name="resource_url" type="url" value="${escapeHtml(d.resource_url || "")}" placeholder="https://..." class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border rounded-lg">${escapeHtml(d.description || "")}</textarea></div>
            <label class="flex items-center gap-2"><input type="checkbox" name="allow_download" ${d.allow_download ? "checked" : ""}/> Allow authorized download button</label>
            <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold">Save E-Book Changes</button>
          </form>
        `);
        document.getElementById("btn-edit-rm-dig-cover")?.addEventListener("click", () => {
          document.getElementById("edit-dig-cover").value = "";
          const prev = document.getElementById("edit-dig-cover-preview");
          if (prev) { prev.src = ""; prev.classList.add("hidden"); }
        });
        document.getElementById("btn-edit-find-dig-cover")?.addEventListener("click", async () => {
          const title = document.querySelector('#edit-digital-form [name="title"]')?.value || "";
          const isbn = document.getElementById("edit-dig-isbn")?.value || "";
          if (!title.trim() && !isbn.trim()) { showToast("Enter an ISBN or E-Book title first.", "warning"); return; }
          showToast("Searching Open Library & Google Books for cover...", "info");
          const url = await findBookCoverUrl(title, isbn);
          if (!url) { showToast("No cover found automatically. You can paste a cover URL manually.", "warning"); return; }
          document.getElementById("edit-dig-cover").value = url;
          const prev = document.getElementById("edit-dig-cover-preview");
          prev.src = url;
          prev.classList.remove("hidden");
          showToast("Book cover found!", "success");
        });
        document.getElementById("edit-digital-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const file = document.getElementById("edit-digital-pdf-file").files?.[0];
          let storagePath = String(fd.get("storage_path") || "").trim() || null;
          try {
            const bucketName = window.LMS_CONFIG.STORAGE_BUCKET_EBOOKS || "ebooks";
            const oldPath = d.storage_path || null;
            if (file) {
              const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
              const { error: upErr } = await api.getClient().storage
                .from(bucketName)
                .upload(safeName, file, { contentType: "application/pdf" });
              if (upErr) throw upErr;
              if (oldPath && oldPath !== safeName) {
                await api.getClient().storage.from(bucketName).remove([oldPath]).catch(() => {});
              }
              storagePath = safeName;
            } else if (fd.get("remove_storage_file") === "on" && oldPath) {
              await api.getClient().storage.from(bucketName).remove([oldPath]).catch(() => {});
              storagePath = null;
            }
            const payload = {
              title: fd.get("title"),
              category: fd.get("category") || "E-Book",
              access_level: fd.get("access_level") || "Public",
              book_id: fd.get("book_id") || null,
              cover_url: String(fd.get("cover_url") || "").trim() || null,
              resource_url: String(fd.get("resource_url") || "").trim() || null,
              storage_path: storagePath,
              file_size_bytes: file ? file.size : (d.file_size_bytes || null),
              allow_download: fd.get("allow_download") === "on",
              description: fd.get("description") || null
            };
            const { error } = await api.getClient().from("digital_resources").update(payload).eq("id", d.id);
            if (error) throw error;
            showToast("E-Book updated successfully.", "success");
            closeModal();
            await loadAllData();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    });

    el.querySelectorAll("[data-del-digital]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = state.digital.find((d) => d.id === btn.dataset.delDigital);
        if (!res || !confirm(`Move "${res.title}" to Recycle Bin?`)) return;
        try {
          await api.softDelete("digital_resources", res, "Removed digital resource");
          showToast("Moved to Recycle Bin.", "success");
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  function renderCirculation(el) {
    el.innerHTML = `
      <div class="grid lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm h-fit space-y-4">
          <h3 class="font-display font-bold text-base text-navy-900">Quick Checkout (Search ID &amp; Scan Barcode)</h3>
          <form id="checkout-form" class="space-y-4 text-xs">
            <div>
              <label class="font-semibold text-slate-700">1. Search Member (Name or ID Card / Code)</label>
              <input id="circ-member-search" type="search" placeholder="Type member name or DAL-..." class="w-full mt-1 px-3 py-2 border border-slate-300 rounded-xl"/>
              <select id="circ-member-select" name="member_id" required class="w-full mt-2 px-3 py-2 border border-slate-300 rounded-xl bg-slate-50"></select>
            </div>
            <div>
              <label class="font-semibold text-slate-700">2. Scan or Enter Book Barcode</label>
              <input id="circ-barcode-input" type="text" placeholder="Scan barcode (e.g., DAL-2026-00001)" required class="w-full mt-1 px-3 py-2.5 border-2 border-navy-200 focus:border-navy-700 rounded-xl font-mono text-sm"/>
              <div id="circ-barcode-match" class="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-500">Enter or scan a copy barcode to match the book.</div>
              <input type="hidden" id="circ-copy-id" name="copy_id" />
            </div>
            <button type="submit" class="w-full py-2.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-semibold transition">Check Out Book</button>
          </form>
        </div>
        <div class="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 class="font-display font-bold text-sm text-navy-900">All Loans &amp; Returns (${state.txns.length})</h3>
            <input id="circ-txn-search" type="search" placeholder="Filter loans..." class="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"/>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead class="bg-slate-50 border-b"><tr><th class="p-3 text-left">Txn</th><th class="p-3 text-left">Member</th><th class="p-3 text-left">Barcode</th><th class="p-3 text-left">Due Date</th><th class="p-3 text-left">Status</th><th class="p-3 text-right">Return</th></tr></thead>
              <tbody id="circ-txn-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const memSearch = el.querySelector("#circ-member-search");
    const memSelect = el.querySelector("#circ-member-select");
    const barcodeInput = el.querySelector("#circ-barcode-input");
    const barcodeMatch = el.querySelector("#circ-barcode-match");
    const copyIdInput = el.querySelector("#circ-copy-id");
    const txnSearch = el.querySelector("#circ-txn-search");
    const txnTbody = el.querySelector("#circ-txn-tbody");

    function populateMembers() {
      const q = memSearch.value.trim().toLowerCase();
      const filtered = state.members.filter((m) =>
        `${m.name_en || ""} ${m.name_kh || ""} ${m.membership_code || ""} ${m.student_staff_id || ""}`.toLowerCase().includes(q)
      );
      memSelect.innerHTML = filtered.length
        ? filtered.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.membership_code)} — ${escapeHtml(m.name_en)}${m.student_staff_id ? ` (${escapeHtml(m.student_staff_id)})` : ""}</option>`).join("")
        : `<option value="">No matching member found</option>`;
    }

    function matchBarcode() {
      const code = barcodeInput.value.trim().toLowerCase();
      copyIdInput.value = "";
      if (!code) {
        barcodeMatch.className = "mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-500";
        barcodeMatch.textContent = "Enter or scan a copy barcode to match the book.";
        return;
      }
      const copy = state.copies.find((c) => String(c.barcode || "").toLowerCase() === code || String(c.accession_no || "").toLowerCase() === code);
      if (!copy) {
        barcodeMatch.className = "mt-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold";
        barcodeMatch.textContent = `No physical copy found for barcode "${barcodeInput.value.trim()}".`;
        return;
      }
      const bk = state.books.find((b) => b.id === copy.book_id);
      const isAvail = String(copy.status || "").toLowerCase() === "available";
      copyIdInput.value = isAvail ? copy.id : "";
      barcodeMatch.className = isAvail
        ? "mt-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800"
        : "mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800";
      barcodeMatch.innerHTML = `<div class="font-bold">${escapeHtml(bk?.title || "Book")}</div><div>Copy: ${escapeHtml(copy.accession_no)} · Status: <strong>${escapeHtml(copy.status)}</strong></div>`;
    }

    function renderTxnRows() {
      const q = txnSearch.value.trim().toLowerCase();
      const rows = state.txns.filter((t) => {
        const mem = state.members.find((m) => m.id === t.member_id);
        const cp = state.copies.find((c) => c.id === t.copy_id);
        return `${t.txn_code || ""} ${mem?.name_en || ""} ${mem?.membership_code || ""} ${cp?.barcode || ""} ${t.status || ""}`.toLowerCase().includes(q);
      });
      txnTbody.innerHTML = rows.map((t) => {
        const mem = state.members.find((m) => m.id === t.member_id);
        const cp = state.copies.find((c) => c.id === t.copy_id);
        const isBorrowed = String(t.status).toLowerCase() === "borrowed";
        return `<tr class="border-t border-slate-100">
          <td class="p-3 font-mono">${escapeHtml(t.txn_code)}</td>
          <td class="p-3">${escapeHtml(mem?.name_en || "Member")}<div class="text-[10px] text-slate-400 font-mono">${escapeHtml(mem?.membership_code || "")}</div></td>
          <td class="p-3 font-mono">${escapeHtml(cp?.barcode || "—")}</td>
          <td class="p-3">${formatDate(t.due_date)}</td>
          <td class="p-3"><span class="px-2 py-0.5 rounded-full font-semibold ${isBorrowed ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}">${escapeHtml(t.status)}</span></td>
          <td class="p-3 text-right">${isBorrowed ? `<button type="button" data-return-txn="${escapeHtml(t.id)}" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Return</button>` : "—"}</td>
        </tr>`;
      }).join("") || `<tr><td colspan="6" class="p-6 text-center text-slate-500">No matching loans.</td></tr>`;

      txnTbody.querySelectorAll("[data-return-txn]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            const { error } = await api.getClient().rpc("return_book", { p_txn_id: btn.dataset.returnTxn, p_condition: "Good" });
            if (error) throw error;
            showToast("Book returned and copy marked available.", "success");
            await loadAllData();
          } catch (err) { showToast(err.message, "error"); }
        });
      });
    }

    memSearch.addEventListener("input", populateMembers);
    barcodeInput.addEventListener("input", matchBarcode);
    txnSearch.addEventListener("input", renderTxnRows);
    populateMembers();
    renderTxnRows();

    el.querySelector("#checkout-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      matchBarcode();
      if (!memSelect.value) { showToast("Please select a valid member.", "warning"); return; }
      if (!copyIdInput.value) { showToast("Please scan an Available book copy barcode.", "warning"); return; }
      try {
        const { error } = await api.getClient().rpc("checkout_book", {
          p_member_id: memSelect.value,
          p_copy_id: copyIdInput.value
        });
        if (error) throw error;
        showToast("Book checked out successfully.", "success");
        await loadAllData();
      } catch (err) { showToast(err.message, "error"); }
    });
  }

  function renderMembers(el) {
    el.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div class="flex items-center gap-3 flex-1 min-w-[240px]">
          <input id="member-search-input" type="search" placeholder="Search member by name, ID card, code, email, or phone..." class="flex-1 max-w-md px-3.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"/>
          <span class="text-xs text-slate-500 whitespace-nowrap">${state.members.length} members</span>
        </div>
        <button type="button" id="btn-add-member" class="px-4 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold">+ Add Member</button>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="bg-slate-50 border-b text-slate-700">
            <tr><th class="p-3 text-left">Code / ID</th><th class="p-3 text-left">Name (EN / KH)</th><th class="p-3 text-left">Contact</th><th class="p-3 text-left">Type</th><th class="p-3 text-left">Status</th><th class="p-3 text-right">Actions</th></tr>
          </thead>
          <tbody id="members-tbody"></tbody>
        </table>
      </div>
    `;

    const tbody = el.querySelector("#members-tbody");
    const searchInput = el.querySelector("#member-search-input");

    function renderRows() {
      const q = searchInput.value.trim().toLowerCase();
      const rows = state.members.filter((m) =>
        `${m.membership_code || ""} ${m.student_staff_id || ""} ${m.name_en || ""} ${m.name_kh || ""} ${m.email || ""} ${m.phone || ""} ${m.member_type || ""} ${m.status || ""}`.toLowerCase().includes(q)
      );
      tbody.innerHTML = rows.length ? rows.map((m) => {
        const isActive = String(m.status || "Active").toLowerCase() === "active";
        return `<tr class="border-t border-slate-100 hover:bg-slate-50">
          <td class="p-3 font-mono font-semibold text-navy-900">${escapeHtml(m.membership_code)}${m.student_staff_id ? `<div class="text-[10px] text-slate-400">ID: ${escapeHtml(m.student_staff_id)}</div>` : ""}</td>
          <td class="p-3 font-semibold"><button type="button" data-member-frame="${escapeHtml(m.id)}" class="text-left text-navy-900 hover:text-gold-600 hover:underline font-bold transition">${escapeHtml(m.name_en)}</button>${m.name_kh ? `<div class="text-[11px] font-normal text-slate-500">${escapeHtml(m.name_kh)}</div>` : ""}</td>
          <td class="p-3">${escapeHtml(m.email || "—")}${m.phone ? `<div class="text-[10px] text-slate-400">${escapeHtml(m.phone)}</div>` : ""}</td>
          <td class="p-3">${escapeHtml(m.member_type || "Member")}</td>
          <td class="p-3"><span class="px-2 py-0.5 rounded-full font-semibold ${isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}">${escapeHtml(m.status || "Active")}</span></td>
          <td class="p-3 text-right whitespace-nowrap space-x-1">
            <button type="button" data-member-edit="${escapeHtml(m.id)}" class="px-2 py-1 rounded bg-sky-50 text-sky-700 hover:bg-sky-100 font-semibold">Edit</button>
            <button type="button" data-member-history="${escapeHtml(m.id)}" class="px-2 py-1 rounded bg-gold-100 text-navy-900 hover:bg-gold-200 font-semibold">History</button>
            <button type="button" data-member-card="${escapeHtml(m.id)}" class="px-2 py-1 rounded bg-navy-50 text-navy-900 hover:bg-navy-100 font-semibold">Card</button>
            <button type="button" data-del-member="${escapeHtml(m.id)}" class="px-2 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold">Delete</button>
          </td>
        </tr>`;
      }).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No matching members found.</td></tr>`;

      tbody.querySelectorAll("[data-member-frame]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const m = state.members.find((x) => x.id === btn.dataset.memberFrame);
          if (!m) return;
          const mTxns = state.txns.filter((t) => t.member_id === m.id);
          const mResvs = state.reservations.filter((r) => r.member_id === m.id);
          const mFines = state.fines.filter((f) => f.member_id === m.id);
          const isSuper = api.isSuperAdmin();
          const activeLoansCount = mTxns.filter((t) => String(t.status).toLowerCase() === "borrowed").length;
          const unpaidTotal = mFines.filter((f) => String(f.status).toLowerCase() !== "paid")
            .reduce((s, f) => s + Number(f.amount_usd || 0) - Number(f.paid_usd || 0), 0);

          openModal(`Member Profile Frame — ${m.name_en}`, `
            <div class="space-y-4 text-xs">
              <div class="bg-gradient-to-r from-navy-950 to-navy-800 text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div class="text-[10px] uppercase tracking-widest text-gold-400 font-bold">${escapeHtml(m.member_type || "Member")} · ${escapeHtml(m.status || "Active")}</div>
                  <div class="font-display text-xl font-bold mt-0.5">${escapeHtml(m.name_en)}</div>
                  ${m.name_kh ? `<div class="text-sm text-slate-200">${escapeHtml(m.name_kh)}</div>` : ""}
                  <div class="font-mono text-xs text-gold-300 mt-1">Member ID: ${escapeHtml(m.membership_code)}</div>
                </div>
                <div class="grid grid-cols-3 gap-2 text-center">
                  <div class="bg-white/10 rounded-xl px-3 py-2"><div class="text-base font-extrabold">${activeLoansCount}</div><div class="text-[10px] text-slate-300">Active</div></div>
                  <div class="bg-white/10 rounded-xl px-3 py-2"><div class="text-base font-extrabold">${mResvs.length}</div><div class="text-[10px] text-slate-300">Holds</div></div>
                  <div class="bg-white/10 rounded-xl px-3 py-2"><div class="text-base font-extrabold">${formatCurrency(unpaidTotal, state.settings.khr_rate).usd}</div><div class="text-[10px] text-slate-300">Fines</div></div>
                </div>
              </div>

              <div class="grid sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div><span class="text-slate-500">Student / Staff ID:</span> <strong class="font-mono">${escapeHtml(m.student_staff_id || "—")}</strong></div>
                <div><span class="text-slate-500">Email:</span> <strong>${escapeHtml(m.email || "—")}</strong></div>
                <div><span class="text-slate-500">Phone:</span> <strong>${escapeHtml(m.phone || "—")}</strong></div>
                <div><span class="text-slate-500">Login Password:</span> <strong class="font-mono">${(m.password_hash || m.login_password) ? "Hashed & Protected (bcrypt)" : "Not set"}</strong></div>
              </div>

              <div class="flex flex-wrap gap-2">
                <button type="button" id="mf-edit" class="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold">Edit Member${isSuper ? " & Password" : ""}</button>
                <button type="button" id="mf-card" class="px-3.5 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-bold">View / Print Card</button>
                <button type="button" id="mf-del" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold ml-auto">Delete Member</button>
              </div>

              <div>
                <h4 class="font-bold text-navy-900 mb-2">Borrowing &amp; Loan History (${mTxns.length})</h4>
                ${mTxns.length ? `<div class="max-h-48 overflow-y-auto border rounded-xl"><table class="w-full"><thead class="bg-slate-50 sticky top-0"><tr><th class="p-2 text-left">Txn</th><th class="p-2 text-left">Book</th><th class="p-2 text-left">Due</th><th class="p-2 text-left">Status</th></tr></thead><tbody>
                  ${mTxns.map((t) => {
                    const bk = state.books.find((b) => b.id === t.book_id);
                    return `<tr class="border-t"><td class="p-2 font-mono">${escapeHtml(t.txn_code)}</td><td class="p-2">${escapeHtml(bk?.title || "Book")}</td><td class="p-2">${formatDate(t.due_date)}</td><td class="p-2 font-semibold">${escapeHtml(t.status)}</td></tr>`;
                  }).join("")}
                </tbody></table></div>` : `<p class="text-slate-500">No borrowing history yet.</p>`}
              </div>

              <div class="grid sm:grid-cols-2 gap-3">
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>Reservations / Holds (${mResvs.length})</strong><div class="mt-1 text-slate-600">${mResvs.length ? mResvs.map((r) => `${escapeHtml(state.books.find((b) => b.id === r.book_id)?.title || "Book")} — ${escapeHtml(r.status)}`).join("<br/>") : "None"}</div></div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>Fines (${mFines.length})</strong><div class="mt-1 text-slate-600">${mFines.length ? mFines.map((f) => `${formatCurrency(f.amount_usd, state.settings.khr_rate).usd} (${escapeHtml(f.status)})`).join("<br/>") : "None"}</div></div>
              </div>
            </div>
          `);

          document.getElementById("mf-edit")?.addEventListener("click", () => {
            tbody.querySelector(`[data-member-edit="${m.id}"]`)?.click();
          });
          document.getElementById("mf-card")?.addEventListener("click", () => {
            tbody.querySelector(`[data-member-card="${m.id}"]`)?.click();
          });
          document.getElementById("mf-del")?.addEventListener("click", () => {
            tbody.querySelector(`[data-del-member="${m.id}"]`)?.click();
          });
        });
      });

      tbody.querySelectorAll("[data-member-edit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const m = state.members.find((x) => x.id === btn.dataset.memberEdit);
          if (!m) return;
          openModal(`Update Member — ${m.membership_code}`, `
            <form id="edit-member-form" class="grid sm:grid-cols-2 gap-3 text-xs">
              <div><label class="font-semibold">Full Name (English) *</label><input name="name_en" required value="${escapeHtml(m.name_en || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
              <div><label class="font-semibold">Full Name (Khmer)</label><input name="name_kh" value="${escapeHtml(m.name_kh || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
              <div><label class="font-semibold">Student / Staff ID Card</label><input name="student_staff_id" value="${escapeHtml(m.student_staff_id || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
              <div><label class="font-semibold">Email</label><input name="email" type="email" value="${escapeHtml(m.email || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
              <div><label class="font-semibold">Phone</label><input name="phone" value="${escapeHtml(m.phone || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
              <div><label class="font-semibold">Member Type</label><select name="member_type" class="w-full mt-1 px-3 py-2 border rounded-lg">
                ${["Student", "Faculty", "Staff", "General Reader", "Researcher", "Alumni"].map((t) => `<option ${m.member_type === t ? "selected" : ""}>${t}</option>`).join("")}
              </select></div>
              <div><label class="font-semibold">Account Status</label><select name="status" class="w-full mt-1 px-3 py-2 border rounded-lg">
                ${["Active", "Suspended", "Inactive"].map((s) => `<option ${(m.status || "Active") === s ? "selected" : ""}>${s}</option>`).join("")}
              </select></div>
              <div>
                <label class="font-semibold">Login Password ${api.isSuperAdmin() ? "" : `<span class="text-[10px] text-amber-700 font-normal">(Super Admin only)</span>`}</label>
                ${api.isSuperAdmin()
                  ? `<input name="new_password" type="text" placeholder="Leave blank to keep current" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono font-bold"/>`
                  : `<input value="Protected (Super Admin only)" disabled class="w-full mt-1 px-3 py-2 border rounded-lg font-mono bg-slate-100 text-slate-500 cursor-not-allowed"/>`
                }
              </div>
              <div class="sm:col-span-2 pt-2"><button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold">Save Member Changes</button></div>
            </form>
          `);
          document.getElementById("edit-member-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const payload = Object.fromEntries(new FormData(e.target).entries());
            const newPw = String(payload.new_password || "").trim();
            delete payload.new_password;
            delete payload.login_password;
            const { error } = await api.getClient().from("members").update(payload).eq("id", m.id);
            if (error) { showToast(error.message, "error"); return; }
            if (api.isSuperAdmin() && newPw) {
              const { data: pwRes, error: pwErr } = await api.getClient().rpc("set_member_password", {
                p_member_id: m.id,
                p_new_password: newPw
              });
              if (pwErr || !pwRes?.ok) {
                showToast(pwErr?.message || pwRes?.error || "Member updated, but password reset failed.", "warning");
              }
            }
            await api.logAudit("MEMBER_UPDATE", m.membership_code, payload.name_en);
            showToast("Member information updated.", "success");
            closeModal();
            await loadAllData();
          });
        });
      });

      tbody.querySelectorAll("[data-member-history]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const m = state.members.find((x) => x.id === btn.dataset.memberHistory);
          if (!m) return;
          const mTxns = state.txns.filter((t) => t.member_id === m.id);
          const mResvs = state.reservations.filter((r) => r.member_id === m.id);
          const mFines = state.fines.filter((f) => f.member_id === m.id);
          openModal(`Member History — ${m.name_en}`, `
            <div class="space-y-4 text-xs">
              <div class="grid sm:grid-cols-2 gap-3 p-4 rounded-xl bg-navy-50 border border-navy-100">
                <div><span class="text-slate-500">Name (EN/KH):</span> <strong>${escapeHtml(m.name_en)}</strong> ${m.name_kh ? `/ ${escapeHtml(m.name_kh)}` : ""}</div>
                <div><span class="text-slate-500">Member Code:</span> <strong class="font-mono">${escapeHtml(m.membership_code)}</strong></div>
                <div><span class="text-slate-500">Email:</span> ${escapeHtml(m.email || "—")}</div>
                <div><span class="text-slate-500">Phone:</span> ${escapeHtml(m.phone || "—")}</div>
                <div><span class="text-slate-500">Type:</span> ${escapeHtml(m.member_type || "Member")}</div>
                <div><span class="text-slate-500">Status:</span> <strong>${escapeHtml(m.status || "Active")}</strong></div>
              </div>
              <div>
                <h4 class="font-bold text-navy-900 mb-2">Borrowing &amp; Loan History (${mTxns.length})</h4>
                ${mTxns.length ? `<table class="w-full border border-slate-200"><thead class="bg-slate-50"><tr><th class="p-2 text-left">Txn</th><th class="p-2 text-left">Book</th><th class="p-2 text-left">Due</th><th class="p-2 text-left">Status</th></tr></thead><tbody>
                  ${mTxns.map((t) => {
                    const bk = state.books.find((b) => b.id === t.book_id);
                    return `<tr class="border-t"><td class="p-2 font-mono">${escapeHtml(t.txn_code)}</td><td class="p-2">${escapeHtml(bk?.title || "Book")}</td><td class="p-2">${formatDate(t.due_date)}</td><td class="p-2 font-semibold">${escapeHtml(t.status)}</td></tr>`;
                  }).join("")}
                </tbody></table>` : `<p class="text-slate-500">No borrowing history yet.</p>`}
              </div>
              <div class="grid sm:grid-cols-2 gap-3">
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>Reservations (${mResvs.length})</strong><div class="mt-1 text-slate-600">${mResvs.length ? mResvs.map((r) => `${escapeHtml(r.status)} (${formatDate(r.request_date)})`).join(", ") : "None"}</div></div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>Fines (${mFines.length})</strong><div class="mt-1 text-slate-600">${mFines.length ? mFines.map((f) => `${formatCurrency(f.amount_usd, state.settings.khr_rate).usd} (${escapeHtml(f.status)})`).join(", ") : "None"}</div></div>
              </div>
            </div>
          `);
        });
      });

      tbody.querySelectorAll("[data-member-card]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const m = state.members.find((x) => x.id === btn.dataset.memberCard);
          if (!m) return;
          openModal("Digital Member Card", `
            <div class="printable-area bg-navy-900 text-white rounded-xl p-6 flex items-center justify-between gap-4">
              <div class="space-y-1">
                <div class="text-[11px] uppercase tracking-wider text-gold-400 font-bold">Open E-Library</div>
                <div class="text-lg font-bold">${escapeHtml(m.name_en)}</div>
                ${m.name_kh ? `<div class="text-sm text-slate-200">${escapeHtml(m.name_kh)}</div>` : ""}
                <div class="text-xs font-mono text-gold-100">${escapeHtml(m.membership_code)}</div>
                <div class="pt-2 bg-white p-1 rounded inline-block">${generateBarcodeSvg(m.membership_code, 180, 38)}</div>
              </div>
              <div class="bg-white p-2 rounded-lg shrink-0">${generateQrSvg(m.membership_code, 84)}</div>
            </div>
            <button type="button" onclick="window.print()" class="mt-4 w-full py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold no-print">Print Member Card</button>
          `);
        });
      });

      tbody.querySelectorAll("[data-del-member]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const m = state.members.find((x) => x.id === btn.dataset.delMember);
          if (!m || !confirm(`Move member "${m.name_en}" to Recycle Bin?`)) return;
          try {
            await api.softDelete("members", m, "Member deleted by admin");
            showToast("Member moved to Recycle Bin (restorable anytime).", "success");
            await loadAllData();
          } catch (err) { showToast(err.message, "error"); }
        });
      });
    }

    searchInput.addEventListener("input", renderRows);
    renderRows();

    el.querySelector("#btn-add-member").addEventListener("click", () => {
      const autoMemberId = nextSequentialMemberId();
      const autoPassword = generateStrongPassword(10);
      openModal("Add New Member (Auto-Generated Login)", `
        <form id="new-member-form" class="grid sm:grid-cols-2 gap-3 text-xs">
          <div class="sm:col-span-2 p-3 rounded-xl bg-gold-100/80 border border-gold-500/30 text-navy-900">
            <strong>System-Generated Member Login:</strong> A unique Member ID and password are ready below. You can print or copy the slip right after saving.
          </div>
          <div><label class="font-semibold">Auto Member ID *</label><input name="membership_code" required value="${autoMemberId}" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono font-bold bg-slate-50"/></div>
          <div><label class="font-semibold">Strong Auto Password (ready to login) *</label><input name="login_password" required value="${autoPassword}" ${api.isSuperAdmin() ? "" : "readonly"} class="w-full mt-1 px-3 py-2 border rounded-lg font-mono font-bold bg-slate-50"/></div>
          <div><label class="font-semibold">Full Name (English) *</label><input name="name_en" required placeholder="Full Name (English)" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Full Name (Khmer)</label><input name="name_kh" placeholder="Full Name (Khmer)" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Student / Staff ID Card</label><input name="student_staff_id" placeholder="Optional ID card number" class="w-full mt-1 px-3 py-2 border rounded-lg font-mono"/></div>
          <div><label class="font-semibold">Member Type</label><select name="member_type" class="w-full mt-1 px-3 py-2 border rounded-lg"><option>Student</option><option>Faculty</option><option>Staff</option><option>General Reader</option><option>Researcher</option><option>Alumni</option></select></div>
          <div><label class="font-semibold">Email (optional)</label><input name="email" type="email" placeholder="Optional email" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Phone (optional)</label><input name="phone" placeholder="Phone number" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <button type="submit" class="sm:col-span-2 py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold mt-1">Create Member &amp; Show Login Slip</button>
        </form>
      `);
      document.getElementById("new-member-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        payload.membership_code = String(payload.membership_code || "").trim();
        const plainPassword = String(payload.login_password || "").trim();
        delete payload.login_password;
        payload.status = "Active";
        const { data: created, error } = await api.getClient().from("members").insert(payload).select().single();
        if (error) {
          showToast(error.message, "error");
          return;
        }
        const { data: pwRes, error: pwErr } = await api.getClient().rpc("set_member_password", {
          p_member_id: created.id,
          p_new_password: plainPassword
        });
        if (pwErr || !pwRes?.ok) {
          showToast("Member created, but password hashing failed: " + (pwErr?.message || pwRes?.error || "Run sql/012_v20_security_hardening.sql"), "warning");
        }
        payload.login_password = plainPassword;
        await loadAllData();
        openModal("Member Login Credential Slip", `
          <div class="printable-area space-y-4 text-xs">
            <div class="bg-navy-900 text-white rounded-2xl p-6 space-y-3">
              <div class="text-[11px] uppercase tracking-widest text-gold-400 font-bold">Open E-Library — Member Login</div>
              <div class="text-lg font-bold">${escapeHtml(payload.name_en)}</div>
              <div class="grid grid-cols-2 gap-3 pt-2 border-t border-white/15">
                <div>
                  <div class="text-[10px] text-slate-300 uppercase">Member ID (Username)</div>
                  <div class="text-base font-mono font-extrabold text-gold-300 mt-0.5">${escapeHtml(payload.membership_code)}</div>
                </div>
                <div>
                  <div class="text-[10px] text-slate-300 uppercase">Password</div>
                  <div class="text-base font-mono font-extrabold text-white mt-0.5">${escapeHtml(payload.login_password)}</div>
                </div>
              </div>
              <p class="text-[11px] text-slate-300 pt-1">Use this Member ID and password on the public library website under <strong>Sign In</strong>.</p>
            </div>
            <div class="flex flex-wrap gap-2 no-print">
              <button type="button" id="copy-cred-btn" class="flex-1 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold">Copy Login Details</button>
              <button type="button" onclick="window.print()" class="flex-1 py-2.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-bold">Print Slip</button>
            </div>
          </div>
        `);
        document.getElementById("copy-cred-btn")?.addEventListener("click", () => {
          const text = `Open E-Library Login\nName: ${payload.name_en}\nMember ID: ${payload.membership_code}\nPassword: ${payload.login_password}`;
          navigator.clipboard?.writeText(text).then(() => showToast("Login details copied!", "success"));
        });
      });
    });
  }

  function renderAcquisitions(el) {
    el.innerHTML = `
      <div class="flex items-center justify-between mb-4">
        <span class="text-sm text-slate-600">${state.acquisitions.length} acquisition &amp; donation records</span>
        <button type="button" id="btn-add-acq" class="px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-semibold">+ Record Acquisition / Donation</button>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="bg-slate-50 border-b"><tr><th class="p-3 text-left">Ref No</th><th class="p-3 text-left">Type</th><th class="p-3 text-left">Supplier / Donor</th><th class="p-3 text-left">Qty</th><th class="p-3 text-left">Cost (USD)</th><th class="p-3 text-left">Date</th><th class="p-3 text-right">Actions</th></tr></thead>
          <tbody>
            ${state.acquisitions.length ? state.acquisitions.map((a) => `<tr class="border-t hover:bg-slate-50">
              <td class="p-3 font-mono">${escapeHtml(a.ref_no)}</td>
              <td class="p-3 font-semibold">${escapeHtml(a.acquisition_type)}</td>
              <td class="p-3">${escapeHtml(a.supplier_name || a.donor_name || "—")}</td>
              <td class="p-3">${Number(a.quantity || 0)}</td>
              <td class="p-3">${formatCurrency(a.total_cost_usd, state.settings.khr_rate).usd}</td>
              <td class="p-3">${formatDate(a.acquired_date)}</td>
              <td class="p-3 text-right whitespace-nowrap space-x-1">
                <button type="button" data-edit-acq="${escapeHtml(a.id)}" class="px-2 py-1 rounded bg-sky-50 text-sky-700 hover:bg-sky-100 font-semibold">Edit</button>
                <button type="button" data-del-acq="${escapeHtml(a.id)}" class="px-2 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold">Delete</button>
              </td>
            </tr>`).join("") : `<tr><td colspan="7" class="p-6 text-center text-slate-500">No acquisition or donation records yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    el.querySelectorAll("[data-edit-acq]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = state.acquisitions.find((x) => x.id === btn.dataset.editAcq);
        if (!a) return;
        openModal(`Edit Record — ${a.ref_no}`, `
          <form id="edit-acq-form" class="space-y-3 text-xs">
            <select name="acquisition_type" class="w-full px-3 py-2 border rounded-lg">
              ${["Purchase", "Donation", "Exchange"].map((t) => `<option ${a.acquisition_type === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
            <input name="supplier_name" value="${escapeHtml(a.supplier_name || a.donor_name || "")}" placeholder="Supplier or Donor Name" required class="w-full px-3 py-2 border rounded-lg"/>
            <input name="invoice_no" value="${escapeHtml(a.invoice_no || "")}" placeholder="Invoice / Receipt No (optional)" class="w-full px-3 py-2 border rounded-lg"/>
            <div class="grid grid-cols-2 gap-3">
              <input name="quantity" type="number" min="1" value="${Number(a.quantity || 1)}" class="w-full px-3 py-2 border rounded-lg"/>
              <input name="total_cost_usd" type="number" step="0.01" min="0" value="${Number(a.total_cost_usd || 0)}" class="w-full px-3 py-2 border rounded-lg"/>
            </div>
            <textarea name="notes" rows="2" placeholder="Notes" class="w-full px-3 py-2 border rounded-lg">${escapeHtml(a.notes || "")}</textarea>
            <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Changes</button>
          </form>
        `);
        document.getElementById("edit-acq-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const type = fd.get("acquisition_type");
          const payload = {
            acquisition_type: type,
            supplier_name: type === "Donation" ? null : fd.get("supplier_name"),
            donor_name: type === "Donation" ? fd.get("supplier_name") : null,
            invoice_no: fd.get("invoice_no") || null,
            quantity: Number(fd.get("quantity") || 1),
            total_cost_usd: Number(fd.get("total_cost_usd") || 0),
            notes: fd.get("notes") || null
          };
          const { error } = await api.getClient().from("acquisitions").update(payload).eq("id", a.id);
          if (error) { showToast(error.message, "error"); return; }
          showToast("Acquisition record updated.", "success");
          closeModal();
          await loadAllData();
        });
      });
    });

    el.querySelectorAll("[data-del-acq]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const a = state.acquisitions.find((x) => x.id === btn.dataset.delAcq);
        if (!a || !confirm(`Move record "${a.ref_no}" to Recycle Bin?`)) return;
        try {
          await api.softDelete("acquisitions", a, "Deleted acquisition record");
          showToast("Record moved to Recycle Bin.", "success");
          await loadAllData();
        } catch (err) { showToast(err.message, "error"); }
      });
    });

    el.querySelector("#btn-add-acq").addEventListener("click", () => {
      openModal("Record Acquisition or Donation", `
        <form id="acq-form" class="space-y-3 text-xs">
          <select name="acquisition_type" class="w-full px-3 py-2 border rounded-lg"><option>Purchase</option><option>Donation</option><option>Exchange</option></select>
          <input name="supplier_name" placeholder="Supplier or Donor Name" required class="w-full px-3 py-2 border rounded-lg"/>
          <input name="invoice_no" placeholder="Invoice / Receipt No (optional)" class="w-full px-3 py-2 border rounded-lg"/>
          <div class="grid grid-cols-2 gap-3">
            <input name="quantity" type="number" min="1" value="1" class="w-full px-3 py-2 border rounded-lg"/>
            <input name="total_cost_usd" type="number" step="0.01" min="0" value="0" class="w-full px-3 py-2 border rounded-lg"/>
          </div>
          <textarea name="notes" rows="2" placeholder="Notes" class="w-full px-3 py-2 border rounded-lg"></textarea>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Record</button>
        </form>
      `);
      document.getElementById("acq-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const type = fd.get("acquisition_type");
        const payload = {
          ref_no: `ACQ-${Date.now().toString().slice(-6)}`,
          acquisition_type: type,
          supplier_name: type === "Donation" ? null : fd.get("supplier_name"),
          donor_name: type === "Donation" ? fd.get("supplier_name") : null,
          invoice_no: fd.get("invoice_no") || null,
          quantity: Number(fd.get("quantity") || 1),
          total_cost_usd: Number(fd.get("total_cost_usd") || 0),
          notes: fd.get("notes") || null
        };
        const { error } = await api.getClient().from("acquisitions").insert(payload);
        if (error) { showToast(error.message, "error"); return; }
        showToast("Acquisition record saved.", "success");
        closeModal();
        await loadAllData();
      });
    });
  }

  function renderAnnouncements(el) {
    el.innerHTML = `
      <div class="flex items-center justify-between mb-4">
        <span class="text-sm text-slate-600">${state.announcements.length} published announcements</span>
        <button type="button" id="btn-add-ann" class="px-4 py-2 rounded-xl bg-navy-900 text-white text-xs font-semibold">+ Post Announcement</button>
      </div>
      <div class="space-y-3">
        ${state.announcements.length ? state.announcements.map((a) => `<div class="bg-white p-4 rounded-2xl border border-slate-200 flex items-start justify-between gap-4">
          <div class="flex items-start gap-4 min-w-0">
            ${a.poster_url ? `<img src="${escapeHtml(window.LMSUtils.safeUrl(a.poster_url))}" alt="Poster" class="w-24 h-28 object-cover rounded-xl border border-slate-200 shrink-0 bg-slate-100"/>` : ""}
            <div class="min-w-0">
              <div class="font-bold text-sm text-navy-900">${escapeHtml(a.title)}</div>
              ${a.title_kh ? `<div class="text-xs text-slate-500 mt-0.5">${escapeHtml(a.title_kh)}</div>` : ""}
              <p class="text-xs text-slate-600 mt-1">${escapeHtml(a.body)}</p>
              <div class="text-[11px] text-slate-400 mt-1.5">Published: ${formatDate(a.published_date)}${a.poster_url ? " · Includes Poster" : ""}</div>
            </div>
          </div>
          <div class="flex gap-1.5 shrink-0">
            <button type="button" data-edit-ann="${escapeHtml(a.id)}" class="px-3 py-1.5 rounded-lg bg-sky-50 text-sky-700 hover:bg-sky-100 text-xs font-semibold">Edit</button>
            <button type="button" data-del-ann="${escapeHtml(a.id)}" class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold">Delete</button>
          </div>
        </div>`).join("") : `<div class="text-sm text-slate-500 bg-white p-6 rounded-xl border">No announcements posted yet.</div>`}
      </div>
    `;
    el.querySelector("#btn-add-ann").addEventListener("click", () => {
      openModal("Post Announcement", `
        <form id="ann-form" class="space-y-3 text-xs">
          <div><label class="font-semibold">Title (English) *</label><input name="title" required placeholder="Announcement title" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Title (Khmer)</label><input name="title_kh" placeholder="Optional Khmer title" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Poster Image URL (optional)</label><input name="poster_url" type="url" placeholder="https://example.com/poster.jpg" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Announcement Text *</label><textarea name="body" required rows="3" placeholder="Announcement message" class="w-full mt-1 px-3 py-2 border rounded-lg"></textarea></div>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Publish</button>
        </form>
      `);
      document.getElementById("ann-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        payload.poster_url = payload.poster_url?.trim() || null;
        payload.published_date = new Date().toISOString().slice(0, 10);
        const { error } = await api.getClient().from("announcements").insert(payload);
        if (error) { showToast(error.message, "error"); return; }
        showToast("Announcement published.", "success");
        closeModal();
        await loadAllData();
      });
    });
    el.querySelectorAll("[data-edit-ann]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = state.announcements.find((x) => x.id === btn.dataset.editAnn);
        if (!a) return;
        openModal("Edit Announcement", `
          <form id="edit-ann-form" class="space-y-3 text-xs">
            <div><label class="font-semibold">Title (English) *</label><input name="title" required value="${escapeHtml(a.title || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Title (Khmer)</label><input name="title_kh" value="${escapeHtml(a.title_kh || "")}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Poster Image URL (optional)</label><input name="poster_url" type="url" value="${escapeHtml(a.poster_url || "")}" placeholder="https://example.com/poster.jpg" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
            <div><label class="font-semibold">Announcement Text *</label><textarea name="body" required rows="3" class="w-full mt-1 px-3 py-2 border rounded-lg">${escapeHtml(a.body || "")}</textarea></div>
            <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Changes</button>
          </form>
        `);
        document.getElementById("edit-ann-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const payload = Object.fromEntries(new FormData(e.target).entries());
          payload.poster_url = payload.poster_url?.trim() || null;
          const { error } = await api.getClient().from("announcements").update(payload).eq("id", a.id);
          if (error) { showToast(error.message, "error"); return; }
          showToast("Announcement updated.", "success");
          closeModal();
          await loadAllData();
        });
      });
    });
    el.querySelectorAll("[data-del-ann]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ann = state.announcements.find((x) => x.id === btn.dataset.delAnn);
        if (!ann || !confirm(`Delete announcement "${ann.title}"?`)) return;
        try {
          await api.softDelete("announcements", ann, "Deleted announcement");
          showToast("Announcement moved to Recycle Bin.", "success");
          await loadAllData();
        } catch (err) { showToast(err.message, "error"); }
      });
    });
  }

  function renderReports(el) {
    el.innerHTML = `
      <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <button type="button" id="exp-catalog" class="p-5 bg-white rounded-xl border border-slate-200 hover:border-navy-700 text-left">
          <div class="font-bold text-sm text-navy-900">Catalog Report (CSV)</div>
          <div class="text-xs text-slate-500 mt-1">${state.books.length} bibliographic records</div>
        </button>
        <button type="button" id="exp-copies" class="p-5 bg-white rounded-xl border border-slate-200 hover:border-navy-700 text-left">
          <div class="font-bold text-sm text-navy-900">Physical Inventory (CSV)</div>
          <div class="text-xs text-slate-500 mt-1">${state.copies.length} copy records</div>
        </button>
        <button type="button" id="exp-loans" class="p-5 bg-white rounded-xl border border-slate-200 hover:border-navy-700 text-left">
          <div class="font-bold text-sm text-navy-900">Circulation Log (CSV)</div>
          <div class="text-xs text-slate-500 mt-1">${state.txns.length} transactions</div>
        </button>
        <button type="button" id="exp-members" class="p-5 bg-white rounded-xl border border-slate-200 hover:border-navy-700 text-left">
          <div class="font-bold text-sm text-navy-900">Members Directory (CSV)</div>
          <div class="text-xs text-slate-500 mt-1">${state.members.length} members</div>
        </button>
        <button type="button" id="exp-backup" class="p-5 bg-navy-900 text-white rounded-xl hover:bg-navy-800 text-left sm:col-span-2">
          <div class="font-bold text-sm text-gold-400">Download Full JSON Database Backup</div>
          <div class="text-xs text-slate-300 mt-1">Exports all active tables into a dated local backup file for safekeeping.</div>
        </button>
      </div>
    `;
    el.querySelector("#exp-catalog").addEventListener("click", () => {
      if (!confirm(`Download Catalog Report (CSV) — ${state.books.length} records?`)) return;
      exportCsv("dal-catalog.csv", state.books);
    });
    el.querySelector("#exp-copies").addEventListener("click", () => {
      if (!confirm(`Download Physical Inventory (CSV) — ${state.copies.length} records?`)) return;
      exportCsv("dal-inventory.csv", state.copies);
    });
    el.querySelector("#exp-loans").addEventListener("click", () => {
      if (!confirm(`Download Circulation Log (CSV) — ${state.txns.length} transactions?`)) return;
      exportCsv("dal-circulation.csv", state.txns);
    });
    el.querySelector("#exp-members").addEventListener("click", () => {
      if (!confirm(`Download Members Directory (CSV) — ${state.members.length} members?`)) return;
      exportCsv("dal-members.csv", state.members);
    });
    el.querySelector("#exp-backup").addEventListener("click", async () => {
      if (!confirm("Download Full JSON Database Backup now?")) return;
      const dateStr = new Date().toISOString().slice(0, 10);
      const snapshot = { exported_at: new Date().toISOString(), ...state };
      downloadFile(`digital-angkor-backup-${dateStr}.json`, JSON.stringify(snapshot, null, 2), "application/json");
      await api.getClient().from("backups").insert({
        backup_label: `Manual backup ${dateStr}`,
        format: "JSON",
        created_by: api.getProfile()?.email || "admin",
        record_count: state.books.length + state.copies.length + state.members.length + state.txns.length
      }).catch(() => {});
      showToast("Full JSON backup downloaded.", "success");
    });
  }

  function renderRecycleBin(el) {
    const canPermDelete = api.isSuperAdmin();
    el.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p class="text-xs text-slate-600">Soft-deleted records are safely stored here. ${canPermDelete ? "Super Administrators can restore or permanently delete records." : "Restoring returns the record to its original table."}</p>
        ${canPermDelete && state.deleted.length ? `<button type="button" id="btn-clear-bin" class="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold">Clear All Recycle Bin (${state.deleted.length})</button>` : ""}
      </div>
      <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="bg-slate-50 border-b"><tr><th class="p-3 text-left">Table</th><th class="p-3 text-left">Record</th><th class="p-3 text-left">Deleted By</th><th class="p-3 text-left">Deleted At</th><th class="p-3 text-right">Actions</th></tr></thead>
          <tbody>
            ${state.deleted.length ? state.deleted.map((r) => `<tr class="border-t hover:bg-slate-50">
              <td class="p-3 font-mono">${escapeHtml(r.source_table)}</td>
              <td class="p-3 font-semibold">${escapeHtml(r.record_label || r.original_id)}</td>
              <td class="p-3">${escapeHtml(r.deleted_by || "—")}</td>
              <td class="p-3">${formatDate(r.deleted_at, true)}</td>
              <td class="p-3 text-right whitespace-nowrap space-x-1">
                <button type="button" data-restore-id="${escapeHtml(r.id)}" class="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Restore</button>
                ${canPermDelete ? `<button type="button" data-perm-del-id="${escapeHtml(r.id)}" class="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-semibold">Delete Permanently</button>` : ""}
              </td>
            </tr>`).join("") : `<tr><td colspan="5" class="p-6 text-center text-slate-500">Recycle Bin is empty.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
    el.querySelectorAll("[data-restore-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rec = state.deleted.find((x) => x.id === btn.dataset.restoreId);
        if (!rec) return;
        try {
          const sb = api.getClient();
          if (rec.source_table === "books" && rec.snapshot?.archived !== undefined) {
            await sb.from("books").update({ archived: false }).eq("id", rec.original_id);
          } else {
            await sb.from(rec.source_table).upsert(rec.snapshot);
          }
          await sb.from("deleted_records").delete().eq("id", rec.id);
          showToast("Record restored successfully.", "success");
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
    el.querySelectorAll("[data-perm-del-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rec = state.deleted.find((x) => x.id === btn.dataset.permDelId);
        if (!rec || !confirm(`Permanently delete "${rec.record_label || rec.original_id}"? This CANNOT be undone.`)) return;
        try {
          const { error } = await api.getClient().from("deleted_records").delete().eq("id", rec.id);
          if (error) throw error;
          showToast("Record permanently deleted.", "success");
          await loadAllData();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
    el.querySelector("#btn-clear-bin")?.addEventListener("click", async () => {
      if (!confirm(`Permanently delete ALL ${state.deleted.length} records in the Recycle Bin? This CANNOT be undone.`)) return;
      try {
        const ids = state.deleted.map((r) => r.id);
        const { error } = await api.getClient().from("deleted_records").delete().in("id", ids);
        if (error) throw error;
        showToast("Recycle Bin permanently cleared.", "success");
        await loadAllData();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  function renderSettings(el) {
    if (!api.isSuperAdmin()) {
      el.innerHTML = `<div class="p-6 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">Only a <strong>Super Administrator</strong> can rename the library, edit borrowing/fine policies, or modify public interface text.</div>`;
      return;
    }
    const s = state.settings || {};
    const defs = window.LMSI18n.getDefaults();
    const curOv = (s.ui_overrides && typeof s.ui_overrides === "object") ? s.ui_overrides : { en: {}, kh: {} };
    const uiGroups = [
      {
        title: "Header & Navigation",
        keys: [
          ["brand", "Library Name (Header)"],
          ["tagline", "Library Tagline"],
          ["nav_home", "Nav: Home"],
          ["nav_explore", "Nav: Explore Books"],
          ["nav_physical", "Nav: Physical Collection"],
          ["nav_digital", "Nav: Digital Collection"],
          ["nav_categories", "Nav: Categories"],
          ["nav_contact", "Nav: Contact"],
          ["nav_login", "Nav: Sign In"],
          ["nav_portal", "Nav: My Library"],
          ["nav_admin", "Nav: Admin Center"]
        ]
      },
      {
        title: "Hero & Search",
        keys: [
          ["hero_title", "Hero Main Title"],
          ["hero_sub", "Hero Subtitle"],
          ["search_placeholder", "Search Placeholder"],
          ["search_btn", "Search Button"],
          ["stat_titles", "Stat: Catalog Titles"],
          ["stat_copies", "Stat: Physical Copies"],
          ["stat_ebooks", "Stat: Digital E-Books"]
        ]
      },
      {
        title: "Homepage Sections",
        keys: [
          ["sec_announcements", "Heading: Announcements"],
          ["sec_featured", "Heading: Featured Books"],
          ["sec_new_arrivals", "Heading: New Arrivals"],
          ["sec_digital", "Heading: Digital E-Books"],
          ["sec_contact", "Heading: Hours & Contact"]
        ]
      },
      {
        title: "Buttons & Footer",
        keys: [
          ["btn_details", "Button: View Details"],
          ["btn_read", "Button: Read Online"],
          ["footer_rights", "Footer Copyright Line"]
        ]
      }
    ];

    el.innerHTML = `
      <form id="settings-form" class="max-w-5xl text-xs pb-24">
        <!-- Horizontal Settings Tabs -->
        <div class="flex flex-wrap items-center gap-1 border-b border-[#E5E7EB] mb-6" role="tablist">
          <button type="button" data-settings-tab="identity" class="settings-tab-btn px-4 py-2.5 text-xs font-semibold border-b-2 border-navy-900 text-navy-900 transition">Identity, Logo &amp; Contact</button>
          <button type="button" data-settings-tab="policies" class="settings-tab-btn px-4 py-2.5 text-xs font-semibold border-b-2 border-transparent text-slate-500 hover:text-navy-900 transition">Borrowing Policies</button>
          <button type="button" data-settings-tab="interface" class="settings-tab-btn px-4 py-2.5 text-xs font-semibold border-b-2 border-transparent text-slate-500 hover:text-navy-900 transition">Public Interface Text (EN/KH)</button>
        </div>

        <!-- Tab 1: Identity, Logo & Contact -->
        <div data-settings-panel="identity" class="saas-card p-6 space-y-5">
          <div class="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
            <div>
              <h3 class="font-display font-bold text-base text-navy-900">Library Identity, Logo &amp; Contact</h3>
              <p class="text-slate-500 mt-0.5">Configure official library names, header logo, and contact information.</p>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row sm:items-start gap-5 p-4 rounded-xl bg-slate-50 border border-[#E5E7EB]">
            <div class="w-20 h-20 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-center overflow-hidden shrink-0">
              <img id="settings-logo-preview" src="${escapeHtml(window.LMSUtils.safeUrl(s.logo_url || ""))}" alt="Logo Preview" class="${s.logo_url ? "" : "hidden"} w-full h-full object-contain p-1"/>
              <span id="settings-logo-empty" class="${s.logo_url ? "hidden" : ""} text-[10px] text-slate-400 text-center px-2">No logo</span>
            </div>
            <div class="flex-1 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label class="font-semibold text-navy-900">Website Logo</label>
                <div class="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5 text-[11px] font-semibold">
                  <button type="button" data-logo-mode="url" class="logo-mode-btn px-2.5 py-1 rounded-md bg-navy-900 text-white transition">Paste URL</button>
                  <button type="button" data-logo-mode="upload" class="logo-mode-btn px-2.5 py-1 rounded-md text-slate-600 hover:text-navy-900 transition">Upload File</button>
                </div>
              </div>
              <div id="logo-url-wrap">
                <input id="settings-logo-url" name="logo_url" type="url" value="${escapeHtml(s.logo_url || "")}" placeholder="https://example.com/your-logo.png" class="w-full px-3 py-2 border border-[#E5E7EB] rounded-lg bg-white focus:outline-none focus:border-navy-900"/>
              </div>
              <div id="logo-upload-wrap" class="hidden">
                <input id="settings-logo-file" type="file" accept="image/*" class="w-full text-[11px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E5E7EB] file:bg-white file:text-navy-900 file:font-semibold hover:file:bg-slate-100"/>
                <p id="logo-upload-status" class="text-[11px] text-slate-500 mt-1">Uploads to your Supabase storage bucket and updates the URL automatically.</p>
              </div>
            </div>
          </div>

          <div class="grid sm:grid-cols-2 gap-4">
            <div><label class="font-semibold text-slate-700">Library Name (English)</label><input name="library_name_en" value="${escapeHtml(s.library_name_en || defs.en.brand)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Library Name (Khmer)</label><input name="library_name_kh" value="${escapeHtml(s.library_name_kh || defs.kh.brand)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Tagline (English)</label><input name="tagline_en" value="${escapeHtml(s.tagline_en || "")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Tagline (Khmer)</label><input name="tagline_kh" value="${escapeHtml(s.tagline_kh || "")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Address</label><input name="address" value="${escapeHtml(s.address || "")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Phone</label><input name="phone" value="${escapeHtml(s.phone || "")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Email</label><input name="email" value="${escapeHtml(s.email || "")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Operating Hours</label><input name="hours" value="${escapeHtml(s.hours || "")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
          </div>
        </div>

        <!-- Tab 2: Borrowing Policies -->
        <div data-settings-panel="policies" class="hidden saas-card p-6 space-y-5">
          <div class="pb-3 border-b border-[#E5E7EB]">
            <h3 class="font-display font-bold text-base text-navy-900">Borrowing, Renewal &amp; Fine Policies</h3>
            <p class="text-slate-500 mt-0.5">Set lending limits, overdue fine rates, and academic year settings.</p>
          </div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div><label class="font-semibold text-slate-700">Max Borrow Limit</label><input name="max_borrow_limit" type="number" value="${escapeHtml(s.max_borrow_limit ?? 5)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Loan Duration (Days)</label><input name="loan_duration_days" type="number" value="${escapeHtml(s.loan_duration_days ?? 14)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Max Renewals</label><input name="max_renewals" type="number" value="${escapeHtml(s.max_renewals ?? 2)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Fine / Day (USD)</label><input name="fine_per_day_usd" type="number" step="0.05" value="${escapeHtml(s.fine_per_day_usd ?? 0.5)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Grace Period (Days)</label><input name="grace_period_days" type="number" value="${escapeHtml(s.grace_period_days ?? 1)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Pickup Hold (Days)</label><input name="reservation_pickup_days" type="number" value="${escapeHtml(s.reservation_pickup_days ?? 3)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">KHR Exchange Rate</label><input name="khr_rate" type="number" value="${escapeHtml(s.khr_rate ?? 4050)}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
            <div><label class="font-semibold text-slate-700">Academic Year</label><input name="academic_year" value="${escapeHtml(s.academic_year || "2026–2027")}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-navy-900"/></div>
          </div>
        </div>

        <!-- Tab 3: Public Interface Text Editor (EN/KH) -->
        <div data-settings-panel="interface" class="hidden saas-card p-6 space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
            <div>
              <h3 class="font-display font-bold text-base text-navy-900">Public Interface Text Editor (EN &amp; KH)</h3>
              <p class="text-slate-500 mt-0.5">Search or expand any section below to customize English and Khmer labels.</p>
            </div>
            <div class="relative w-full sm:w-64">
              <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input id="ui-editor-search" type="search" placeholder="Filter labels by keyword..." class="w-full pl-8 pr-3 py-2 border border-[#E5E7EB] rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:border-navy-900"/>
            </div>
          </div>

          <div class="space-y-3" id="ui-accordions">
            ${uiGroups.map((g, gIdx) => `
              <details class="ui-accordion rounded-xl border border-[#E5E7EB] overflow-hidden bg-white" ${gIdx === 0 ? "open" : ""}>
                <summary class="px-4 py-3 bg-slate-50 border-b border-[#E5E7EB] font-semibold text-navy-900 text-xs flex items-center justify-between cursor-pointer select-none list-none">
                  <span>${escapeHtml(g.title)} <span class="text-slate-400 font-normal ml-1">(${g.keys.length})</span></span>
                  <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400"></i>
                </summary>
                <div class="p-4 space-y-3">
                  <div class="hidden sm:grid sm:grid-cols-12 gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 pb-1 border-b border-slate-100">
                    <div class="sm:col-span-4">Label</div>
                    <div class="sm:col-span-4"><span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">EN</span> English</div>
                    <div class="sm:col-span-4"><span class="px-1.5 py-0.5 rounded bg-amber-50 text-gold-600">KH</span> Khmer</div>
                  </div>
                  ${g.keys.map(([key, label]) => `
                    <div class="ui-editor-row grid sm:grid-cols-12 gap-2 items-center border-b border-slate-100 last:border-0 pb-2.5 last:pb-0" data-filter-text="${escapeHtml((label + " " + key).toLowerCase())}">
                      <div class="sm:col-span-4 font-medium text-navy-900 text-[11px]">${escapeHtml(label)}</div>
                      <div class="sm:col-span-4">
                        <span class="sm:hidden inline-block mb-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">EN</span>
                        <input data-ui-lang="en" data-ui-key="${escapeHtml(key)}" value="${escapeHtml(curOv.en?.[key] || defs.en[key] || "")}" class="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-lg bg-white focus:outline-none focus:border-navy-900" placeholder="English"/>
                      </div>
                      <div class="sm:col-span-4">
                        <span class="sm:hidden inline-block mb-1 px-1.5 py-0.5 rounded bg-amber-50 text-gold-600 text-[10px] font-bold">KH</span>
                        <input data-ui-lang="kh" data-ui-key="${escapeHtml(key)}" value="${escapeHtml(curOv.kh?.[key] || defs.kh[key] || "")}" class="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-lg bg-white focus:outline-none focus:border-navy-900" placeholder="Khmer"/>
                      </div>
                    </div>
                  `).join("")}
                </div>
              </details>
            `).join("")}
          </div>
        </div>

        <!-- Sticky Bottom Save Bar (shown when edited) -->
        <div id="settings-save-bar" class="hidden fixed bottom-4 left-4 right-4 lg:left-[17.5rem] lg:right-6 z-30 bg-white border border-[#E5E7EB] shadow-lg rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2 text-xs font-semibold text-navy-900">
            <span class="w-2 h-2 rounded-full bg-gold-500"></span>
            <span>Unsaved changes</span>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" id="settings-discard-btn" class="px-4 py-2 rounded-lg border border-[#E5E7EB] bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition">Discard</button>
            <button type="submit" class="px-5 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition">Save Changes</button>
          </div>
        </div>
      </form>
    `;

    // Horizontal tab switching
    el.querySelectorAll("[data-settings-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.settingsTab;
        el.querySelectorAll("[data-settings-tab]").forEach((b) => {
          const active = b.dataset.settingsTab === target;
          b.classList.toggle("border-navy-900", active);
          b.classList.toggle("text-navy-900", active);
          b.classList.toggle("border-transparent", !active);
          b.classList.toggle("text-slate-500", !active);
        });
        el.querySelectorAll("[data-settings-panel]").forEach((p) => {
          p.classList.toggle("hidden", p.dataset.settingsPanel !== target);
        });
      });
    });

    // Logo paste/upload toggle + live preview
    const logoUrlInput = el.querySelector("#settings-logo-url");
    const logoPreview = el.querySelector("#settings-logo-preview");
    const logoEmpty = el.querySelector("#settings-logo-empty");
    const updateLogoPreview = (url) => {
      const safe = window.LMSUtils.safeUrl(url);
      if (safe) {
        logoPreview.src = safe;
        logoPreview.classList.remove("hidden");
        logoEmpty.classList.add("hidden");
      } else {
        logoPreview.classList.add("hidden");
        logoEmpty.classList.remove("hidden");
      }
    };
    logoUrlInput?.addEventListener("input", () => updateLogoPreview(logoUrlInput.value.trim()));

    el.querySelectorAll("[data-logo-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.logoMode;
        el.querySelectorAll("[data-logo-mode]").forEach((b) => {
          const active = b.dataset.logoMode === mode;
          b.classList.toggle("bg-navy-900", active);
          b.classList.toggle("text-white", active);
          b.classList.toggle("text-slate-600", !active);
        });
        el.querySelector("#logo-url-wrap")?.classList.toggle("hidden", mode !== "url");
        el.querySelector("#logo-upload-wrap")?.classList.toggle("hidden", mode !== "upload");
      });
    });

    el.querySelector("#settings-logo-file")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const status = el.querySelector("#logo-upload-status");
      if (status) status.textContent = "Uploading logo...";
      try {
        const bucket = window.LMS_CONFIG?.STORAGE_BUCKET_COVERS || "covers";
        const ext = (file.name.split(".").pop() || "png").toLowerCase();
        const path = `logos/library-logo-${Date.now()}.${ext}`;
        const { error: upErr } = await api.getClient().storage.from(bucket).upload(path, file, { upsert: true });
        if (upErr) throw upErr;
        const { data: pub } = api.getClient().storage.from(bucket).getPublicUrl(path);
        if (pub?.publicUrl) {
          logoUrlInput.value = pub.publicUrl;
          updateLogoPreview(pub.publicUrl);
          el.querySelector("#settings-save-bar")?.classList.remove("hidden");
          if (status) status.textContent = "Uploaded! Click Save Changes to apply.";
        }
      } catch (err) {
        if (status) status.textContent = `Upload failed (${err.message}). You can paste a direct image URL instead.`;
      }
    });

    // Keyword search filter inside EN/KH Text Editor
    el.querySelector("#ui-editor-search")?.addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      el.querySelectorAll(".ui-accordion").forEach((acc) => {
        let visibleCount = 0;
        acc.querySelectorAll(".ui-editor-row").forEach((row) => {
          const hit = !q || row.dataset.filterText.includes(q) ||
            [...row.querySelectorAll("input")].some((inp) => inp.value.toLowerCase().includes(q));
          row.classList.toggle("hidden", !hit);
          if (hit) visibleCount++;
        });
        acc.classList.toggle("hidden", q && visibleCount === 0);
        if (q && visibleCount > 0) acc.open = true;
      });
    });

    // Dirty tracking for sticky bottom save bar
    const form = el.querySelector("#settings-form");
    const saveBar = el.querySelector("#settings-save-bar");
    const markDirty = () => saveBar?.classList.remove("hidden");
    form.addEventListener("input", (e) => {
      if (e.target.id === "ui-editor-search" || e.target.id === "settings-logo-file") return;
      markDirty();
    });
    form.addEventListener("change", (e) => {
      if (e.target.id === "ui-editor-search" || e.target.id === "settings-logo-file") return;
      markDirty();
    });
    el.querySelector("#settings-discard-btn")?.addEventListener("click", () => renderSettings(el));

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const ui_overrides = { en: {}, kh: {} };
      el.querySelectorAll("[data-ui-key]").forEach((inp) => {
        ui_overrides[inp.dataset.uiLang][inp.dataset.uiKey] = inp.value;
      });
      const payload = {
        ...Object.fromEntries(fd.entries()),
        ui_overrides
      };
      const { error } = await api.getClient().from("settings").update(payload).eq("id", 1);
      if (error) {
        showToast(`Save failed (${error.message}). If missing column "ui_overrides", run sql/002_ui_customization.sql in Supabase.`, "error");
        return;
      }
      await api.logAudit("SETTINGS_UPDATE", "settings:1", "Super Admin updated branding, policies, and UI text");
      showToast("All library branding, policies, and interface labels saved!", "success");
      await loadAllData();
    });
  }

  async function renderPermissions(el) {
    if (!api.isSuperAdmin()) {
      el.innerHTML = `<div class="p-6 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">Super Administrator access required.</div>`;
      return;
    }
    const perms = getRolePerms();
    const modules = [
      ["dashboard", "Dashboard Overview"],
      ["catalog", "Book Catalog"],
      ["copies", "Physical Inventory"],
      ["digital", "Digital E-Books"],
      ["circulation", "Circulation & Loans"],
      ["members", "Members & Cards"],
      ["acquisitions", "Acquisitions & Donations"],
      ["announcements", "Announcements"],
      ["reports", "Reports & Backups"],
      ["recycle", "Recycle Bin"],
      ["settings", "Settings & Interface CMS"]
    ];

    const { data: profiles } = await api.getClient().from("profiles").select("*").order("created_at", { ascending: false });
    const staffList = profiles || [];
    const currentUserId = api.getProfile()?.id;

    el.innerHTML = `
      <div class="space-y-6 max-w-5xl text-xs">
        <form id="perms-form" class="saas-card overflow-hidden">
          <div class="px-6 py-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="font-display font-bold text-base text-navy-900">Module Access Control by Role</h3>
              <p class="text-slate-500 mt-0.5">Control which admin modules <strong>Librarian</strong> and <strong>Admin</strong> accounts can open. Super Administrators always have full access.</p>
            </div>
            <button type="submit" class="px-4 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition shrink-0">Save Role Permissions</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full">
              <thead class="bg-slate-50 border-b border-[#E5E7EB] text-slate-600 text-[11px] uppercase tracking-wider">
                <tr>
                  <th class="px-6 py-3 text-left font-semibold">Module / Function</th>
                  <th class="px-4 py-3 text-center font-semibold">Librarian</th>
                  <th class="px-4 py-3 text-center font-semibold">Admin User</th>
                  <th class="px-6 py-3 text-center font-semibold">Super Admin</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${modules.map(([key, label]) => `
                  <tr class="hover:bg-slate-50/70 transition">
                    <td class="px-6 py-3.5 font-semibold text-navy-900">${escapeHtml(label)}</td>
                    <td class="px-4 py-3.5 text-center">
                      <label class="toggle-switch" aria-label="Librarian access to ${escapeHtml(label)}">
                        <input type="checkbox" data-role="librarian" data-mod="${key}" ${perms.librarian[key] ? "checked" : ""}/>
                        <span class="toggle-track"></span>
                      </label>
                    </td>
                    <td class="px-4 py-3.5 text-center">
                      <label class="toggle-switch" aria-label="Admin access to ${escapeHtml(label)}">
                        <input type="checkbox" data-role="admin" data-mod="${key}" ${perms.admin[key] ? "checked" : ""}/>
                        <span class="toggle-track"></span>
                      </label>
                    </td>
                    <td class="px-6 py-3.5 text-center">
                      <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">Always On</span>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </form>

        <div class="saas-card overflow-hidden">
          <div class="px-6 py-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="font-display font-bold text-base text-navy-900">Manage Staff &amp; User Roles (${staffList.length})</h3>
              <p class="text-slate-500 mt-0.5">Assign roles or enroll new staff accounts.</p>
            </div>
            <button type="button" id="btn-enroll-staff" class="px-4 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition shrink-0">+ Enroll Staff</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full">
              <thead class="bg-slate-50 border-b border-[#E5E7EB] text-slate-600 text-[11px] uppercase tracking-wider">
                <tr>
                  <th class="px-6 py-3 text-left font-semibold">Name</th>
                  <th class="px-4 py-3 text-left font-semibold">Email</th>
                  <th class="px-4 py-3 text-left font-semibold">Current Role</th>
                  <th class="px-6 py-3 text-right font-semibold">Update Role</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${staffList.map((u) => {
                  const isMe = u.id === currentUserId;
                  const roleVal = u.role || "Member";
                  return `
                  <tr class="hover:bg-slate-50/70 transition">
                    <td class="px-6 py-3.5 font-semibold text-navy-900">${escapeHtml(u.full_name || "User")}</td>
                    <td class="px-4 py-3.5 text-slate-600">${escapeHtml(u.email || "—")}</td>
                    <td class="px-4 py-3.5"><span class="px-2.5 py-0.5 rounded-full bg-slate-100 text-navy-900 font-semibold text-[11px]">${escapeHtml(roleVal)}</span></td>
                    <td class="px-6 py-3.5 text-right whitespace-nowrap">
                      <select data-user-role="${escapeHtml(u.id)}" data-initial-role="${escapeHtml(roleVal)}" ${isMe ? "disabled" : ""} class="px-2.5 py-1.5 border border-[#E5E7EB] rounded-lg bg-white text-xs disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed">
                        ${["Super Administrator", "Admin", "Librarian", "Member"].map((r) => `<option ${roleVal === r ? "selected" : ""}>${r}</option>`).join("")}
                      </select>
                      ${isMe
                        ? `<span class="ml-2 text-[11px] text-slate-400 font-semibold">(You)</span>`
                        : `<button type="button" data-save-role="${escapeHtml(u.id)}" class="hidden ml-1.5 px-3 py-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-900 font-bold text-xs transition">Save</button>
                           <button type="button" data-del-staff="${escapeHtml(u.id)}" class="ml-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold text-xs transition">Delete</button>`}
                    </td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    // Show row Save button only when dropdown value changes
    el.querySelectorAll("select[data-user-role]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const uid = sel.dataset.userRole;
        const saveBtn = el.querySelector(`[data-save-role="${uid}"]`);
        if (saveBtn) {
          saveBtn.classList.toggle("hidden", sel.value === sel.dataset.initialRole);
        }
      });
    });

    el.querySelector("#perms-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const updated = { librarian: {}, admin: {} };
      el.querySelectorAll("input[data-role][data-mod]").forEach((cb) => {
        updated[cb.dataset.role][cb.dataset.mod] = cb.checked;
      });
      const { error } = await api.getClient().from("settings").update({ role_permissions: updated }).eq("id", 1);
      if (error) {
        showToast(`Save failed (${error.message}). Run sql/004_role_permissions.sql in Supabase SQL Editor first.`, "error");
        return;
      }
      await api.logAudit("PERMISSIONS_UPDATE", "settings:1", "Super Admin updated Librarian/Admin access matrix");
      showToast("Staff role permissions saved and applied!", "success");
      await loadAllData();
    });

    el.querySelectorAll("[data-save-role]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = btn.dataset.saveRole;
        const newRole = el.querySelector(`[data-user-role="${uid}"]`).value;
        const { error } = await api.getClient().from("profiles").update({ role: newRole }).eq("id", uid);
        if (error) { showToast(error.message, "error"); return; }
        await api.logAudit("USER_ROLE_CHANGE", uid, `Changed role to ${newRole}`);
        showToast(`Role updated to ${newRole}.`, "success");
        renderPermissions(el);
      });
    });

    el.querySelector("#btn-enroll-staff")?.addEventListener("click", () => {
      const autoPw = generateStrongPassword(12);
      openModal("Enroll New Staff Account", `
        <form id="enroll-staff-form" class="space-y-3 text-xs">
          <div class="p-3 rounded-xl bg-gold-100/80 border border-gold-500/30 text-navy-900">
            Creates a new Supabase Auth staff account without signing you out, assigns their role, and displays a login slip.
          </div>
          <div><label class="font-semibold">Full Name *</label><input name="full_name" required placeholder="Staff full name" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
          <div><label class="font-semibold">Email Address *</label><input name="email" type="email" required placeholder="staff@library.edu.kh" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
          <div><label class="font-semibold">Role *</label><select name="role" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg">
            <option>Librarian</option><option>Admin</option><option>Super Administrator</option><option>Member</option>
          </select></div>
          <div><label class="font-semibold">Strong Auto Password (12 chars) *</label><input name="password" required value="${autoPw}" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg font-mono font-bold bg-slate-50"/></div>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-bold">Enroll Staff &amp; Show Login Slip</button>
        </form>
      `);
      document.getElementById("enroll-staff-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        try {
          const cfg = window.LMS_CONFIG || {};
          const tempClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
          });
          const { data, error } = await tempClient.auth.signUp({
            email: payload.email.trim(),
            password: payload.password,
            options: { data: { full_name: payload.full_name.trim() } }
          });
          if (error) throw error;
          if (!data?.user?.id) throw new Error("Account creation did not return a user ID.");
          if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            throw new Error("This email is already registered in Supabase Auth. Use the Reactivate/Update Role SQL or choose a different email address.");
          }

          const { error: profErr } = await api.getClient().from("profiles").upsert({
            id: data.user.id,
            email: payload.email.trim(),
            full_name: payload.full_name.trim(),
            role: payload.role,
            status: "Active"
          }, { onConflict: "id" });
          if (profErr) throw profErr;

          showToast(`Enrolled ${payload.full_name} as ${payload.role}!`, "success");
          openModal("Staff Login Credential Slip", `
            <div class="printable-area space-y-4 text-xs">
              <div class="bg-navy-900 text-white rounded-2xl p-6 space-y-3">
                <div class="text-[11px] uppercase tracking-widest text-gold-400 font-bold">Open E-Library — Staff Account</div>
                <div class="text-lg font-bold">${escapeHtml(payload.full_name)} (${escapeHtml(payload.role)})</div>
                <div class="grid sm:grid-cols-2 gap-3 pt-2 border-t border-white/15">
                  <div>
                    <div class="text-[10px] text-slate-300 uppercase">Email (Username)</div>
                    <div class="text-sm font-mono font-bold text-gold-300 mt-0.5 break-all">${escapeHtml(payload.email)}</div>
                  </div>
                  <div>
                    <div class="text-[10px] text-slate-300 uppercase">Password</div>
                    <div class="text-base font-mono font-extrabold text-white mt-0.5">${escapeHtml(payload.password)}</div>
                  </div>
                </div>
                <p class="text-[11px] text-slate-300 pt-1">Staff can sign in at <strong>admin.html</strong>. If email confirmation is ON in Supabase Auth, verify the email first.</p>
              </div>
              <div class="flex flex-wrap gap-2 no-print">
                <button type="button" id="copy-staff-cred" class="flex-1 py-2.5 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold">Copy Credentials</button>
                <button type="button" onclick="window.print()" class="flex-1 py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-bold">Print Slip</button>
              </div>
            </div>
          `);
          document.getElementById("copy-staff-cred")?.addEventListener("click", () => {
            const text = `Open E-Library Staff Login
Name: ${payload.full_name}
Role: ${payload.role}
Email: ${payload.email}
Password: ${payload.password}`;
            navigator.clipboard?.writeText(text).then(() => showToast("Credentials copied!", "success"));
          });
          renderPermissions(el);
        } catch (err) {
          showToast(err.message || "Enrollment failed.", "error");
        }
      });
    });

    el.querySelectorAll("[data-del-staff]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = btn.dataset.delStaff;
        const userRec = staffList.find((x) => x.id === uid);
        if (!userRec || !confirm(`Move staff/user "${userRec.full_name || userRec.email}" to Recycle Bin?`)) return;
        try {
          await api.softDelete("profiles", userRec, "Deleted by Super Administrator");
          showToast("User profile moved to Recycle Bin.", "success");
          renderPermissions(el);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  }

  async function renderJournalsAdmin(el) {
    el.innerHTML = `<div class="text-xs text-slate-500 p-4">Loading academic journals...</div>`;
    const sb = api.getClient();
    const { data, error } = await sb.from("journals").select("*").order("created_at", { ascending: false });
    if (error) {
      el.innerHTML = `<div class="p-6 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">Run <strong>sql/018_v37_journals.sql</strong> in Supabase Dashboard → SQL Editor first to enable the Journals manager.<br/>Error: ${escapeHtml(error.message)}</div>`;
      return;
    }
    const journals = data || [];

    const openJournalModal = (item = null) => {
      const isEdit = Boolean(item);
      openModal(isEdit ? "Edit Academic Journal" : "Add Academic Journal", `
        <form id="journal-form" class="space-y-3 text-xs">
          <div><label class="font-semibold text-slate-700">Journal / Paper Title *</label><input name="title" required value="${escapeHtml(item?.title || "")}" placeholder="e.g., Journal of Cambodian Education" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
          <div class="grid sm:grid-cols-2 gap-3">
            <div><label class="font-semibold text-slate-700">Author(s) / Editors</label><input name="authors" value="${escapeHtml(item?.authors || "")}" placeholder="Author names" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
            <div><label class="font-semibold text-slate-700">Publisher</label><input name="publisher" value="${escapeHtml(item?.publisher || "")}" placeholder="University / Journal publisher" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
            <div><label class="font-semibold text-slate-700">Category</label><input name="category" value="${escapeHtml(item?.category || "")}" placeholder="e.g., Education, Science" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
            <div><label class="font-semibold text-slate-700">Volume / Issue</label><input name="volume_issue" value="${escapeHtml(item?.volume_issue || "")}" placeholder="e.g., Vol. 4, Issue 2" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
            <div><label class="font-semibold text-slate-700">Publication Year</label><input name="pub_year" type="number" value="${escapeHtml(item?.pub_year || "")}" placeholder="2026" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
            <div class="flex items-end pb-2"><label class="inline-flex items-center gap-2 font-semibold text-navy-900 cursor-pointer"><input type="checkbox" name="published" ${item?.published !== false ? "checked" : ""} class="w-4 h-4 accent-[#0F172A]"/> Published (visible on public site)</label></div>
          </div>
          <div><label class="font-semibold text-slate-700">Short Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg" placeholder="Brief summary or abstract...">${escapeHtml(item?.description || "")}</textarea></div>
          <div class="p-3.5 rounded-xl bg-slate-50 border border-[#E5E7EB] space-y-2.5">
            <div class="font-semibold text-navy-900">Upload File (PDF) or Paste Direct File URL</div>
            <input id="journal-file-input" type="file" accept=".pdf,.doc,.docx,.epub,application/pdf" class="w-full text-[11px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E5E7EB] file:bg-white file:text-navy-900 file:font-semibold hover:file:bg-slate-100"/>
            <input name="file_url" type="url" value="${escapeHtml(item?.file_url || "")}" placeholder="Or paste PDF / file URL (https://...)" class="w-full px-3 py-2 border border-[#E5E7EB] rounded-lg bg-white"/>
            ${item?.file_url ? `<label class="inline-flex items-center gap-2 text-[11px] text-rose-700"><input type="checkbox" name="remove_file" class="accent-rose-600"/> Remove current attached file</label>` : ""}
          </div>
          <div><label class="font-semibold text-slate-700">External Journal Link (Optional)</label><input name="external_url" type="url" value="${escapeHtml(item?.external_url || "")}" placeholder="https://journal-site.org/article" class="w-full mt-1 px-3 py-2 border border-[#E5E7EB] rounded-lg"/></div>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-bold">${isEdit ? "Update Journal" : "Save Journal"}</button>
        </form>
      `);

      document.getElementById("journal-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        let file_url = String(fd.get("file_url") || "").trim() || null;
        let storage_path = item?.storage_path || null;

        if (fd.get("remove_file")) {
          if (storage_path) {
            await sb.storage.from(window.LMS_CONFIG?.STORAGE_BUCKET_COVERS || "covers").remove([storage_path]).catch(() => {});
          }
          file_url = null;
          storage_path = null;
        }

        const fileInput = document.getElementById("journal-file-input");
        const uploadedFile = fileInput?.files?.[0];
        if (uploadedFile) {
          const bucket = window.LMS_CONFIG?.STORAGE_BUCKET_COVERS || "covers";
          const safeName = uploadedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          const newPath = `journals/${Date.now()}_${safeName}`;
          const { error: upErr } = await sb.storage.from(bucket).upload(newPath, uploadedFile, { upsert: true });
          if (upErr) {
            showToast(`File upload failed: ${upErr.message}`, "error");
            return;
          }
          const { data: pub } = sb.storage.from(bucket).getPublicUrl(newPath);
          if (storage_path && storage_path !== newPath) {
            await sb.storage.from(bucket).remove([storage_path]).catch(() => {});
          }
          storage_path = newPath;
          file_url = pub?.publicUrl || file_url;
        }

        const payload = {
          title: String(fd.get("title") || "").trim(),
          authors: String(fd.get("authors") || "").trim() || null,
          publisher: String(fd.get("publisher") || "").trim() || null,
          category: String(fd.get("category") || "").trim() || null,
          volume_issue: String(fd.get("volume_issue") || "").trim() || null,
          pub_year: fd.get("pub_year") ? Number(fd.get("pub_year")) : null,
          description: String(fd.get("description") || "").trim() || null,
          file_url,
          storage_path,
          external_url: String(fd.get("external_url") || "").trim() || null,
          published: Boolean(fd.get("published"))
        };

        const q = isEdit ? sb.from("journals").update(payload).eq("id", item.id) : sb.from("journals").insert(payload);
        const { error: dbErr } = await q;
        if (dbErr) {
          showToast(dbErr.message, "error");
          return;
        }
        closeModal();
        showToast(isEdit ? "Journal updated!" : "Journal added!", "success");
        renderJournalsAdmin(el);
      });
    };

    el.innerHTML = `
      <div class="space-y-4 max-w-6xl text-xs">
        <div class="saas-card overflow-hidden">
          <div class="px-6 py-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-display font-bold text-base text-navy-900">Academic Journals (${journals.length})</h3>
                <span class="px-2.5 py-0.5 rounded-full bg-gold-100 text-navy-900 border border-gold-200 text-xs font-bold tabular-nums">Total Reads: ${journals.reduce((s, x) => s + Number(x.read_count || 0), 0).toLocaleString()}</span>
              </div>
              <p class="text-slate-500 mt-0.5">Upload PDF files, add external links, edit details, or remove journal entries.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="btn-export-journals-report" class="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-navy-900 text-xs font-semibold transition">Download Report (CSV)</button>
              <button type="button" id="btn-add-journal" class="px-4 py-2 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold transition">+ Add Journal</button>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full">
              <thead class="bg-slate-50 border-b border-[#E5E7EB] text-slate-600 text-[11px] uppercase tracking-wider">
                <tr>
                  <th class="px-6 py-3 text-left font-semibold">Title</th>
                  <th class="px-4 py-3 text-left font-semibold">Category</th>
                  <th class="px-4 py-3 text-left font-semibold">Year / Vol</th>
                  <th class="px-4 py-3 text-left font-semibold">Files / Links</th>
                  <th class="px-4 py-3 text-center font-semibold">Reads</th>
                  <th class="px-4 py-3 text-center font-semibold">Status</th>
                  <th class="px-6 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${journals.length ? journals.map((j) => `
                  <tr class="hover:bg-slate-50/70">
                    <td class="px-6 py-3.5">
                      <div class="font-semibold text-navy-900">${escapeHtml(j.title)}</div>
                      ${j.authors ? `<div class="text-[11px] text-slate-500">${escapeHtml(j.authors)}</div>` : ""}
                    </td>
                    <td class="px-4 py-3.5 text-slate-600">${escapeHtml(j.category || "—")}</td>
                    <td class="px-4 py-3.5 text-slate-600">${escapeHtml([j.pub_year, j.volume_issue].filter(Boolean).join(" · ") || "—")}</td>
                    <td class="px-4 py-3.5 space-x-1.5 whitespace-nowrap">
                      ${j.file_url ? `<a href="${escapeHtml(window.LMSUtils.safeUrl(j.file_url))}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded bg-navy-50 text-navy-900 font-semibold hover:underline">File ↗</a>` : ""}
                      ${j.external_url ? `<a href="${escapeHtml(window.LMSUtils.safeUrl(j.external_url))}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded bg-amber-50 text-gold-600 font-semibold hover:underline">Link ↗</a>` : ""}
                      ${!j.file_url && !j.external_url ? `<span class="text-slate-400">None</span>` : ""}
                    </td>
                    <td class="px-4 py-3.5 text-center font-bold text-navy-900 tabular-nums">${Number(j.read_count || 0).toLocaleString()}</td>
                    <td class="px-4 py-3.5 text-center">
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${j.published ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600"}">${j.published ? "Published" : "Draft"}</span>
                    </td>
                    <td class="px-6 py-3.5 text-right whitespace-nowrap space-x-1">
                      <button type="button" data-edit-journal="${escapeHtml(j.id)}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-navy-900 font-semibold">Edit</button>
                      <button type="button" data-del-journal="${escapeHtml(j.id)}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Delete</button>
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="6" class="p-8 text-center text-slate-400">No journals added yet. Click <strong>+ Add Journal</strong> to upload a PDF or add a link.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    el.querySelector("#btn-export-journals-report")?.addEventListener("click", () => {
      const rows = journals.map((j) => ({
        Title: j.title || "",
        Authors: j.authors || "",
        Publisher: j.publisher || "",
        Category: j.category || "",
        Year: j.pub_year || "",
        "Volume / Issue": j.volume_issue || "",
        "Total Reads": Number(j.read_count || 0),
        Status: j.published ? "Published" : "Draft",
        "Created Date": j.created_at ? String(j.created_at).slice(0, 10) : ""
      }));
      exportCsv(`journals-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    });
    el.querySelector("#btn-add-journal")?.addEventListener("click", () => openJournalModal(null));
    el.querySelectorAll("[data-edit-journal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = journals.find((x) => x.id === btn.dataset.editJournal);
        if (item) openJournalModal(item);
      });
    });
    el.querySelectorAll("[data-del-journal]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = journals.find((x) => x.id === btn.dataset.delJournal);
        if (!item || !confirm(`Delete journal "${item.title}" permanently?`)) return;
        if (item.storage_path) {
          await sb.storage.from(window.LMS_CONFIG?.STORAGE_BUCKET_COVERS || "covers").remove([item.storage_path]).catch(() => {});
        }
        const { error: delErr } = await sb.from("journals").delete().eq("id", item.id);
        if (delErr) { showToast(delErr.message, "error"); return; }
        showToast("Journal deleted.", "success");
        renderJournalsAdmin(el);
      });
    });
  }

  async function renderResearchAdmin(el) {
    el.innerHTML = `<div class="text-xs text-slate-500 p-4">Loading research categories &amp; links...</div>`;
    const sb = api.getClient();
    const [rcRes, rlRes] = await Promise.all([
      sb.from("research_categories").select("*").order("sort_order", { ascending: true }).order("name", { ascending: true }),
      sb.from("research_links").select("*").order("sort_order", { ascending: true }).order("title", { ascending: true })
    ]);
    if (rcRes.error || rlRes.error) {
      el.innerHTML = `<div class="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">Run <strong>sql/014_v23_research_links.sql</strong> in Supabase Dashboard → SQL Editor first to enable the Research Links manager.<br/>Error: ${escapeHtml((rcRes.error || rlRes.error).message)}</div>`;
      return;
    }
    const cats = rcRes.data || [];
    const links = rlRes.data || [];

    el.innerHTML = `
      <div class="space-y-6 text-xs">
        <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 class="font-display font-bold text-base text-navy-900">Research Dropdown Categories (${cats.length})</h3>
            <button type="button" id="btn-add-rcat" class="px-4 py-2 rounded-lg bg-navy-900 text-white font-semibold">+ Add Category</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full border border-slate-200">
              <thead class="bg-slate-50 border-b"><tr><th class="p-3 text-left">Category Name</th><th class="p-3 text-left">Description</th><th class="p-3 text-left">Order</th><th class="p-3 text-right">Actions</th></tr></thead>
              <tbody>${cats.length ? cats.map((c) => `<tr class="border-t">
                <td class="p-3 font-semibold text-navy-900">${escapeHtml(c.name)}</td>
                <td class="p-3 text-slate-600">${escapeHtml(c.description || "—")}</td>
                <td class="p-3">${Number(c.sort_order || 0)}</td>
                <td class="p-3 text-right whitespace-nowrap space-x-1">
                  <button type="button" data-edit-rcat="${escapeHtml(c.id)}" class="px-2 py-1 rounded bg-sky-50 text-sky-700 font-semibold">Edit</button>
                  <button type="button" data-del-rcat="${escapeHtml(c.id)}" class="px-2 py-1 rounded bg-rose-50 text-rose-700 font-semibold">Delete</button>
                </td>
              </tr>`).join("") : `<tr><td colspan="4" class="p-5 text-center text-slate-400">No categories yet. Add your first category above!</td></tr>`}</tbody>
            </table>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 class="font-display font-bold text-base text-navy-900">Research External Links (${links.length})</h3>
            <button type="button" id="btn-add-rlink" class="px-4 py-2 rounded-lg bg-gold-500 text-navy-950 font-bold" ${cats.length ? "" : "disabled"}>+ Add Link</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full border border-slate-200">
              <thead class="bg-slate-50 border-b"><tr><th class="p-3 text-left">Category</th><th class="p-3 text-left">Title</th><th class="p-3 text-left">Source</th><th class="p-3 text-left">URL</th><th class="p-3 text-right">Actions</th></tr></thead>
              <tbody>${links.length ? links.map((l) => `<tr class="border-t">
                <td class="p-3">${escapeHtml(cats.find((c) => c.id === l.category_id)?.name || "—")}</td>
                <td class="p-3 font-semibold text-navy-900">${escapeHtml(l.title)}</td>
                <td class="p-3">${escapeHtml(l.source_name || "—")}</td>
                <td class="p-3 font-mono text-slate-500 max-w-[200px] truncate">${escapeHtml(l.url)}</td>
                <td class="p-3 text-right whitespace-nowrap space-x-1">
                  <button type="button" data-edit-rlink="${escapeHtml(l.id)}" class="px-2 py-1 rounded bg-sky-50 text-sky-700 font-semibold">Edit</button>
                  <button type="button" data-del-rlink="${escapeHtml(l.id)}" class="px-2 py-1 rounded bg-rose-50 text-rose-700 font-semibold">Delete</button>
                </td>
              </tr>`).join("") : `<tr><td colspan="5" class="p-5 text-center text-slate-400">No research links yet.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const openCatModal = (c = null) => {
      openModal(c ? "Edit Research Category" : "Add Research Category", `
        <form id="rcat-form" class="space-y-3 text-xs">
          <div><label class="font-semibold">Category Name *</label><input name="name" required value="${escapeHtml(c?.name || "")}" placeholder="e.g. Academic Journals, Thesis Guides" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border rounded-lg">${escapeHtml(c?.description || "")}</textarea></div>
          <div><label class="font-semibold">Sort Order</label><input name="sort_order" type="number" value="${Number(c?.sort_order || 0)}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Category</button>
        </form>
      `);
      document.getElementById("rcat-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = { name: String(fd.get("name") || "").trim(), description: String(fd.get("description") || "").trim() || null, sort_order: Number(fd.get("sort_order") || 0) };
        const q = c ? sb.from("research_categories").update(payload).eq("id", c.id) : sb.from("research_categories").insert(payload);
        const { error } = await q;
        if (error) { showToast(error.message, "error"); return; }
        closeModal();
        showToast("Category saved.", "success");
        renderResearchAdmin(el);
      });
    };

    const openLinkModal = (l = null) => {
      openModal(l ? "Edit Research Link" : "Add Research Link", `
        <form id="rlink-form" class="space-y-3 text-xs">
          <div><label class="font-semibold">Category *</label><select name="category_id" required class="w-full mt-1 px-3 py-2 border rounded-lg">${cats.map((c) => `<option value="${escapeHtml(c.id)}" ${l?.category_id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}</select></div>
          <div><label class="font-semibold">Title *</label><input name="title" required value="${escapeHtml(l?.title || "")}" placeholder="e.g. Google Scholar" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">URL *</label><input name="url" type="url" required value="${escapeHtml(l?.url || "")}" placeholder="https://..." class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Source Name</label><input name="source_name" value="${escapeHtml(l?.source_name || "")}" placeholder="e.g. Open Access, JSTOR" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <div><label class="font-semibold">Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 border rounded-lg">${escapeHtml(l?.description || "")}</textarea></div>
          <div><label class="font-semibold">Sort Order</label><input name="sort_order" type="number" value="${Number(l?.sort_order || 0)}" class="w-full mt-1 px-3 py-2 border rounded-lg"/></div>
          <button type="submit" class="w-full py-2.5 rounded-lg bg-navy-900 text-white font-semibold">Save Research Link</button>
        </form>
      `);
      document.getElementById("rlink-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          category_id: String(fd.get("category_id") || ""),
          title: String(fd.get("title") || "").trim(),
          url: String(fd.get("url") || "").trim(),
          source_name: String(fd.get("source_name") || "").trim() || null,
          description: String(fd.get("description") || "").trim() || null,
          sort_order: Number(fd.get("sort_order") || 0)
        };
        const q = l ? sb.from("research_links").update(payload).eq("id", l.id) : sb.from("research_links").insert(payload);
        const { error } = await q;
        if (error) { showToast(error.message, "error"); return; }
        closeModal();
        showToast("Research link saved.", "success");
        renderResearchAdmin(el);
      });
    };

    el.querySelector("#btn-add-rcat")?.addEventListener("click", () => openCatModal(null));
    el.querySelector("#btn-add-rlink")?.addEventListener("click", () => openLinkModal(null));
    el.querySelectorAll("[data-edit-rcat]").forEach((b) => b.addEventListener("click", () => openCatModal(cats.find((c) => c.id === b.dataset.editRcat))));
    el.querySelectorAll("[data-edit-rlink]").forEach((b) => b.addEventListener("click", () => openLinkModal(links.find((l) => l.id === b.dataset.editRlink))));
    el.querySelectorAll("[data-del-rcat]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Delete this category and all links inside it?")) return;
      const { error } = await sb.from("research_categories").delete().eq("id", b.dataset.delRcat);
      if (error) { showToast(error.message, "error"); return; }
      renderResearchAdmin(el);
    }));
    el.querySelectorAll("[data-del-rlink]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Delete this research link?")) return;
      const { error } = await sb.from("research_links").delete().eq("id", b.dataset.delRlink);
      if (error) { showToast(error.message, "error"); return; }
      renderResearchAdmin(el);
    }));
  }

  document.addEventListener("DOMContentLoaded", init);
})();
