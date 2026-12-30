/**
 * Open E-Library — AI-Powered Research (13-Source Grouped Federated Search)
 * Zero-API-key parallel search across local catalog + 12 trusted open-access repositories.
 */
window.LMSFederatedSearch = (() => {
  const PAGE_SIZE = 20;

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const stripHtml = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  const safeHref = (url) => {
    const raw = String(url || "").trim();
    if (!raw) return "";
    try {
      const u = new URL(raw, window.location.origin);
      return (u.protocol === "https:" || u.protocol === "http:") ? u.href : "";
    } catch {
      return "";
    }
  };

  const fmtNum = (n) => {
    const num = Number(n || 0);
    if (!Number.isFinite(num) || num <= 0) return "0";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    if (num >= 10_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
    return num.toLocaleString("en-US");
  };

  const reconstructAbstract = (inv) => {
    if (!inv || typeof inv !== "object") return "";
    const words = [];
    Object.entries(inv).forEach(([word, positions]) => {
      if (Array.isArray(positions)) {
        positions.forEach((p) => { words[p] = word; });
      }
    });
    return words.filter(Boolean).join(" ").trim();
  };

  // Strict ethical & child-safety filter (blocks adult/NSFW/CSAM/exploitation + excluded domains)
  const BLOCKED_DOMAINS = [
    "researchhub.com",
    "pornhub.com", "xvideos.com", "xnxx.com", "redtube.com", "youporn.com",
    "onlyfans.com", "xhamster.com", "chaturbate.com", "spankbang.com",
    "brazzers.com", "xnxx", "porntube", "eporner", "youjizz", "hentai"
  ];
  const UNSAFE_PATTERNS = [
    /\b(porn|porno|pornography|pornstar|xxx|nsfw|hentai|erotica|erotic|xnxx|xvideos|pornhub|redtube|youporn|xhamster|onlyfans|spankbang|brazzers|chaturbate)\b/i,
    /\b(dick|dicks|cock|cocks|pussy|pussies|cunt|boob|boobs|tit|tits|titties|asshole|blowjob|handjob|rimjob|footjob|cum|cumshot|jizz|dildo|vibrator|masturbat\w*|fap|orgasm|horny|slut|whore|milf|bdsm|fetish|kink\w*|nude|nudes|nudity|stripper|escort|camgirl|camboy|hooker|brothel|prostitut\w*)\b/i,
    /\b(sex|sexual|sexuality|sexually|intercourse|penis|vagina|vulva|clitoris|genital\w*|anal\s*sex|oral\s*sex|group\s*sex|threesome|foursome|sex\s*tape|sex\s*video|sex\s*research|adult\s*film|adult\s*video|adult\s*content)\b/i,
    /\b(child\s*(porn|sex|abuse|exploitation|rape|molest)|csam|cp\b|pedophil\w*|paedophil\w*|loli|lolita|shota|underage\s*sex|minor\s*sex|rape\w*|bestiality|zoophilia|necrophilia|incest|snuff|revenge\s*porn)\b/i
  ];

  const isSafeText = (s) => {
    const text = String(s || "");
    if (!text) return true;
    return !UNSAFE_PATTERNS.some((re) => re.test(text));
  };

  const isSafeUrl = (url) => {
    const u = String(url || "").toLowerCase();
    if (!u) return true;
    return !BLOCKED_DOMAINS.some((d) => u.includes(d));
  };

  const isSafeResult = (item) => {
    return isSafeUrl(item.url)
      && isSafeText(item.title)
      && isSafeText(item.abstract)
      && isSafeText(item.author);
  };

  const STOP_WORDS = new Set(["and","or","the","in","on","of","for","to","a","an","with","by","at","from","is","are","was","were","be","about","how","what","why","when","where","between","into","that","this","these","those","as","it","its","their","your","our"]);

  const extractKeywords = (q) => {
    const raw = String(q || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);
    const filtered = raw.filter((t) => !STOP_WORDS.has(t));
    return filtered.length ? filtered : raw;
  };

  const scoreItemRelevance = (item, keywords) => {
    if (!keywords.length) return { score: 50, matched: 0, pct: 50 };
    const title = String(item.title || "").toLowerCase();
    const abs = String(item.abstract || "").toLowerCase();
    const auth = String(item.author || "").toLowerCase();
    const phrase = keywords.join(" ");
    let score = 0;
    let matched = 0;
    if (phrase.length > 2 && title.includes(phrase)) score += 48;
    else if (phrase.length > 2 && abs.includes(phrase)) score += 26;
    keywords.forEach((kw) => {
      if (title.includes(kw)) { score += 22; matched += 1; }
      else if (abs.includes(kw)) { score += 10; matched += 1; }
      else if (auth.includes(kw)) { score += 5; matched += 1; }
    });
    if (keywords.length > 1 && matched === keywords.length) score += 28;
    const maxScore = 48 + keywords.length * 22 + (keywords.length > 1 ? 28 : 0);
    const pct = Math.min(99, Math.max(0, Math.round((score / Math.max(1, maxScore)) * 100)));
    return { score, matched, pct };
  };

  const clipText = (s, max = 210) => {
    const clean = stripHtml(s);
    if (!clean) return "";
    return clean.length > max ? clean.slice(0, max).replace(/\s+\S*$/, "") + "…" : clean;
  };

  const GROUPS = [
    { id: "catalogue", name: "Library Catalogue", sourceIds: ["local"] },
    { id: "academic", name: "Academic Research", sourceIds: ["openalex", "semanticscholar", "arxiv"] },
    { id: "journals", name: "Open Access Journals", sourceIds: ["doaj", "pubmed", "europepmc"] },
    { id: "repositories", name: "Digital Repositories", sourceIds: ["openlibrary", "internetarchive", "zenodo"] },
    { id: "scholarly", name: "Scholarly Databases", sourceIds: ["crossref", "hal", "openaire"] }
  ];

  const SOURCE_BADGE_CLASS = {
    openalex: "bg-sky-50 text-sky-800 border-sky-200",
    crossref: "bg-indigo-50 text-indigo-800 border-indigo-200",
    doaj: "bg-emerald-50 text-emerald-800 border-emerald-200",
    semanticscholar: "bg-blue-50 text-blue-800 border-blue-200",
    pubmed: "bg-teal-50 text-teal-900 border-teal-300",
    europepmc: "bg-teal-50 text-teal-800 border-teal-200",
    arxiv: "bg-rose-50 text-rose-800 border-rose-200",
    zenodo: "bg-violet-50 text-violet-800 border-violet-200",
    hal: "bg-amber-50 text-amber-800 border-amber-200",
    openlibrary: "bg-yellow-50 text-yellow-900 border-yellow-300",
    internetarchive: "bg-slate-100 text-slate-800 border-slate-300",
    openaire: "bg-cyan-50 text-cyan-800 border-cyan-200"
  };

  const SPARKLE_SVG = `<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d="M12 2l2.1 6.3L20.5 10l-6.4 1.7L12 18l-2.1-6.3L3.5 10l6.4-1.7L12 2zm7 12l.9 2.6L22.5 17.5l-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9L19 14z"/></svg>`;

  const BOOKS_ICON_SVG = `
    <svg viewBox="0 0 92 64" class="w-12 h-9 shrink-0" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <line x1="6" y1="54" x2="80" y2="54" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
      <rect x="12" y="42" width="56" height="10" rx="2.5" fill="#10243A"/>
      <rect x="52" y="44" width="12" height="6" rx="1" fill="#254A73"/>
      <rect x="18" y="30" width="48" height="10" rx="2.5" fill="#D4A72C"/>
      <rect x="22" y="32" width="10" height="6" rx="1" fill="#F0CF65"/>
      <rect x="10" y="18" width="52" height="10" rx="2.5" fill="#8FA3B8"/>
      <rect x="44" y="20" width="12" height="6" rx="1" fill="#CBD5E1"/>
      <circle cx="62" cy="22" r="10.5" fill="#FFFFFF" fill-opacity="0.85" stroke="#10243A" stroke-width="2.6"/>
      <line x1="69.5" y1="29.5" x2="77" y2="37.5" stroke="#D4A72C" stroke-width="3.4" stroke-linecap="round"/>
    </svg>
  `;

  let activeRunId = 0;
  let activeFilterType = "all"; // "all" | "group" | "source"
  let activeFilterValue = "all";
  let expandedGroupId = null;
  let activeSort = "relevance";
  let currentPage = 1;
  let lastResults = [];
  let lastQuery = "";
  let sourceState = [];
  let isBannerCollapsed = false;
  let isBannerDismissed = false;
  let autoCollapseTimer = null;

  async function fetchWithTimeout(url, timeoutMs = 11000, asText = false) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return asText ? await res.text() : await res.json();
    } finally {
      clearTimeout(t);
    }
  }

  function cleanDoi(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    return s.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim();
  }

  function buildSources(q, localCount) {
    const cleanQ = extractKeywords(q).join(" ") || q;
    const enc = encodeURIComponent(cleanQ);
    return [
      {
        id: "local",
        name: "Library catalogue",
        run: async () => ({ count: localCount, items: [] })
      },
      {
        id: "openalex",
        name: "OpenAlex",
        run: async () => {
          const data = await fetchWithTimeout(`https://api.openalex.org/works?search=${enc}&per-page=8&select=id,title,publication_year,authorships,doi,open_access,primary_location,abstract_inverted_index`);
          const total = data?.meta?.count ?? (data?.results?.length || 0);
          const items = (data?.results || []).map((w) => {
            const authors = (w.authorships || []).slice(0, 3).map((a) => a.author?.display_name).filter(Boolean).join(", ");
            const doi = cleanDoi(w.doi);
            const url = w.open_access?.oa_url || w.primary_location?.landing_page_url || (doi ? `https://doi.org/${doi}` : w.id) || "";
            return {
              sourceId: "openalex",
              sourceName: "OpenAlex",
              title: w.title || "Untitled",
              author: authors || "OpenAlex Author",
              year: w.publication_year || "",
              abstract: clipText(reconstructAbstract(w.abstract_inverted_index)) || "Peer-reviewed scholarly record indexed by OpenAlex.",
              doi,
              type: "Academic Paper",
              url: safeHref(url)
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "semanticscholar",
        name: "Semantic Scholar",
        run: async () => {
          const data = await fetchWithTimeout(`https://api.semanticscholar.org/graph/v1/paper/search?query=${enc}&limit=8&fields=title,authors,year,abstract,url,openAccessPdf,externalIds`);
          const total = data?.total ?? (data?.data?.length || 0);
          const items = (data?.data || []).map((p) => {
            const authors = (p.authors || []).slice(0, 3).map((a) => a.name).filter(Boolean).join(", ");
            const doi = cleanDoi(p.externalIds?.DOI);
            return {
              sourceId: "semanticscholar",
              sourceName: "Semantic Scholar",
              title: p.title || "Untitled",
              author: authors || "Semantic Scholar",
              year: p.year || "",
              abstract: clipText(p.abstract) || "AI-indexed research publication from Semantic Scholar.",
              doi,
              type: p.openAccessPdf?.url ? "Open-Access PDF" : "Research Paper",
              url: safeHref(p.openAccessPdf?.url || p.url || (doi ? `https://doi.org/${doi}` : ""))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "arxiv",
        name: "arXiv",
        run: async () => {
          const xmlText = await fetchWithTimeout(`https://export.arxiv.org/api/query?search_query=all:${enc}&start=0&max_results=8`, 14000, true);
          const doc = new DOMParser().parseFromString(xmlText, "application/xml");
          const entries = Array.from(doc.getElementsByTagName("entry"));
          const totalEl = doc.getElementsByTagNameNS("http://a9.com/-/spec/opensearch/1.1/", "totalResults")[0] || doc.getElementsByTagName("opensearch:totalResults")[0];
          const total = Number(totalEl?.textContent || entries.length || 0);
          const items = entries.map((e) => {
            const title = (e.getElementsByTagName("title")[0]?.textContent || "Untitled").replace(/\s+/g, " ").trim();
            const summary = clipText(e.getElementsByTagName("summary")[0]?.textContent || "");
            const authors = Array.from(e.getElementsByTagName("author")).slice(0, 3).map((a) => a.getElementsByTagName("name")[0]?.textContent || "").filter(Boolean).join(", ");
            const pub = (e.getElementsByTagName("published")[0]?.textContent || "").slice(0, 4);
            const idUrl = (e.getElementsByTagName("id")[0]?.textContent || "").trim();
            return {
              sourceId: "arxiv",
              sourceName: "arXiv",
              title,
              author: authors || "arXiv Author",
              year: pub,
              abstract: summary || "Open-access scientific preprint hosted on arXiv.",
              doi: "",
              type: "Preprint PDF",
              url: safeHref(idUrl.replace(/^http:/, "https:"))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "doaj",
        name: "DOAJ",
        run: async () => {
          const data = await fetchWithTimeout(`https://doaj.org/api/search/articles/${enc}?pageSize=8`);
          const total = data?.total ?? (data?.results?.length || 0);
          const items = (data?.results || []).map((r) => {
            const b = r.bibjson || {};
            const authors = (b.author || []).slice(0, 3).map((a) => a.name).filter(Boolean).join(", ");
            const linkObj = (b.link || []).find((l) => l.type === "fulltext") || (b.link || [])[0];
            const doiObj = (b.identifier || []).find((i) => i.type === "doi");
            const doi = cleanDoi(doiObj?.id);
            return {
              sourceId: "doaj",
              sourceName: "DOAJ",
              title: b.title || "Untitled",
              author: authors || b.journal?.title || "DOAJ Journal",
              year: b.year || "",
              abstract: clipText(b.abstract) || `Open-access journal article${b.journal?.title ? ` in ${b.journal.title}` : ""}.`,
              doi,
              type: "Open-Access Journal",
              url: safeHref(linkObj?.url || (doi ? `https://doi.org/${doi}` : ""))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "pubmed",
        name: "PubMed",
        run: async () => {
          const s = await fetchWithTimeout(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${enc}&retmode=json&retmax=8`);
          const ids = s?.esearchresult?.idlist || [];
          const total = Number(s?.esearchresult?.count || ids.length || 0);
          if (!ids.length) return { count: total, items: [] };
          const sum = await fetchWithTimeout(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(",")}&retmode=json`);
          const resObj = sum?.result || {};
          const items = ids.map((id) => {
            const r = resObj[id] || {};
            const authors = (r.authors || []).slice(0, 3).map((a) => a.name).filter(Boolean).join(", ");
            const doiObj = (r.articleids || []).find((a) => a.idtype === "doi");
            const doi = cleanDoi(doiObj?.value);
            return {
              sourceId: "pubmed",
              sourceName: "PubMed",
              title: r.title || "Untitled",
              author: authors || r.fulljournalname || "PubMed",
              year: String(r.pubdate || "").slice(0, 4),
              abstract: r.fulljournalname ? `Published in ${r.fulljournalname}${r.pubdate ? ` (${r.pubdate})` : ""}. Indexed by NCBI PubMed.` : "Biomedical & life sciences citation indexed by NCBI PubMed.",
              doi,
              type: "Medical / Health",
              url: safeHref(`https://pubmed.ncbi.nlm.nih.gov/${id}/`)
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "europepmc",
        name: "Europe PMC",
        run: async () => {
          const data = await fetchWithTimeout(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${enc}&format=json&pageSize=8`);
          const total = data?.hitCount ?? (data?.resultList?.result?.length || 0);
          const items = (data?.resultList?.result || []).map((r) => {
            const doi = cleanDoi(r.doi);
            return {
              sourceId: "europepmc",
              sourceName: "Europe PMC",
              title: r.title || "Untitled",
              author: r.authorString || r.journalTitle || "Europe PMC",
              year: r.pubYear || "",
              abstract: clipText(r.abstractText) || (r.journalTitle ? `Published in ${r.journalTitle}. Indexed by Europe PMC.` : "Open-access life science article indexed by Europe PMC."),
              doi,
              type: "Biomedical / Science",
              url: safeHref(r.pmcid ? `https://europepmc.org/article/PMC/${r.pmcid}` : (doi ? `https://doi.org/${doi}` : `https://europepmc.org/search?query=${enc}`))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "openlibrary",
        name: "Open Library",
        run: async () => {
          const data = await fetchWithTimeout(`https://openlibrary.org/search.json?q=${enc}&has_fulltext=true&limit=8&fields=key,title,author_name,first_publish_year,first_sentence,subject`);
          const total = data?.numFound ?? (data?.docs?.length || 0);
          const items = (data?.docs || []).map((d) => {
            const sent = Array.isArray(d.first_sentence) ? d.first_sentence[0] : d.first_sentence;
            const subj = Array.isArray(d.subject) ? d.subject.slice(0, 3).join(", ") : "";
            return {
              sourceId: "openlibrary",
              sourceName: "Open Library",
              title: d.title || "Untitled",
              author: Array.isArray(d.author_name) ? d.author_name.slice(0, 3).join(", ") : "Open Library Author",
              year: d.first_publish_year || "",
              abstract: clipText(sent || (subj ? `Topics: ${subj}.` : "")) || "Free borrowable or readable e-book from Open Library.",
              doi: "",
              type: "Free E-Book",
              url: safeHref(d.key ? `https://openlibrary.org${d.key}` : "")
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "internetarchive",
        name: "Internet Archive",
        run: async () => {
          const data = await fetchWithTimeout(`https://archive.org/advancedsearch.php?q=${enc}+AND+mediatype:texts&fl[]=identifier,title,creator,year,description&rows=8&output=json`);
          const total = data?.response?.numFound ?? (data?.response?.docs?.length || 0);
          const items = (data?.response?.docs || []).map((d) => {
            const desc = Array.isArray(d.description) ? d.description[0] : d.description;
            return {
              sourceId: "internetarchive",
              sourceName: "Internet Archive",
              title: Array.isArray(d.title) ? d.title[0] : (d.title || "Untitled"),
              author: Array.isArray(d.creator) ? d.creator.slice(0, 3).join(", ") : (d.creator || "Internet Archive"),
              year: d.year || "",
              abstract: clipText(desc) || "Digitized full-text book or document preserved on Internet Archive.",
              doi: "",
              type: "Full-Text Book",
              url: safeHref(d.identifier ? `https://archive.org/details/${encodeURIComponent(d.identifier)}` : "")
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "zenodo",
        name: "Zenodo",
        run: async () => {
          const data = await fetchWithTimeout(`https://zenodo.org/api/records/?q=${enc}&size=8`);
          const total = data?.hits?.total ?? (data?.hits?.hits?.length || 0);
          const items = (data?.hits?.hits || []).map((h) => {
            const m = h.metadata || {};
            const authors = (m.creators || []).slice(0, 3).map((c) => c.name).filter(Boolean).join(", ");
            const doi = cleanDoi(m.doi || h.doi);
            return {
              sourceId: "zenodo",
              sourceName: "Zenodo",
              title: m.title || "Untitled",
              author: authors || "Zenodo Contributor",
              year: (m.publication_date || "").slice(0, 4),
              abstract: clipText(m.description) || "Open-access research dataset, report, or publication deposited on Zenodo.",
              doi,
              type: m.resource_type?.title || "Research Record",
              url: safeHref(h.links?.html || (doi ? `https://doi.org/${doi}` : ""))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "crossref",
        name: "Crossref",
        run: async () => {
          const data = await fetchWithTimeout(`https://api.crossref.org/works?query=${enc}&rows=8&select=DOI,title,author,published,URL,type,abstract,container-title`);
          const total = data?.message?.["total-results"] ?? (data?.message?.items?.length || 0);
          const items = (data?.message?.items || []).map((w) => {
            const title = Array.isArray(w.title) ? w.title[0] : (w.title || "Untitled");
            const authors = (w.author || []).slice(0, 3).map((a) => [a.given, a.family].filter(Boolean).join(" ")).filter(Boolean).join(", ");
            const yearParts = w.published?.["date-parts"]?.[0] || [];
            const journal = Array.isArray(w["container-title"]) ? w["container-title"][0] : "";
            const doi = cleanDoi(w.DOI);
            return {
              sourceId: "crossref",
              sourceName: "Crossref",
              title,
              author: authors || journal || "Crossref Contributor",
              year: yearParts[0] || "",
              abstract: clipText(w.abstract) || (journal ? `Published in ${journal}. Registered DOI metadata via Crossref.` : "Scholarly publication registered in the Crossref DOI database."),
              doi,
              type: String(w.type || "Journal Article").replace(/-/g, " "),
              url: safeHref(w.URL || (doi ? `https://doi.org/${doi}` : ""))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "hal",
        name: "HAL",
        run: async () => {
          const data = await fetchWithTimeout(`https://api.archives-ouvertes.fr/search/?q=${enc}&wt=json&rows=8&fl=title_s,authFullName_s,producedDateY_i,uri_s,docType_s,abstract_s,doiId_s`);
          const total = data?.response?.numFound ?? (data?.response?.docs?.length || 0);
          const items = (data?.response?.docs || []).map((d) => {
            const abs = Array.isArray(d.abstract_s) ? d.abstract_s[0] : d.abstract_s;
            const doi = cleanDoi(d.doiId_s);
            return {
              sourceId: "hal",
              sourceName: "HAL",
              title: Array.isArray(d.title_s) ? d.title_s[0] : (d.title_s || "Untitled"),
              author: Array.isArray(d.authFullName_s) ? d.authFullName_s.slice(0, 3).join(", ") : (d.authFullName_s || "HAL Author"),
              year: d.producedDateY_i || "",
              abstract: clipText(abs) || "Open-access scholarly publication archived in HAL.",
              doi,
              type: d.docType_s || "Open Archive",
              url: safeHref(d.uri_s || (doi ? `https://doi.org/${doi}` : ""))
            };
          });
          return { count: total, items };
        }
      },
      {
        id: "openaire",
        name: "OpenAIRE",
        run: async () => {
          const data = await fetchWithTimeout(`https://api.openaire.eu/search/publications?keywords=${enc}&format=json&size=8`, 11000);
          const total = Number(data?.response?.header?.total?.$ || data?.response?.results?.result?.length || 0);
          const rawList = data?.response?.results?.result || [];
          const items = rawList.map((r) => {
            const entity = r?.metadata?.["oaf:entity"]?.["oaf:result"] || {};
            const titleObj = Array.isArray(entity.title) ? entity.title[0] : entity.title;
            const title = titleObj?.$ || "Untitled";
            const creators = entity.creator ? (Array.isArray(entity.creator) ? entity.creator : [entity.creator]) : [];
            const author = creators.slice(0, 3).map((c) => c?.$ || "").filter(Boolean).join(", ");
            const descObj = Array.isArray(entity.description) ? entity.description[0] : entity.description;
            const year = String(entity.dateofacceptance?.$ || "").slice(0, 4);
            const web = entity.children?.instance ? (Array.isArray(entity.children.instance) ? entity.children.instance[0] : entity.children.instance) : null;
            const wUrl = web?.webresource ? (Array.isArray(web.webresource) ? web.webresource[0]?.url?.$ : web.webresource?.url?.$) : "";
            return {
              sourceId: "openaire",
              sourceName: "OpenAIRE",
              title,
              author: author || "OpenAIRE Researcher",
              year,
              abstract: clipText(descObj?.$) || "European open-science research output indexed by OpenAIRE.",
              doi: "",
              type: "Research Publication",
              url: safeHref(wUrl || `https://explore.openaire.eu/search/find?keyword=${enc}`)
            };
          });
          return { count: total, items };
        }
      }
    ];
  }

  function getProgressLabel(answered, total) {
    if (answered >= total) return "Search completed";
    if (answered / Math.max(1, total) >= 0.35) return "Collecting results...";
    return "Searching...";
  }

  function getFilteredResults() {
    let list = lastResults.slice();
    if (activeFilterType === "source") {
      list = list.filter((r) => r.sourceId === activeFilterValue);
    } else if (activeFilterType === "group") {
      const grp = GROUPS.find((g) => g.id === activeFilterValue);
      if (grp) list = list.filter((r) => grp.sourceIds.includes(r.sourceId));
    }
    if (activeSort === "newest") {
      list.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
    } else if (activeSort === "source") {
      list.sort((a, b) => a.sourceName.localeCompare(b.sourceName));
    } else {
      list.sort((a, b) => (b._relScore || 0) - (a._relScore || 0) || (b._relMatched || 0) - (a._relMatched || 0) || (Number(b.year) || 0) - (Number(a.year) || 0));
    }
    return list;
  }

  function renderProgressCard(bannerEl) {
    if (!bannerEl) return;
    if (isBannerDismissed) {
      bannerEl.classList.add("hidden");
      bannerEl.innerHTML = "";
      return;
    }

    const total = sourceState.length;
    const answered = sourceState.filter((s) => s.status !== "loading").length;
    const pct = total ? Math.round((answered / total) * 100) : 0;
    const allDone = answered >= total;
    const stageLabel = getProgressLabel(answered, total);
    const byId = new Map(sourceState.map((s) => [s.id, s]));

    // Show ALL 5 groups EXPANDED with every individual source visible live while searching
    const groupsGridHtml = GROUPS.map((grp) => {
      const members = grp.sourceIds.map((id) => byId.get(id)).filter(Boolean);
      const chipsHtml = members.map((s) => {
        if (s.status === "loading") {
          return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white border border-slate-200 text-slate-600">
            <span class="w-2.5 h-2.5 rounded-full border-2 border-[#10243A] border-t-[#D4A72C] animate-spin shrink-0"></span>
            <span class="truncate">${esc(s.name)}</span>
          </span>`;
        }
        if (s.status === "error" || (s.status === "done" && s.count === 0 && s.items.length === 0)) {
          return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 border border-slate-200/80 text-slate-400">
            <span class="truncate">${esc(s.name)}</span>
            <span class="font-bold">${s.status === "error" ? "—" : "0"}</span>
          </span>`;
        }
        return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 border border-emerald-200 text-emerald-900">
          <span class="text-emerald-600 font-bold">✓</span>
          <span class="truncate">${esc(s.name)}</span>
          <span class="px-1.5 py-0.2 rounded-full bg-white text-emerald-800 text-[10px] font-bold tabular-nums">${fmtNum(s.count)}</span>
        </span>`;
      }).join("");

      return `
        <div class="bg-white rounded-xl border border-slate-200/80 p-3 flex flex-col gap-2">
          <div class="text-[11px] font-bold uppercase tracking-wider text-[#10243A] border-b border-slate-100 pb-1.5">${esc(grp.name)}</div>
          <div class="flex flex-wrap gap-1.5">${chipsHtml}</div>
        </div>
      `;
    }).join("");

    bannerEl.className = "mb-8 rounded-2xl overflow-hidden bg-white border border-slate-200/90 shadow-lg";
    bannerEl.innerHTML = `
      <div class="bg-gradient-to-r from-[#0B1B2D] via-[#10243A] to-[#17324F] px-5 py-4 sm:px-6 text-white">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3.5 min-w-0">
            <div class="w-12 h-10 rounded-xl bg-white/95 shadow-sm flex items-center justify-center shrink-0">
              ${BOOKS_ICON_SVG}
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#D4A72C]/20 border border-[#D4A72C]/50 text-[#F0CF65] text-[10px] font-bold uppercase tracking-wider">
                  ${SPARKLE_SVG}
                  <span>AI-POWERED RESEARCH</span>
                </span>
                <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold ${allDone ? "text-emerald-300" : "text-slate-200"}">
                  <span class="w-1.5 h-1.5 rounded-full ${allDone ? "bg-emerald-400" : "bg-[#F0CF65] animate-pulse"}"></span>
                  <span>${stageLabel}</span>
                </span>
              </div>
              <h3 class="text-sm sm:text-base font-semibold text-white mt-1 truncate">
                ${allDone ? `${lastResults.length} safe, verified results ready for “${esc(lastQuery)}”` : `Scanning all ${total} sources across 5 groups for “${esc(lastQuery)}”…`}
              </h3>
            </div>
          </div>
          <div class="text-right shrink-0">
            <div class="text-base font-bold tabular-nums ${allDone ? "text-emerald-300" : "text-[#F0CF65]"} leading-none">${pct}%</div>
            <div class="text-[10px] text-slate-300 mt-0.5">${answered}/${total} sources</div>
          </div>
        </div>
        <div class="w-full h-1.5 bg-white/15 rounded-full overflow-hidden mt-3.5">
          <div class="h-full bg-gradient-to-r from-[#D4A72C] via-[#F0CF65] to-emerald-400 rounded-full transition-all duration-300" style="width:${pct}%"></div>
        </div>
      </div>
      <div class="p-4 sm:p-5 bg-slate-50/80 border-t border-slate-100">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          ${groupsGridHtml}
        </div>
      </div>
    `;
  }

  function renderExternalResults(resultsEl) {
    if (!resultsEl) return;
    const filtered = getFilteredResults();

    if (!filtered.length) {
      resultsEl.classList.add("hidden");
      resultsEl.innerHTML = "";
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;
    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const shown = filtered.slice(startIdx, startIdx + PAGE_SIZE);
    const fromNum = startIdx + 1;
    const toNum = Math.min(filtered.length, startIdx + shown.length);

    let activeLabel = "All Research Sources";
    if (activeFilterType === "group") {
      activeLabel = GROUPS.find((g) => g.id === activeFilterValue)?.name || activeFilterValue;
    } else if (activeFilterType === "source") {
      activeLabel = sourceState.find((s) => s.id === activeFilterValue)?.name || activeFilterValue;
    }

    resultsEl.classList.remove("hidden");
    resultsEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 mb-5 pt-8 border-t border-slate-200">
        <div>
          <div class="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#B8860B] mb-1">
            ${SPARKLE_SVG}
            <span>AI-POWERED RESEARCH RESULTS</span>
          </div>
          <h2 class="font-display text-2xl font-bold text-[#10243A]">Open-Access Research &amp; Free E-Books</h2>
          <p class="text-xs text-slate-500 mt-0.5">Showing <strong>${fromNum}–${toNum}</strong> of <strong>${filtered.length}</strong> organized results from <strong>${esc(activeLabel)}</strong> (20 per page)</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <select id="fed-sort-select" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#10243A] focus:outline-none focus:border-[#10243A]">
            <option value="relevance" ${activeSort === "relevance" ? "selected" : ""}>Sort: Relevance</option>
            <option value="newest" ${activeSort === "newest" ? "selected" : ""}>Sort: Newest First</option>
            <option value="source" ${activeSort === "source" ? "selected" : ""}>Sort: By Source</option>
          </select>
          ${activeFilterType !== "all" ? `<button type="button" id="fed-show-all-btn" class="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#10243A]">Show All</button>` : ""}
        </div>
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        ${shown.map((item) => {
          const badgeCls = SOURCE_BADGE_CLASS[item.sourceId] || "bg-emerald-50 text-emerald-800 border-emerald-200";
          const doiUrl = item.doi ? safeHref(`https://doi.org/${item.doi}`) : "";
          return `
            <article class="group bg-white border border-slate-200 border-l-4 border-l-[#10243A] hover:border-l-[#D4A72C] hover:-translate-y-1 hover:shadow-xl rounded-2xl p-5 flex flex-col justify-between transition-all duration-200">
              <div>
                <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}">${esc(item.sourceName)}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600">${esc(item.type)}</span>
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    ${item._relPct >= 45 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF6DC] text-[#9A6B00] border border-[#D4A72C]/40">${item._relPct >= 75 ? "Top Match" : `${item._relPct}% match`}</span>` : ""}
                    <span class="text-xs font-bold tabular-nums text-slate-500">${esc(item.year || "—")}</span>
                  </div>
                </div>
                <h3 class="text-base font-bold text-[#10243A] group-hover:text-[#1D4E89] leading-snug transition-colors">
                  ${item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="hover:underline">${esc(item.title)}</a>` : esc(item.title)}
                </h3>
                <p class="text-xs font-medium text-slate-600 mt-1.5">${esc(item.author)}</p>
                <p class="text-xs text-slate-500 leading-relaxed mt-2.5 line-clamp-3">${esc(item.abstract || "")}</p>
              </div>
              <div class="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div class="min-w-0">
                  ${item.doi ? `<a href="${esc(doiUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-mono text-slate-500 hover:text-[#10243A] hover:underline truncate block max-w-[260px]">DOI: ${esc(item.doi)}</a>` : `<span class="text-[11px] text-slate-400">Open-Access External Link</span>`}
                </div>
                ${item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#10243A] group-hover:bg-[#D4A72C] group-hover:text-[#10243A] text-white text-xs font-bold transition whitespace-nowrap">Open Resource <span aria-hidden="true">↗</span></a>` : ""}
              </div>
            </article>
          `;
        }).join("")}
      </div>
      ${totalPages > 1 ? `
        <div class="flex flex-wrap items-center justify-between gap-3 mt-6 pt-4 border-t border-slate-200 text-xs text-slate-600">
          <div>Page <strong class="text-[#10243A]">${currentPage}</strong> of <strong class="text-[#10243A]">${totalPages}</strong> (${filtered.length} total results)</div>
          <div class="flex items-center gap-2">
            <button type="button" id="fed-prev-page" ${currentPage <= 1 ? "disabled" : ""} class="px-4 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 transition">Prev</button>
            <button type="button" id="fed-next-page" ${currentPage >= totalPages ? "disabled" : ""} class="px-4 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 transition">Next</button>
          </div>
        </div>
      ` : ""}
    `;

    resultsEl.querySelector("#fed-sort-select")?.addEventListener("change", (e) => {
      activeSort = e.target.value;
      currentPage = 1;
      renderExternalResults(resultsEl);
    });
    resultsEl.querySelector("#fed-show-all-btn")?.addEventListener("click", () => {
      activeFilterType = "all";
      activeFilterValue = "all";
      currentPage = 1;
      renderProgressCard(document.getElementById("ai-search-banner"));
      renderExternalResults(resultsEl);
    });
    resultsEl.querySelector("#fed-prev-page")?.addEventListener("click", () => {
      if (currentPage > 1) {
        currentPage -= 1;
        renderExternalResults(resultsEl);
        resultsEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    resultsEl.querySelector("#fed-next-page")?.addEventListener("click", () => {
      if (currentPage < totalPages) {
        currentPage += 1;
        renderExternalResults(resultsEl);
        resultsEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  function clear(bannerEl, resultsEl) {
    activeRunId += 1;
    lastResults = [];
    sourceState = [];
    activeFilterType = "all";
    activeFilterValue = "all";
    expandedGroupId = null;
    activeSort = "relevance";
    currentPage = 1;
    if (bannerEl) {
      bannerEl.classList.add("hidden");
      bannerEl.innerHTML = "";
    }
    if (resultsEl) {
      resultsEl.classList.add("hidden");
      resultsEl.innerHTML = "";
    }
  }

  async function run(query, localCount = 0, { bannerEl, resultsEl } = {}) {
    const q = String(query || "").trim();
    if (!q) return;
    if (autoCollapseTimer) { clearTimeout(autoCollapseTimer); autoCollapseTimer = null; }
    isBannerCollapsed = false;
    isBannerDismissed = false;

    if (!isSafeText(q)) {
      activeRunId += 1;
      lastResults = [];
      sourceState = [];
      if (bannerEl) {
        bannerEl.className = "mb-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center justify-between gap-3";
        bannerEl.innerHTML = `<span><strong>Ethical Search Filter:</strong> This library only provides safe, ethical academic and educational resources.</span><button type="button" id="fed-blocked-close" class="px-3 py-1 rounded-lg bg-white border border-rose-200 font-semibold">Close</button>`;
        bannerEl.querySelector("#fed-blocked-close")?.addEventListener("click", () => { bannerEl.classList.add("hidden"); bannerEl.innerHTML = ""; });
      }
      if (resultsEl) { resultsEl.classList.add("hidden"); resultsEl.innerHTML = ""; }
      return;
    }

    const runId = ++activeRunId;
    lastQuery = q;
    lastResults = [];
    activeFilterType = "all";
    activeFilterValue = "all";
    expandedGroupId = null;
    activeSort = "relevance";
    currentPage = 1;

    const sources = buildSources(q, localCount);
    sourceState = sources.map((s) => ({
      id: s.id,
      name: s.name,
      status: "loading",
      count: 0,
      items: []
    }));

    renderProgressCard(bannerEl);
    if (resultsEl) {
      resultsEl.classList.add("hidden");
      resultsEl.innerHTML = "";
    }

    await Promise.allSettled(sources.map(async (src, idx) => {
      try {
        const res = await src.run();
        if (runId !== activeRunId) return;
        sourceState[idx].status = "done";
        sourceState[idx].count = res.count || 0;
        sourceState[idx].items = res.items || [];
        if (res.items?.length) {
          const kws = extractKeywords(lastQuery);
          const relevant = res.items
            .map((it) => {
              const rel = scoreItemRelevance(it, kws);
              return { ...it, _relScore: rel.score, _relMatched: rel.matched, _relPct: rel.pct };
            })
            .filter((it) => isSafeResult(it) && (kws.length === 0 || it._relMatched > 0));
          if (relevant.length) {
            sourceState[idx].items = relevant;
            lastResults = lastResults.concat(relevant);
            renderExternalResults(resultsEl);
          } else {
            sourceState[idx].items = [];
          }
        }
      } catch {
        if (runId !== activeRunId) return;
        sourceState[idx].status = "error";
      }
      renderProgressCard(bannerEl);
    }));
    if (runId === activeRunId && !isBannerDismissed) {
      autoCollapseTimer = setTimeout(() => {
        if (runId === activeRunId) {
          isBannerDismissed = true;
          bannerEl.classList.add("hidden");
          bannerEl.innerHTML = "";
        }
      }, 1800);
    }
  }

  return { run, clear, isSafeQuery: isSafeText };
})();
