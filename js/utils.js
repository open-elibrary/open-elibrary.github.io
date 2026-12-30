/**
 * Open E-Library — Shared Utilities
 * Safe DOM escaping, RFC-4180 CSV parsing/export, barcode/QR SVG generation, currency & date helpers.
 */
window.LMSUtils = (() => {
  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(raw) {
    if (!raw) return "";
    try {
      const parsed = new URL(String(raw), window.location.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
      return "";
    } catch {
      return "";
    }
  }

  function formatDate(dateStr, includeTime = false) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    const opts = includeTime
      ? { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
      : { year: "numeric", month: "short", day: "numeric" };
    return d.toLocaleDateString("en-GB", opts);
  }

  function formatCurrency(usdAmount, khrRate = 4050) {
    const num = Number(usdAmount || 0);
    const usd = `$${num.toFixed(2)}`;
    const khr = `${Math.round(num * Number(khrRate || 4050)).toLocaleString("en-US")} ៛`;
    return { usd, khr, both: `${usd} (${khr})` };
  }

  function showToast(message, type = "info") {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      document.body.appendChild(container);
    }
    const palette = {
      success: "bg-emerald-700 text-white border-emerald-600",
      error: "bg-rose-700 text-white border-rose-600",
      warning: "bg-amber-600 text-white border-amber-500",
      info: "bg-[#0f2942] text-white border-[#1e4a73]"
    };
    const el = document.createElement("div");
    el.className = `px-4 py-2.5 rounded-lg border shadow-lg text-sm font-medium max-w-sm transition-opacity duration-300 ${palette[type] || palette.info}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  /**
   * RFC-4180 compliant CSV parser (handles quoted commas, escaped quotes, CRLF/LF).
   */
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    const src = String(text || "").replace(/^\uFEFF/, "");

    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      const next = src[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field.trim());
        field = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push(row);

    if (rows.length < 2) return { headers: rows[0] || [], records: [] };
    const headers = rows[0].map((h) => h.toLowerCase().replace(/\s+/g, "_"));
    const records = rows.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] !== undefined ? cols[idx] : "";
      });
      return obj;
    });
    return { headers, records };
  }

  function downloadFile(filename, content, mimeType = "text/plain;charset=utf-8") {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 100);
  }

  function exportCsv(filename, rows) {
    if (!rows || !rows.length) {
      showToast("No records available to export.", "warning");
      return;
    }
    const headers = Object.keys(rows[0]);
    const escapeCell = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(escapeCell).join(","),
      ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(","))
    ];
    downloadFile(filename, "\uFEFF" + lines.join("\r\n"), "text/csv;charset=utf-8");
  }

  /**
   * Deterministic visual barcode SVG (Code-39 style bars) for printable labels & member cards.
   */
  function generateBarcodeSvg(code, width = 220, height = 46) {
    const str = String(code || "DAL-0000").toUpperCase();
    let x = 8;
    const bars = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      for (let b = 0; b < 5; b++) {
        const w = ((c >> b) & 1) ? 3 : 1.5;
        if (b % 2 === 0 || ((c + b) % 3 === 0)) {
          bars.push(`<rect x="${x.toFixed(1)}" y="2" width="${w}" height="${height - 16}" fill="#0f2942"/>`);
        }
        x += w + 1.4;
      }
      x += 2;
    }
    const totalW = Math.max(width, Math.ceil(x + 8));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(str)}">
      <rect width="${totalW}" height="${height}" fill="#ffffff"/>
      ${bars.join("")}
      <text x="${totalW / 2}" y="${height - 3}" text-anchor="middle" font-family="monospace" font-size="10" fill="#0f2942">${escapeHtml(str)}</text>
    </svg>`;
  }

  /**
   * Real ISO-standard scannable QR Code SVG (powered by qrcode-generator).
   */
  function generateQrSvg(text, size = 84) {
    const str = String(text || "DAL");
    if (typeof window.qrcode === "function") {
      try {
        const qr = window.qrcode(0, "M");
        qr.addData(str);
        qr.make();
        const count = qr.getModuleCount();
        const pad = 2;
        const total = count + pad * 2;
        const cell = size / total;
        let path = "";
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) {
              const x = ((c + pad) * cell).toFixed(2);
              const y = ((r + pad) * cell).toFixed(2);
              const w = (cell + 0.05).toFixed(2);
              path += `M${x},${y}h${w}v${w}h-${w}z`;
            }
          }
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="QR ${escapeHtml(str)}"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#0f2942"/></svg>`;
      } catch {
        // Fallback below
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="QR ${escapeHtml(str)}"><rect width="${size}" height="${size}" fill="#ffffff"/><text x="50%" y="52%" text-anchor="middle" font-size="9" font-family="monospace" fill="#0f2942">${escapeHtml(str)}</text></svg>`;
  }

  function coverPlaceholder(title, author, isDigital = false) {
    const cleanTitle = escapeHtml(title || "Untitled");
    const cleanAuthor = escapeHtml(author || "");
    const palettes = [
      "linear-gradient(155deg,#10243A 0%,#1F4369 65%,#0A1828 100%)",
      "linear-gradient(155deg,#3b1d2a 0%,#5a283d 65%,#24101a 100%)",
      "linear-gradient(155deg,#163832 0%,#235347 65%,#0d2420 100%)",
      "linear-gradient(155deg,#1b3b4b 0%,#27586f 65%,#0f232d 100%)",
      "linear-gradient(155deg,#3c2e1e 0%,#5c462c 65%,#241a10 100%)"
    ];
    let h = 0;
    const raw = String(title || "OEL");
    for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) >>> 0;
    const bg = isDigital
      ? "linear-gradient(155deg,#10243A 0%,#1B3B5C 60%,#7A5D14 150%)"
      : palettes[h % palettes.length];
    return `<div style="background:${bg}" class="w-full h-full flex flex-col justify-between p-2.5 text-white select-none relative overflow-hidden">
      <div class="text-[7px] uppercase tracking-[0.12em] text-amber-200/85 font-semibold truncate">
        ${isDigital ? "Digital Edition" : "Academic Press"}
      </div>
      <div class="my-auto py-1.5 border-y border-amber-300/25 min-w-0">
        <div class="font-display text-[11px] font-bold leading-tight line-clamp-3 break-words">${cleanTitle}</div>
        ${cleanAuthor ? `<div class="text-[8px] text-amber-100/80 mt-1 line-clamp-1 font-medium">${cleanAuthor}</div>` : ""}
      </div>
      <div class="flex items-center gap-1.5">
        <div class="h-0.5 w-4 rounded-full bg-[#D4A72C] shrink-0"></div>
        <span class="text-[6.5px] tracking-[0.08em] text-white/60 uppercase whitespace-nowrap">Open E-Library</span>
      </div>
    </div>`;
  }

  function generateAccessionNo(seq) {
    const yr = new Date().getFullYear();
    return `DAL-${yr}-${String(seq).padStart(5, "0")}`;
  }

  return {
    escapeHtml,
    safeUrl,
    formatDate,
    formatCurrency,
    showToast,
    parseCsv,
    downloadFile,
    exportCsv,
    generateBarcodeSvg,
    generateQrSvg,
    coverPlaceholder,
    generateAccessionNo
  };
})();
