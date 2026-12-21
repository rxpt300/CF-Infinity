(function () {
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Reviews wall: two lanes that slide in opposite directions ----
  var LOGOS = {
    'X': 'assets/brands/x.svg',
    'Chrome Web Store': 'assets/brands/googlechrome.svg',
    'Firefox Add-ons': 'assets/brands/firefoxbrowser.svg'
  };

  function avatar(r) {
    var initials = document.createElement('span');
    initials.className = 'av';
    initials.textContent = (r.name || '?').trim().charAt(0).toUpperCase();
    // Try the picture saved in reviews.js, then the person's current X picture, then initials.
    var tries = [];
    if (r.avatar) tries.push(r.avatar);
    if (r.source === 'X' && r.handle) tries.push('https://unavatar.io/x/' + encodeURIComponent(r.handle.replace(/^@/, '')) + '?fallback=false');
    if (!tries.length) return initials;
    var img = document.createElement('img');
    img.className = 'av';
    img.alt = '';
    img.width = 40; img.height = 40;
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    var i = 0;
    img.onerror = function () {
      i++;
      if (i < tries.length) img.src = tries[i];
      else img.replaceWith(initials);
    };
    img.src = tries[0];
    return img;
  }

  function card(r) {
    var c = document.createElement(r.url ? 'a' : 'div');
    c.className = 'review';
    if (r.url) { c.href = r.url; c.target = '_blank'; c.rel = 'noopener'; }

    if (r.stars) {
      var s = document.createElement('div');
      s.className = 'rstars';
      s.setAttribute('aria-label', r.stars + ' out of 5 stars');
      s.textContent = '★★★★★'.slice(0, r.stars) + '☆☆☆☆☆'.slice(0, 5 - r.stars);
      c.appendChild(s);
    }
    var q = document.createElement('p');
    q.className = r.text ? 'rtext' : 'rtext muted';
    q.textContent = r.text ? r.text : 'Rated ' + r.stars + ' out of 5, with no written review';
    c.appendChild(q);

    var head = document.createElement('div');
    head.className = 'rhead';
    head.appendChild(avatar(r));
    var who = document.createElement('div');
    who.className = 'rwho';
    var n = document.createElement('b'); n.textContent = r.name;
    if (r.verified) {
      var tick = document.createElement('span');
      tick.className = 'tick';
      tick.title = 'Verified on X';
      tick.setAttribute('aria-label', 'Verified on X');
      n.appendChild(tick);
    }
    var m = document.createElement('span');
    var line = r.handle || r.source;
    if (r.followers) line += ' · ' + r.followers + ' followers';
    m.textContent = line;
    who.appendChild(n); who.appendChild(m);
    head.appendChild(who);
    if (LOGOS[r.source]) {
      var logo = document.createElement('img');
      logo.className = 'src-logo';
      logo.src = LOGOS[r.source];
      logo.alt = 'On ' + r.source;
      logo.title = r.source + (r.date ? ' · ' + r.date : '');
      logo.width = 18; logo.height = 18;
      head.appendChild(logo);
    }
    c.appendChild(head);
    return c;
  }

  var reviews = window.CFI_REVIEWS || [];
  var wall = document.getElementById('review-marquee');
  if (wall) {
    if (!reviews.length) {
      wall.hidden = true;
    } else {
      var lanes = wall.querySelectorAll('.lane');
      var groups = [[], []];
      reviews.forEach(function (r, i) { groups[i % 2].push(r); });
      if (!groups[1].length) groups[1] = groups[0];
      lanes.forEach(function (lane, li) {
        var track = document.createElement('div');
        track.className = 'track';
        // Two copies so the loop has no seam; the copy is hidden from screen readers.
        for (var k = 0; k < 2; k++) {
          var set = document.createElement('div');
          set.className = 'set';
          if (k) set.setAttribute('aria-hidden', 'true');
          groups[li].forEach(function (r) {
            var el = card(r);
            if (k && el.tagName === 'A') el.tabIndex = -1;
            set.appendChild(el);
          });
          track.appendChild(set);
        }
        // Speed follows length so short and long lanes move at the same pace.
        track.style.setProperty('--dur', Math.max(28, groups[li].length * 9) + 's');
        lane.appendChild(track);
      });
      if (reduce) wall.classList.add('still');
    }
  }

  // ---- Live install counts (from /api/stats, with direct fallbacks) ----
  function showStat(k, n, plus) {
    var box = document.getElementById('live-stats');
    if (!box || typeof n !== 'number') return;
    var el = box.querySelector('[data-k="' + k + '"]');
    if (!el) return;
    el.querySelector('.n').textContent = n.toLocaleString('en-US') + (plus ? '+' : '');
    el.hidden = false;
    box.hidden = false;
  }
  if (window.fetch) {
    fetch('/api/stats')
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function (d) {
        if (d.chrome) showStat('chrome', d.chrome.users, d.chrome.plus);
        if (d.firefox) showStat('firefox', d.firefox.users);
        if (d.github && typeof d.github.downloads === 'number') showStat('zip', d.github.downloads);
        if (typeof d.total === 'number') showStat('total', d.total);
      })
      .catch(function () {
        // No server function (for example a static preview): ask Firefox Add-ons directly.
        fetch('https://addons.mozilla.org/api/v5/addons/addon/cf-infinity/')
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) { if (d) showStat('firefox', d.average_daily_users); })
          .catch(function () {});
      });
  }

  // ---- Live GitHub numbers ----
  function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n); }
  if (window.fetch) {
    fetch('https://api.github.com/repos/Sukumarsawant/CF-Infinity')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || typeof d.stargazers_count !== 'number') return;
        var set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
        set('repo-stars', fmt(d.stargazers_count));
        set('repo-forks', fmt(d.forks_count));
        set('repo-issues', fmt(d.open_issues_count));
        if (d.description) set('repo-desc', d.description);
        var star = document.getElementById('gh-stars');
        if (star) { star.textContent = '★ ' + fmt(d.stargazers_count); star.hidden = false; }
        set('repo-live', 'Live from GitHub · updated just now');
      })
      .catch(function () {});
  }

  // ---- Fade sections in as they scroll into view ----
  if ('IntersectionObserver' in window && !reduce) {
    var els = document.querySelectorAll('.mini, .shot, .mock, .gh-card');
    els.forEach(function (e) { e.classList.add('reveal'); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    els.forEach(function (e) { io.observe(e); });
  }
})();
