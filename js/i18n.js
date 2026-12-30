/**
 * Open E-Library — Bilingual Dictionary (English default + Khmer)
 * Supports live Super Admin overrides loaded from Supabase `settings.ui_overrides`.
 */
window.LMSI18n = (() => {
  const dict = {
    en: {
      brand: "Open E-Library",
      tagline: "",
      nav_home: "Home",
      nav_explore: "Explore Books",
      nav_physical: "Physical Collection",
      nav_digital: "Digital Collection",
      nav_categories: "Categories",
      nav_research: "Research",
      nav_about: "About Us",
      nav_contact: "Contact",
      nav_login: "Sign In",
      nav_portal: "My Library",
      nav_admin: "Admin Center",
      hero_title: "Discover Your Next Read.",
      hero_sub: "Search books, explore resources, and find the knowledge you're looking for.",
      search_placeholder: "Search by Title, Author, ISBN, or Keywords...",
      search_btn: "Search",
      adv_search: "Advanced Search",
      stat_total_resources: "Total Resources",
      stat_total_desc: "Catalog titles & e-books",
      stat_copies: "Physical Books",
      stat_copies_desc: "Copies on library shelves",
      stat_ebooks: "Digital Resources",
      stat_ebooks_desc: "Online reading materials",
      stat_journals: "Journals",
      stat_journals_desc: "Academic journals & papers",
      sec_featured: "Featured Books",
      sec_digital: "Digital Collections",
      sec_new_arrivals: "New Arrivals",
      sec_announcements: "News & Announcements",
      sec_research: "Research & Learning",
      sec_services: "Library Services",
      sec_categories: "Browse Categories",
      sec_contact: "Library Hours & Contact",
      btn_details: "View Details",
      btn_read_more: "Read More",
      btn_read: "Read Online",
      btn_signin_read: "Sign in to Read",
      btn_reserve: "Reserve Copy",
      btn_view_catalog: "View Full Catalog →",
      btn_open_reading_room: "Open Reading Room →",
      btn_view_all_ann: "View All Announcements",
      badge_new_arrival: "New Arrival",
      footer_desc: "A modern digital library platform offering access to print collections, digital e-books, and curated academic research.",
      footer_quick_links: "Useful Links",
      footer_contact_title: "Contact & Location",
      footer_hours_title: "Opening Hours",
      footer_rights: "Open E-Library. Built for free academic publishing."
    },
    kh: {
      brand: "បណ្ណាល័យអេឡិចត្រូនិក",
      tagline: "",
      nav_home: "ទំព័រដើម",
      nav_explore: "ស្វែងរកសៀវភៅ",
      nav_physical: "បណ្តុំសៀវភៅបោះពុម្ព",
      nav_digital: "បណ្តុំឌីជីថល",
      nav_categories: "ប្រភេទសៀវភៅ",
      nav_research: "ស្រាវជ្រាវ",
      nav_about: "អំពីយើង",
      nav_contact: "ទំនាក់ទំនង",
      nav_login: "ចូលគណនី",
      nav_portal: "បណ្ណាល័យរបស់ខ្ញុំ",
      nav_admin: "ផ្ទាំងគ្រប់គ្រង",
      hero_title: "ស្វែងរក។ រុករក។ សិក្សា។",
      hero_sub: "ស្វែងរកសៀវភៅ ឯកសារស្រាវជ្រាវ និងធនធានឌីជីថល ដើម្បីជំរុញការសិក្សា និងពង្រីកចំណេះដឹងរបស់អ្នក។",
      search_placeholder: "ស្វែងរកតាមចំណងជើង អ្នកនិពន្ធ ISBN ឬពាក្យគន្លឹះ...",
      search_btn: "ស្វែងរក",
      adv_search: "ស្វែងរកកម្រិតខ្ពស់",
      stat_total_resources: "ធនធានសរុប",
      stat_total_desc: "ចំណងជើង និងសៀវភៅឌីជីថល",
      stat_copies: "សៀវភៅបោះពុម្ព",
      stat_copies_desc: "ច្បាប់មាននៅលើធ្នើ",
      stat_ebooks: "ធនធានឌីជីថល",
      stat_ebooks_desc: "ឯកសារអានអនឡាញ",
      stat_journals: "ទស្សនាវដ្តីសិក្សា",
      stat_journals_desc: "អត្ថបទ និងទស្សនាវដ្តីស្រាវជ្រាវ",
      sec_featured: "សៀវភៅពិសេស",
      sec_digital: "បណ្តុំសៀវភៅឌីជីថល",
      sec_new_arrivals: "សៀវភៅមកដល់ថ្មី",
      sec_announcements: "ព័ត៌មាន និងសេចក្តីជូនដំណឹង",
      sec_research: "ការស្រាវជ្រាវ និងការសិក្សា",
      sec_services: "សេវាកម្មបណ្ណាល័យ",
      sec_categories: "រុករកតាមប្រភេទ",
      sec_contact: "ម៉ោងធ្វើការ និងទំនាក់ទំនង",
      btn_details: "មើលព័ត៌មានលម្អិត",
      btn_read_more: "អានបន្ថែម",
      btn_read: "អានអនឡាញ",
      btn_signin_read: "ចូលគណនីដើម្បីអាន",
      btn_reserve: "កក់សៀវភៅ",
      btn_view_catalog: "មើលកាតាឡុកទាំងអស់ →",
      btn_open_reading_room: "បើកបន្ទប់អានឌីជីថល →",
      btn_view_all_ann: "មើលសេចក្តីជូនដំណឹងទាំងអស់",
      badge_new_arrival: "មកដល់ថ្មី",
      footer_desc: "បណ្ណាល័យឌីជីថលទំនើប ផ្តល់ជូនសៀវភៅបោះពុម្ព សៀវភៅឌីជីថល និងធនធានស្រាវជ្រាវ។",
      footer_quick_links: "តំណភ្ជាប់មានប្រយោជន៍",
      footer_contact_title: "ទំនាក់ទំនង និងទីតាំង",
      footer_hours_title: "ម៉ោងបើកបម្រើ",
      footer_rights: "បណ្ណាល័យអេឡិចត្រូនិក។ បង្កើតឡើងសម្រាប់ការអប់រំឥតគិតថ្លៃ។"
    }
  };

  let overrides = { en: {}, kh: {} };
  let currentLang = localStorage.getItem("dal_lang") || (window.LMS_CONFIG?.DEFAULT_LANG || "en");

  function setOverrides(raw, settings) {
    const src = raw && typeof raw === "object" ? raw : {};
    overrides = {
      en: { ...(src.en || {}) },
      kh: { ...(src.kh || {}) }
    };
    if (settings?.library_name_en && !/digital angkor/i.test(settings.library_name_en)) {
      overrides.en.brand = settings.library_name_en;
    } else {
      overrides.en.brand = dict.en.brand;
    }
    if (settings?.library_name_kh) overrides.kh.brand = settings.library_name_kh;
    // Strip stale brand/hero overrides from older database rows
    if (/digital angkor/i.test(String(overrides.en.footer_rights || ""))) {
      delete overrides.en.footer_rights;
    }
    if (/preserving knowledge|search\. discover\. learn/i.test(String(overrides.en.hero_title || ""))) {
      delete overrides.en.hero_title;
    }
    if (/search print and digital books|explore books, research materials/i.test(String(overrides.en.hero_sub || ""))) {
      delete overrides.en.hero_sub;
    }
    // Standing rule: keep tagline completely removed
    overrides.en.tagline = "";
    overrides.kh.tagline = "";
    apply();
  }

  function t(key) {
    return (
      (overrides[currentLang] && overrides[currentLang][key]) ||
      (dict[currentLang] && dict[currentLang][key]) ||
      (overrides.en && overrides.en[key]) ||
      dict.en[key] ||
      key
    );
  }

  function getDefaults() {
    return { en: { ...dict.en }, kh: { ...dict.kh } };
  }

  function getOverrides() {
    return { en: { ...overrides.en }, kh: { ...overrides.kh } };
  }

  function apply() {
    document.documentElement.lang = currentLang === "kh" ? "km" : "en";
    document.body.classList.toggle("lang-kh", currentLang === "kh");
    document.title = t("brand");
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
    });
    document.querySelectorAll("[data-lang-toggle]").forEach((btn) => {
      btn.textContent = currentLang === "en" ? "ខ្មែរ / EN" : "EN / ខ្មែរ";
    });
  }

  function toggle() {
    currentLang = currentLang === "en" ? "kh" : "en";
    localStorage.setItem("dal_lang", currentLang);
    apply();
    window.dispatchEvent(new CustomEvent("dal:langchange", { detail: { lang: currentLang } }));
  }

  function getLang() {
    return currentLang;
  }

  return { t, apply, toggle, getLang, setOverrides, getDefaults, getOverrides };
})();
