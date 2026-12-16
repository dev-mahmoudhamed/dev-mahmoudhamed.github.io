(() => {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------
     Theme: saved choice wins, otherwise follow the system.
     (The initial value is set by an inline script in <head> to avoid a flash.)
     ------------------------------------------------------------------ */
  const storage = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, val) { try { localStorage.setItem(key, val); } catch { /* private mode */ } },
  };

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const applyTheme = (theme) => {
    root.setAttribute('data-theme', theme);
    if (themeMeta) themeMeta.setAttribute('content', theme === 'dark' ? '#0e1526' : '#f3f5f8');
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    });
  };

  applyTheme(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      storage.set('mh-theme', next);
    });
  });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!storage.get('mh-theme')) applyTheme(e.matches ? 'dark' : 'light');
  });

  /* ------------------------------------------------------------------
     Toast + copy to clipboard
     ------------------------------------------------------------------ */
  const toastEl = document.getElementById('toast');
  let toastTimer;
  const showToast = (msg) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  };

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    e.preventDefault();
    const value = btn.dataset.copy;
    const label = btn.dataset.copyLabel || 'Copied';
    try {
      await navigator.clipboard.writeText(value);
      showToast(label);
    } catch {
      showToast('Copy failed. Select the text and copy it manually.');
    }
  });

  /* ------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------ */
  const escapeHtml = (str) =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const formatDate = (iso, opts = { year: 'numeric', month: 'short', day: 'numeric' }) => {
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', opts);
  };

  const readingTime = (md) => {
    const words = (md || '').trim().split(/\s+/).filter(Boolean).length;
    return `${Math.max(1, Math.ceil(words / 220))} min read`;
  };

  /* ------------------------------------------------------------------
     Tiny Markdown renderer (headings, paragraphs, lists, quotes, code)
     ------------------------------------------------------------------ */
  const inlineMd = (text) => {
    const codes = [];
    let s = escapeHtml(text).replace(/`([^`]+)`/g, (_, c) => {
      codes.push(c);
      return `\u0000${codes.length - 1}\u0000`;
    });
    s = s.replace(/\[([^\]]+)\]\(([^\s)]+)\)/g, (_, label, url) => {
      const ext = /^https?:/.test(url) ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${url}"${ext}>${label}</a>`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
  };

  const isBlockStart = (line) => /^(```|#{2,3}\s|>\s?|[-*]\s+|\d+\.\s+)/.test(line.trim());

  const renderMarkdown = (md) => {
    const lines = (md || '').replace(/\r\n/g, '\n').trim().split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const t = line.trim();

      if (!t) { i++; continue; }

      if (t.startsWith('```')) {
        const lang = t.slice(3).trim();
        const code = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
        i++;
        const raw = code.join('\n');
        out.push(
          `<div class="code"><div class="code-bar"><span>${escapeHtml(lang || 'code')}</span>` +
          `<button class="copy-btn" type="button" data-copy="${escapeHtml(raw)}" data-copy-label="Code copied">Copy</button></div>` +
          `<pre><code>${escapeHtml(raw)}</code></pre></div>`
        );
        continue;
      }

      const h = t.match(/^(#{2,3})\s+(.*)$/);
      if (h) {
        // "## 1. Title" gets its number as a small chip
        const n = h[2].match(/^(\d+)\.\s+(.*)$/);
        const text = n ? `<span class="num" aria-hidden="true">${n[1]}</span>${inlineMd(n[2])}` : inlineMd(h[2]);
        out.push(`<h${h[1].length}>${text}</h${h[1].length}>`);
        i++;
        continue;
      }

      if (/^>\s?/.test(t)) {
        const q = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) q.push(lines[i++].trim().replace(/^>\s?/, ''));
        out.push(`<blockquote><p>${inlineMd(q.join(' '))}</p></blockquote>`);
        continue;
      }

      const listType = /^[-*]\s+/.test(t) ? 'ul' : /^\d+\.\s+/.test(t) ? 'ol' : null;
      if (listType) {
        const re = listType === 'ul' ? /^[-*]\s+/ : /^\d+\.\s+/;
        const items = [];
        while (i < lines.length && re.test(lines[i].trim())) {
          items.push(`<li>${inlineMd(lines[i++].trim().replace(re, ''))}</li>`);
        }
        out.push(`<${listType}>${items.join('')}</${listType}>`);
        continue;
      }

      const para = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++].trim());
      out.push(`<p>${inlineMd(para.join(' '))}</p>`);
    }

    return out.join('\n');
  };

  /* ------------------------------------------------------------------
     Writing lists (home cards + writing page)
     ------------------------------------------------------------------ */
  const posts = (Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [])
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const postUrl = (post) => `post.html?slug=${encodeURIComponent(post.slug)}`;
  const chipList = (post) => {
    const tags = (post.tags || []).map((t) => `<li class="chip">${escapeHtml(t)}</li>`).join('');
    return tags ? `<ul class="chips">${tags}</ul>` : '';
  };

  // Home: equal cards
  const postCard = (post) => {
    const li = document.createElement('li');
    li.innerHTML = `
      <a class="post-card" href="${postUrl(post)}">
        <span class="pc-meta">
          <time datetime="${escapeHtml(post.date)}">${formatDate(post.date)}</time>
          <span>${readingTime(post.content)}</span>
        </span>
        <span class="pc-title">${escapeHtml(post.title)}</span>
        <span class="pc-sum">${escapeHtml(post.summary)}</span>
        ${chipList(post)}
      </a>`;
    return li;
  };

  // Writing page: rows with a date column
  const postRow = (post) => {
    const li = document.createElement('li');
    li.innerHTML = `
      <a class="post-card" href="${postUrl(post)}">
        <time class="date-col" datetime="${escapeHtml(post.date)}">
          <b>${formatDate(post.date, { day: 'numeric' })}</b>
          <span>${formatDate(post.date, { month: 'short', year: 'numeric' })}</span>
        </time>
        <span class="post-body">
          <span class="pc-meta"><span>${readingTime(post.content)}</span></span>
          <span class="pc-title">${escapeHtml(post.title)}</span>
          <span class="pc-sum">${escapeHtml(post.summary)}</span>
          ${chipList(post)}
        </span>
      </a>`;
    return li;
  };

  const recentEl = document.getElementById('recentPosts');
  if (recentEl) posts.slice(0, 3).forEach((p) => recentEl.appendChild(postCard(p)));

  const listEl = document.getElementById('postList');
  const filtersEl = document.getElementById('tagFilters');
  const searchEl = document.getElementById('postSearch');
  if (listEl) {
    const counts = new Map();
    posts.forEach((p) => (p.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    const params = new URLSearchParams(location.search);
    let active = counts.has(params.get('tag')) ? params.get('tag') : 'All';

    // Show the most used topics only (plus the one picked from a post link)
    const topics = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
    if (active !== 'All' && !topics.includes(active)) topics.push(active);

    const render = () => {
      const term = (searchEl ? searchEl.value : '').trim().toLowerCase();
      const shown = posts.filter((p) =>
        (active === 'All' || (p.tags || []).includes(active)) &&
        (!term || `${p.title} ${p.summary} ${(p.tags || []).join(' ')}`.toLowerCase().includes(term)));
      listEl.innerHTML = '';
      if (!shown.length) {
        listEl.innerHTML = '<p class="empty">No posts match. Try another word or topic.</p>';
        return;
      }
      [...new Set(shown.map((p) => p.date.slice(0, 4)))].forEach((year) => {
        const h = document.createElement('h2');
        h.className = 'year';
        h.textContent = year;
        const ol = document.createElement('ol');
        ol.className = 'post-list';
        shown.filter((p) => p.date.startsWith(year)).forEach((p) => ol.appendChild(postRow(p)));
        listEl.append(h, ol);
      });
    };

    if (filtersEl) {
      [['All', posts.length], ...topics.map((t) => [t, counts.get(t)])].forEach(([tag, n]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'filter';
        b.innerHTML = `${escapeHtml(tag)} <small>${n}</small>`;
        b.setAttribute('aria-pressed', String(tag === active));
        b.addEventListener('click', () => {
          active = tag;
          filtersEl.querySelectorAll('.filter').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          const url = new URL(location.href);
          if (tag === 'All') url.searchParams.delete('tag');
          else url.searchParams.set('tag', tag);
          history.replaceState(null, '', url);
          render();
        });
        filtersEl.appendChild(b);
      });
    }
    if (searchEl) searchEl.addEventListener('input', render);
    render();
  }

  /* ------------------------------------------------------------------
     Single post
     ------------------------------------------------------------------ */
  const articleEl = document.getElementById('article');
  if (articleEl) {
    const slug = new URLSearchParams(location.search).get('slug');
    const idx = posts.findIndex((p) => p.slug === slug);
    const post = posts[idx];
    const $ = (id) => document.getElementById(id);

    if (!post) {
      document.title = 'Post not found | Mahmoud Hamed';
      $('articleTitle').textContent = 'This post does not exist';
      $('articleMeta').hidden = true;
      $('articleSummary').hidden = true;
      $('articleAside').hidden = true;
      articleEl.querySelector('.author').hidden = true;
      $('articleBody').innerHTML = '<p>The link may be old or mistyped. <a href="blog.html">Browse all writing</a> instead.</p>';
    } else {
      document.title = `${post.title} | Mahmoud Hamed`;
      const desc = document.querySelector('meta[name="description"]');
      if (desc) desc.setAttribute('content', post.summary);
      $('articleTitle').textContent = post.title;
      $('articleDate').textContent = formatDate(post.date, { year: 'numeric', month: 'long', day: 'numeric' });
      $('articleDate').setAttribute('datetime', post.date);
      $('articleReadTime').textContent = readingTime(post.content);
      $('articleTags').innerHTML = (post.tags || [])
        .map((t) => `<li><a class="chip" href="blog.html?tag=${encodeURIComponent(t)}">${escapeHtml(t)}</a></li>`)
        .join('');
      $('articleSummary').querySelector('p').textContent = post.summary;
      $('articleBody').innerHTML = renderMarkdown(post.content);

      // Table of contents from the h2s
      const heads = [...$('articleBody').querySelectorAll('h2')];
      heads.forEach((h, i) => { h.id = `section-${i + 1}`; });
      const toc = $('toc');
      if (heads.length > 1) {
        const label = (h) => {
          const num = h.querySelector('.num');
          const copy = h.cloneNode(true);
          copy.querySelectorAll('.num').forEach((x) => x.remove());
          return `${num ? `${num.textContent}. ` : ''}${copy.textContent.trim()}`;
        };
        toc.innerHTML = heads.map((h) => `<li><a href="#${h.id}">${escapeHtml(label(h))}</a></li>`).join('');
        if ('IntersectionObserver' in window) {
          const links = new Map([...toc.querySelectorAll('a')].map((a) => [a.getAttribute('href').slice(1), a]));
          const io = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
              if (!e.isIntersecting) return;
              links.forEach((a, id) => a.classList.toggle('is-active', id === e.target.id));
            });
          }, { rootMargin: '-20% 0px -70% 0px' });
          heads.forEach((h) => io.observe(h));
        }
      } else {
        $('tocBox').hidden = true;
      }

      // Share links
      const pageUrl = `${location.origin}${location.pathname}?slug=${encodeURIComponent(post.slug)}`;
      $('shareCopy').dataset.copy = pageUrl;
      $('shareLinkedIn').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl)}`;
      $('shareX').href = `https://x.com/intent/post?url=${encodeURIComponent(pageUrl)}&text=${encodeURIComponent(post.title)}`;

      const nav = $('postNav');
      const newer = posts[idx - 1];
      const older = posts[idx + 1];
      nav.innerHTML =
        (newer ? `<a class="newer" href="${postUrl(newer)}"><small>Newer</small><b>${escapeHtml(newer.title)}</b></a>` : '') +
        (older ? `<a class="older" href="${postUrl(older)}"><small>Older</small><b>${escapeHtml(older.title)}</b></a>` : '');
    }
  }

  /* ------------------------------------------------------------------
     The race: 25 min vs 20 s, replayed at 250x
     ------------------------------------------------------------------ */
  const race = document.getElementById('race');
  if (race) {
    const BEFORE = 25 * 60; // seconds
    const AFTER = 20;
    const SPEED = 250;
    const bars = { before: race.querySelector('.lane-before .bar'), after: race.querySelector('.lane-after .bar') };
    const clocks = { before: race.querySelector('.lane-before .clock'), after: race.querySelector('.lane-after .clock') };
    const btn = race.querySelector('.race-btn');
    const live = race.querySelector('[data-race-status]');
    let frame = 0;

    const fmt = (s) => {
      const m = Math.floor(s / 60);
      const r = Math.floor(s % 60);
      return `${m}:${String(r).padStart(2, '0')}`;
    };

    const draw = (simSeconds) => {
      const b = Math.min(simSeconds, BEFORE);
      const a = Math.min(simSeconds, AFTER);
      bars.before.style.transform = `scaleX(${b / BEFORE})`;
      bars.after.style.transform = `scaleX(${a / BEFORE})`;
      clocks.before.textContent = fmt(b);
      clocks.after.textContent = fmt(a);
      clocks.after.classList.toggle('clock-done', a >= AFTER);
      clocks.before.classList.toggle('clock-done', b >= BEFORE);
    };

    const run = () => {
      cancelAnimationFrame(frame);
      if (reduceMotion) {
        draw(BEFORE);
        return;
      }
      if (live) live.textContent = '';
      const start = performance.now();
      const tick = (now) => {
        const sim = ((now - start) / 1000) * SPEED;
        draw(sim);
        if (sim < BEFORE) frame = requestAnimationFrame(tick);
        else if (live) live.textContent = 'Replay finished: the old job took 25 minutes, the rewrite took 20 seconds.';
      };
      frame = requestAnimationFrame(tick);
    };

    draw(0);
    btn.addEventListener('click', run);

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          run();
        }
      }, { threshold: 0.5 });
      io.observe(race);
    } else {
      run();
    }
  }

  /* ------------------------------------------------------------------
     Scroll: header edge, reading progress
     ------------------------------------------------------------------ */
  const header = document.querySelector('.site-header');
  const progress = document.getElementById('progress');
  const articleBody = document.getElementById('articleBody');
  let ticking = false;

  const onScroll = () => {
    ticking = false;
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);
    if (progress && articleBody) {
      const rect = articleBody.getBoundingClientRect();
      const total = rect.height - window.innerHeight * 0.6;
      const done = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
      progress.style.transform = `scaleX(${done})`;
    }
  };

  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(onScroll);
    }
  }, { passive: true });
  onScroll();

  /* ------------------------------------------------------------------
     Highlight the nav link for the section in view (home page)
     ------------------------------------------------------------------ */
  const spyLinks = [...document.querySelectorAll('.nav-links a[href^="#"]')];
  if (spyLinks.length && 'IntersectionObserver' in window) {
    const byId = new Map(spyLinks.map((a) => [a.getAttribute('href').slice(1), a]));
    const sections = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const setActive = (id) => spyLinks.forEach((a) => {
      if (a === byId.get(id)) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) setActive(e.target.id);
        else if (e.target.id === [...byId.keys()].find((k) => byId.get(k).hasAttribute('aria-current'))) setActive(null);
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    sections.forEach((sec) => spy.observe(sec));
  }

  /* ------------------------------------------------------------------
     Footer year
     ------------------------------------------------------------------ */
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
})();
