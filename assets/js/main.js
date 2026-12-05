(() => {
  const root = document.documentElement;

  // 1. Theme Toggle
  const savedTheme = localStorage.getItem('mh-theme') || 'dark';
  root.setAttribute('data-theme', savedTheme);

  const syncThemeIcons = (theme) => {
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      const sun = btn.querySelector('.icon-sun');
      const moon = btn.querySelector('.icon-moon');
      if (sun && moon) {
        sun.style.display = theme === 'dark' ? 'block' : 'none';
        moon.style.display = theme === 'light' ? 'block' : 'none';
      }
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    });
  };

  syncThemeIcons(savedTheme);
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      localStorage.setItem('mh-theme', next);
      syncThemeIcons(next);
    });
  });

  // 2. Toast + Copy
  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  };

  document.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-copy]');
    if (!copyBtn) return;
    e.preventDefault();
    const val = copyBtn.dataset.copy;
    try {
      await navigator.clipboard.writeText(val);
      showToast(`Copied: ${val}`);
    } catch {
      showToast(val);
    }
  });

  // 3. Markdown Helpers
  const escapeHtml = (str) =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const formatDate = (iso) => {
    const d = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const readingTime = (md) => {
    const words = (md || '').trim().split(/\s+/).filter(Boolean).length;
    return `${Math.max(1, Math.round(words / 200))} min read`;
  };

  const inlineMd = (text) => {
    let s = escapeHtml(text);
    // Inline code first
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Links [label](url)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|[^\s)]+)\)/g, (_, label, url) => {
      const ext = url.startsWith('http') ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${url}"${ext}>${label}</a>`;
    });
    // Bold & Italic
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return s;
  };

  const renderMarkdown = (md) => {
    const lines = (md || '').replace(/\r\n/g, '\n').trim().split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      if (line.trim().startsWith('```')) {
        const lang = line.trim().slice(3).trim() || 'code';
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing ```
        const rawCode = codeLines.join('\n');
        html.push(
          `<div class="code-wrap"><div class="code-bar"><span>${escapeHtml(lang)}</span><button class="copy-btn" type="button" data-copy="${escapeHtml(rawCode)}">Copy</button></div><pre><code>${escapeHtml(rawCode)}</code></pre></div>`
        );
        continue;
      }

      if (!line.trim()) {
        i++;
        continue;
      }

      // Headings
      const hMatch = line.match(/^(#{2,3})\s+(.*)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        html.push(`<h${level}>${inlineMd(hMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Blockquote
      if (line.trim().startsWith('> ')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('> ')) {
          quoteLines.push(lines[i].trim().slice(2));
          i++;
        }
        html.push(`<blockquote><p>${inlineMd(quoteLines.join(' '))}</p></blockquote>`);
        continue;
      }

      // Unordered list
      if (/^[-*]\s+/.test(line.trim())) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(`<li>${inlineMd(lines[i].trim().replace(/^[-*]\s+/, ''))}</li>`);
          i++;
        }
        html.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // Paragraph
      const para = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith('```') &&
        !/^#{2,3}\s+/.test(lines[i]) &&
        !lines[i].trim().startsWith('> ') &&
        !/^[-*]\s+/.test(lines[i].trim())
      ) {
        para.push(lines[i].trim());
        i++;
      }
      html.push(`<p>${inlineMd(para.join(' '))}</p>`);
    }

    return html.join('\n');
  };

  // 4. Render Blog Lists (Home & Blog Page)
  const posts = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];

  const createPostRow = (post) => {
    const a = document.createElement('a');
    a.className = 'list-row';
    a.href = `post.html?slug=${encodeURIComponent(post.slug)}`;
    const tags = (post.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
    a.innerHTML = `
      <div class="row-top">
        <span class="row-title">${escapeHtml(post.title)}</span>
        <span class="row-date">${formatDate(post.date)} &middot; ${readingTime(post.content)}</span>
      </div>
      <p class="row-desc">${escapeHtml(post.summary)}</p>
      ${tags ? `<div class="row-tags">${tags}</div>` : ''}
    `;
    return a;
  };

  const recentEl = document.getElementById('recentPosts');
  if (recentEl) {
    posts.slice(0, 3).forEach((p) => recentEl.appendChild(createPostRow(p)));
  }

  const blogListEl = document.getElementById('blogList');
  const tagFiltersEl = document.getElementById('tagFilters');
  if (blogListEl) {
    let activeTag = 'All';
    const allTags = ['All', ...new Set(posts.flatMap((p) => p.tags || []))];

    const renderBlogList = () => {
      blogListEl.innerHTML = '';
      const filtered = activeTag === 'All' ? posts : posts.filter((p) => (p.tags || []).includes(activeTag));
      filtered.forEach((p) => blogListEl.appendChild(createPostRow(p)));
    };

    if (tagFiltersEl) {
      allTags.forEach((tag) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `filter-pill${tag === 'All' ? ' active' : ''}`;
        btn.textContent = tag;
        btn.addEventListener('click', () => {
          activeTag = tag;
          tagFiltersEl.querySelectorAll('.filter-pill').forEach((b) => b.classList.toggle('active', b === btn));
          renderBlogList();
        });
        tagFiltersEl.appendChild(btn);
      });
    }

    renderBlogList();
  }

  // 5. Single Post Reader
  const articleEl = document.getElementById('articleContainer');
  if (articleEl) {
    const params = new URLSearchParams(window.location.search);
    const slug = params.get('slug');
    const idx = posts.findIndex((p) => p.slug === slug);
    const post = idx >= 0 ? posts[idx] : posts[0];

    if (post) {
      document.title = `${post.title} — Mahmoud Hamed`;
      document.getElementById('articleTitle').textContent = post.title;
      document.getElementById('articleDate').textContent = formatDate(post.date);
      document.getElementById('articleReadTime').textContent = readingTime(post.content);

      const tagsWrap = document.getElementById('articleTags');
      if (tagsWrap) {
        tagsWrap.innerHTML = (post.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
      }

      document.getElementById('articleBody').innerHTML = renderMarkdown(post.content);

      const navWrap = document.getElementById('postNav');
      if (navWrap) {
        const currentIdx = posts.indexOf(post);
        const prev = posts[currentIdx + 1];
        const next = posts[currentIdx - 1];
        navWrap.innerHTML = '';

        if (next) {
          navWrap.innerHTML += `<a class="post-nav-card" href="post.html?slug=${encodeURIComponent(next.slug)}"><span class="post-nav-label">&larr; Newer</span><span class="post-nav-title">${escapeHtml(next.title)}</span></a>`;
        } else {
          navWrap.innerHTML += '<div></div>';
        }

        if (prev) {
          navWrap.innerHTML += `<a class="post-nav-card" style="text-align:right" href="post.html?slug=${encodeURIComponent(prev.slug)}"><span class="post-nav-label">Older &rarr;</span><span class="post-nav-title">${escapeHtml(prev.title)}</span></a>`;
        }
      }
    }
  }
})();
