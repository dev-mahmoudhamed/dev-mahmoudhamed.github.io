(() => {
  const root = document.documentElement;

  // 1. Theme Management
  const savedTheme = localStorage.getItem('mh-theme') || 'dark';
  root.setAttribute('data-theme', savedTheme);

  const updateThemeIcons = (theme) => {
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      const sun = btn.querySelector('.icon-sun');
      const moon = btn.querySelector('.icon-moon');
      if (sun && moon) {
        sun.style.display = theme === 'dark' ? 'block' : 'none';
        moon.style.display = theme === 'light' ? 'block' : 'none';
      }
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    });
  };

  const toggleTheme = () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    localStorage.setItem('mh-theme', next);
    updateThemeIcons(next);
  };

  updateThemeIcons(savedTheme);
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', toggleTheme);
  });

  // 2. Mobile Menu
  const menuBtn = document.getElementById('mobileMenuBtn');
  const mobileNav = document.getElementById('mobileNav');
  if (menuBtn && mobileNav) {
    menuBtn.addEventListener('click', () => {
      const isOpen = mobileNav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(isOpen));
    });
    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileNav.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 3. Hero Console Tabs
  const consoleTabs = document.querySelectorAll('.console-tab');
  const consolePanels = document.querySelectorAll('.console-panel');
  consoleTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      consoleTabs.forEach((t) => t.classList.toggle('active', t === tab));
      consolePanels.forEach((p) => p.classList.toggle('active', p.dataset.panel === target));
    });
  });

  // 4. Live Cairo vs London Time Overlap
  const updateClocks = () => {
    const cairoEl = document.getElementById('cairoTime');
    const londonEl = document.getElementById('londonTime');
    const pillTimeEl = document.getElementById('pillCairoTime');
    const overlapEl = document.getElementById('overlapStatus');
    if (!cairoEl && !pillTimeEl) return;

    const now = new Date();
    const fmt = (tz) =>
      new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now);

    const cairoStr = fmt('Africa/Cairo');
    const londonStr = fmt('Europe/London');

    if (cairoEl) cairoEl.textContent = cairoStr;
    if (londonEl) londonEl.textContent = londonStr;
    if (pillTimeEl) pillTimeEl.textContent = `Cairo ${cairoStr}`;

    if (overlapEl) {
      const londonHour = Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Europe/London',
          hour: 'numeric',
          hour12: false,
        }).format(now)
      );
      const isBusinessHours = londonHour >= 9 && londonHour < 18;
      overlapEl.textContent = isBusinessHours
        ? 'Active UK / EU working hours right now'
        : 'Full UK & EU business-hour overlap (Mon–Fri)';
    }
  };
  updateClocks();
  setInterval(updateClocks, 30000);

  // 5. Skills Filter
  const filterBtns = document.querySelectorAll('.filter-btn');
  const skillGroups = document.querySelectorAll('.skill-group');
  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.filter;
      filterBtns.forEach((b) => b.classList.toggle('active', b === btn));
      skillGroups.forEach((group) => {
        const match = cat === 'all' || group.dataset.category === cat;
        group.classList.toggle('dimmed', !match);
      });
    });
  });

  // 6. Toast + Copy to Clipboard
  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  const showToast = (message) => {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
  };

  document.querySelectorAll('[data-copy]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const val = el.dataset.copy;
      try {
        await navigator.clipboard.writeText(val);
        showToast(`Copied: ${val}`);
      } catch {
        showToast(val);
      }
    });
  });

  // 7. Command Palette (Ctrl+K / Cmd+K)
  const cmdBackdrop = document.getElementById('cmdBackdrop');
  const cmdInput = document.getElementById('cmdInput');
  const cmdList = document.getElementById('cmdList');
  const cmdTriggers = document.querySelectorAll('[data-cmd-open]');

  const commands = [
    { label: 'Home / Overview', meta: 'Section', action: () => (location.href = 'index.html#top') },
    { label: 'What I Do', meta: 'Section', action: () => (location.href = 'index.html#what-i-do') },
    { label: 'Work Experience (Baton, LIG, Ma3n)', meta: 'Section', action: () => (location.href = 'index.html#experience') },
    { label: 'Featured Projects (UniBase, keepMeUpdated)', meta: 'Section', action: () => (location.href = 'index.html#projects') },
    { label: 'Technical Stack & Skills', meta: 'Section', action: () => (location.href = 'index.html#skills') },
    { label: 'Contact Mahmoud', meta: 'Section', action: () => (location.href = 'index.html#contact') },
    { label: 'View / Print Full CV', meta: 'cv.html', action: () => (location.href = 'cv.html') },
    { label: 'CS Reading Shelf (Books)', meta: 'books.html', action: () => (location.href = 'books.html') },
    { label: 'Recommended CS Courses', meta: 'courses.html', action: () => (location.href = 'courses.html') },
    { label: 'Open UniBase Live App', meta: 'unibase-web.pages.dev', action: () => window.open('https://unibase-web.pages.dev', '_blank', 'noopener') },
    { label: 'Open keepMeUpdated Live App', meta: 'keepmeupdated.pages.dev', action: () => window.open('https://keepmeupdated.pages.dev', '_blank', 'noopener') },
    { label: 'Open GitHub Profile', meta: 'github.com/dev-mahmoudhamed', action: () => window.open('https://github.com/dev-mahmoudhamed', '_blank', 'noopener') },
    { label: 'Copy Email (dev.mahmoudhamed@gmail.com)', meta: 'Clipboard', action: async () => {
      try { await navigator.clipboard.writeText('dev.mahmoudhamed@gmail.com'); } catch {}
      showToast('Copied: dev.mahmoudhamed@gmail.com');
    }},
    { label: 'Toggle Dark / Light Theme', meta: 'Theme', action: toggleTheme },
  ];

  let filteredCmds = commands;
  let selectedIndex = 0;

  const renderCmds = () => {
    if (!cmdList) return;
    cmdList.innerHTML = '';
    if (filteredCmds.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cmd-item';
      empty.textContent = 'No matching commands';
      cmdList.appendChild(empty);
      return;
    }
    filteredCmds.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-item${idx === selectedIndex ? ' selected' : ''}`;
      btn.innerHTML = `<span>${cmd.label}</span><small>${cmd.meta}</small>`;
      btn.addEventListener('click', () => {
        closeCmd();
        cmd.action();
      });
      cmdList.appendChild(btn);
    });
  };

  const openCmd = () => {
    if (!cmdBackdrop || !cmdInput) return;
    cmdBackdrop.classList.add('open');
    cmdInput.value = '';
    filteredCmds = commands;
    selectedIndex = 0;
    renderCmds();
    setTimeout(() => cmdInput.focus(), 20);
  };

  const closeCmd = () => {
    if (!cmdBackdrop) return;
    cmdBackdrop.classList.remove('open');
  };

  cmdTriggers.forEach((btn) => btn.addEventListener('click', openCmd));

  if (cmdBackdrop) {
    cmdBackdrop.addEventListener('click', (e) => {
      if (e.target === cmdBackdrop) closeCmd();
    });
  }

  if (cmdInput) {
    cmdInput.addEventListener('input', () => {
      const q = cmdInput.value.trim().toLowerCase();
      filteredCmds = commands.filter(
        (c) => c.label.toLowerCase().includes(q) || c.meta.toLowerCase().includes(q)
      );
      selectedIndex = 0;
      renderCmds();
    });

    cmdInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % Math.max(filteredCmds.length, 1);
        renderCmds();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIndex = (selectedIndex - 1 + Math.max(filteredCmds.length, 1)) % Math.max(filteredCmds.length, 1);
        renderCmds();
      } else if (e.key === 'Enter' && filteredCmds[selectedIndex]) {
        e.preventDefault();
        const target = filteredCmds[selectedIndex];
        closeCmd();
        target.action();
      } else if (e.key === 'Escape') {
        closeCmd();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (cmdBackdrop?.classList.contains('open')) closeCmd();
      else openCmd();
    } else if (e.key === 'Escape' && cmdBackdrop?.classList.contains('open')) {
      closeCmd();
    }
  });

  // 8. Scroll Reveal
  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    reveals.forEach((el) => obs.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('visible'));
  }
})();
