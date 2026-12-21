(function () {
  const REPO = 'Binh205/Exam-Studio';
  const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
  const FALLBACK_URL = `https://github.com/${REPO}/releases/latest`;
  const CACHE_KEY = 'exam-studio-latest-release-v1';
  const CACHE_TTL_MS = 5 * 60 * 1000;

  // 1. Theme toggle
  const toggleBtn = document.getElementById('theme-toggle');
  const metaTheme = document.getElementById('meta-theme-color');

  function applyTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      if (metaTheme) metaTheme.setAttribute('content', '#141416');
    } else {
      document.documentElement.removeAttribute('data-theme');
      if (metaTheme) metaTheme.setAttribute('content', '#f8f6f0');
    }
    try {
      localStorage.setItem('exam-studio-site-theme', theme);
    } catch (_) {}
  }

  if (toggleBtn) {
    toggleBtn.addEventListener('click', function () {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      applyTheme(isDark ? 'light' : 'dark');
    });
  }

  // 1b. Sticky glass navbar shadow & active section scrollspy
  const headerEl = document.querySelector('.site-header');
  const navLinks = Array.from(document.querySelectorAll('.header-nav a[href^="#"]'));
  const navSections = navLinks
    .map(function (link) {
      const id = link.getAttribute('href').slice(1);
      const el = document.getElementById(id);
      return el ? { id: id, link: link, el: el } : null;
    })
    .filter(Boolean);

  function setActiveNav(id) {
    navSections.forEach(function (item) {
      item.link.classList.toggle('is-active', item.id === id);
    });
  }

  navSections.forEach(function (item) {
    item.link.addEventListener('click', function () {
      setActiveNav(item.id);
    });
  });

  function updateHeaderScrollState() {
    const y = window.scrollY || window.pageYOffset || 0;
    if (headerEl) {
      headerEl.classList.toggle('is-scrolled', y > 8);
    }

    if (!navSections.length) return;
    const headerHeight = headerEl ? headerEl.offsetHeight : 68;
    const threshold = headerHeight + 48;
    const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 24;

    let activeId = navSections[0].id;
    if (nearBottom) {
      activeId = navSections[navSections.length - 1].id;
    } else {
      for (let i = 0; i < navSections.length; i++) {
        if (navSections[i].el.getBoundingClientRect().top <= threshold) {
          activeId = navSections[i].id;
        }
      }
    }

    setActiveNav(activeId);
  }

  window.addEventListener('scroll', updateHeaderScrollState, { passive: true });
  window.addEventListener('resize', updateHeaderScrollState, { passive: true });
  updateHeaderScrollState();

  // 2. Interactive miniature Exam Studio preview
  const optionsWrap = document.getElementById('demo-options');
  const feedbackEl = document.getElementById('demo-feedback');
  if (optionsWrap && feedbackEl) {
    const buttons = Array.from(optionsWrap.querySelectorAll('.demo-option'));
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const isCorrect = btn.getAttribute('data-correct') === 'true';
        buttons.forEach(function (b) {
          b.classList.remove('is-correct', 'is-wrong');
        });
        if (isCorrect) {
          btn.classList.add('is-correct');
          feedbackEl.className = 'demo-feedback is-correct';
          feedbackEl.innerHTML =
            '<strong>Chính xác!</strong> Exam Studio lưu toàn bộ ngân hàng câu hỏi, tài liệu và lịch sử làm bài trong SQLite ngay trên máy bạn.';
        } else {
          btn.classList.add('is-wrong');
          const rightBtn = buttons.find(function (b) {
            return b.getAttribute('data-correct') === 'true';
          });
          if (rightBtn) rightBtn.classList.add('is-correct');
          feedbackEl.className = 'demo-feedback is-wrong';
          feedbackEl.innerHTML =
            '<strong>Chưa đúng.</strong> Đáp án đúng là <strong>B</strong> — dữ liệu được lưu cục bộ trong SQLite và dùng 100% offline.';
        }
      });
    });
  }

  // 3. Fetch latest Windows .exe release from GitHub Releases API
  const downloadBtn = document.getElementById('win-download-btn');
  const metaEl = document.getElementById('win-release-meta');
  const fileNameEl = document.getElementById('win-file-name');
  const releasesLink = document.getElementById('all-releases-link');

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    return mb >= 10 ? `${mb.toFixed(1)} MB` : `${mb.toFixed(2)} MB`;
  }

  function formatDateVi(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  function renderRelease(info) {
    if (!downloadBtn || !metaEl) return;
    if (info && info.downloadUrl) {
      downloadBtn.href = info.downloadUrl;
      downloadBtn.setAttribute('download', info.fileName || '');
      const parts = [];
      if (info.tag) parts.push(info.tag);
      if (info.sizeText) parts.push(info.sizeText);
      if (info.dateText) parts.push(info.dateText);
      metaEl.textContent = parts.length ? parts.join(' • ') : 'Bản mới nhất cho Windows 64-bit';
      if (fileNameEl && info.fileName) {
        fileNameEl.textContent = info.fileName;
      }
      if (releasesLink && info.releaseUrl) {
        releasesLink.href = info.releaseUrl;
      }
    } else {
      downloadBtn.href = FALLBACK_URL;
      metaEl.textContent = 'Mở trang phát hành mới nhất trên GitHub';
    }
  }

  function readCache() {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;
      return parsed.data;
    } catch (_) {
      return null;
    }
  }

  function writeCache(data) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data: data }));
    } catch (_) {}
  }

  async function loadLatestRelease() {
    const cached = readCache();
    if (cached) {
      renderRelease(cached);
      return;
    }

    try {
      const res = await fetch(API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const release = await res.json();
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const exeAsset = assets.find(function (a) {
        return typeof a.name === 'string' && /\.exe$/i.test(a.name);
      });

      const info = {
        tag: release.tag_name || release.name || '',
        releaseUrl: release.html_url || FALLBACK_URL,
        fileName: exeAsset ? exeAsset.name : '',
        downloadUrl: exeAsset ? exeAsset.browser_download_url : release.html_url || FALLBACK_URL,
        sizeText: exeAsset ? formatBytes(exeAsset.size) : '',
        dateText: formatDateVi(release.published_at),
      };

      writeCache(info);
      renderRelease(info);
    } catch (_) {
      renderRelease(null);
    }
  }

  loadLatestRelease();
})();
