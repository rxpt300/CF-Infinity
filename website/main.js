(function () {
  // Reviews: built from reviews.js with textContent only, so nothing in a review can run.
  var list = document.getElementById('review-list');
  var reviews = window.CFI_REVIEWS || [];
  if (list) {
    reviews.forEach(function (r) {
      var card = document.createElement(r.url ? 'a' : 'div');
      card.className = 'review';
      if (r.url) { card.href = r.url; card.target = '_blank'; card.rel = 'noopener'; }

      var head = document.createElement('div');
      head.className = 'rhead';
      var initials = document.createElement('span');
      initials.className = 'av';
      initials.textContent = (r.name || '?').trim().charAt(0).toUpperCase();
      if (r.avatar) {
        var img = document.createElement('img');
        img.className = 'av';
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.src = r.avatar;
        img.onerror = function () { img.replaceWith(initials); };
        head.appendChild(img);
      } else {
        head.appendChild(initials);
      }
      var who = document.createElement('div');
      who.className = 'rwho';
      var n = document.createElement('b'); n.textContent = r.name;
      var m = document.createElement('span'); m.textContent = (r.handle ? r.handle + ' · ' : '') + (r.date || '');
      who.appendChild(n); who.appendChild(m);
      head.appendChild(who);
      var src = document.createElement('span');
      src.className = 'src';
      src.textContent = r.source;
      head.appendChild(src);
      card.appendChild(head);

      if (r.stars) {
        var s = document.createElement('div');
        s.className = 'rstars';
        s.setAttribute('aria-label', r.stars + ' out of 5 stars');
        s.textContent = '★★★★★'.slice(0, r.stars) + '☆☆☆☆☆'.slice(0, 5 - r.stars);
        card.appendChild(s);
      }
      var q = document.createElement('p');
      q.className = r.text ? 'rtext' : 'rtext muted';
      q.textContent = r.text ? r.text : 'Rated ' + r.stars + ' out of 5, with no written review';
      card.appendChild(q);
      list.appendChild(card);
    });
    if (!reviews.length) list.hidden = true;
  }

  // GitHub star count, if the public API answers.
  var star = document.getElementById('gh-stars');
  if (star && window.fetch) {
    fetch('https://api.github.com/repos/Sukumarsawant/CF-Infinity')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && typeof d.stargazers_count === 'number') {
          star.textContent = '★ ' + d.stargazers_count;
          star.hidden = false;
        }
      })
      .catch(function () {});
  }

  // Fade sections in as they scroll into view.
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var els = document.querySelectorAll('.mini, .shot, .mock, .review');
    els.forEach(function (e) { e.classList.add('reveal'); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    els.forEach(function (e) { io.observe(e); });
  }
})();
