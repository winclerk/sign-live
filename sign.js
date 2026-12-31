/* Town of Winchester window sign - display logic.
   Reads playlist.json (written by sign_update.py) and rotates through every
   page of every posted document. No internet needed here: everything is local. */
(function () {
  "use strict";
  window.SIGN_VERSION = "1.25 notices leave after 30 days, after 1.24 meetings coming up page, after 1.23 week's hours on the Clerk Hub, after 1.22 software version on the Clerk Hub, after 1.21 hours page 20 seconds, after 1.20 zoomed documents centered, after 1.19 hours page redrawn, documents zoomed to the printed part, after 1.18 phone under the hours, note last, after 1.17 notices take turns, after 1.16 holiday icons and line limits, after 1.15 week's hours from the Clerk Hub, after 1.14 closure banner lines and a QR code for each document (after 1.13 shared clock with the web view)";

  var PLAYLIST_URL = "playlist.json";
  var CHECK_MS = 60 * 1000;            // look for new content every minute
  var FULL_RELOAD_MS = 6 * 3600 * 1000; // refresh the whole page every 6 hours
  var CURSOR_IDLE_MS = 5 * 1000;        // mouse pointer disappears after this long without moving
  var TAKE_DOWN_DELAY_MS = 60 * 1000;   // postings come down at 12:01 AM the day after their date

  var layers = Array.prototype.slice.call(document.querySelectorAll(".slide"));
  var front = 0;
  var slides = [];
  var idx = -1;
  var signature = "";
  var settings = { secondsPerPage: 25, portalUrl: "https://records.winchesterwi.com", portalLabel: "records.winchesterwi.com", showsNotices: false };
  var status = null;
  var timer = null;
  var startedAt = Date.now();
  var needsRefetch = false;
  var loading = false;

  // ---------- shared clock (1.13, signtime.js) ----------
  // On the sign this is the Pi's own clock, as before. The records portal's live view runs
  // this same file with the same clock and Town Hall's time zone, so both show the same page.
  var ST = window.SignTime || null;
  var TZ = ST ? ST.tz : undefined;
  var WEB = !!(ST && ST.web);
  function now() { return ST ? ST.now() : Date.now(); }

  var $ = function (id) { return document.getElementById(id); };

  // ---------- dates ----------
  function localDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    // a calendar date (no time of day): noon UTC, always shown as that same date
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : null;
  }
  function fmtLong(d) {
    return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  function fmtShort(d) {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
  }
  function fmtTime(d) {
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  }
  function isToday(d) {
    var n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }
  function todayIso() {   // the posting day: stays on a posting's date until 12:01 AM the next day
    if (ST) return ST.ymd(now() - TAKE_DOWN_DELAY_MS);
    var n = new Date(Date.now() - TAKE_DOWN_DELAY_MS);
    return n.getFullYear() + "-" + ("0" + (n.getMonth() + 1)).slice(-2) + "-" + ("0" + n.getDate()).slice(-2);
  }

  function tickClock() {
    var n = new Date(now());
    $("clockTime").textContent = fmtTime(n);
    $("clockDay").textContent = n.toLocaleDateString("en-US", { weekday: "long", timeZone: TZ });
    $("clockDate").textContent = n.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: TZ });
    var it = $("idleTime");
    if (it) {
      var ib = $("idleBlock");
      if (ib && !ib.dataset.placed) placeIdle(ib);   // first spot, once the screen is laid out
      it.textContent = fmtTime(n).replace(/\s?[AP]M$/i, "");
      $("idleDate").textContent = n.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: TZ });
      var hm = ST ? ST.parts(n.getTime()) : null;
      var m = hm ? hm.H * 60 + hm.M : n.getHours() * 60 + n.getMinutes();
      if (idleMinute !== -1 && m !== idleMinute) moveIdle();
      idleMinute = m;
    }
  }

  // ---------- headings ----------
  // Agenda heading, top to bottom:  MEETING AGENDA / Town Board / Town Board Meeting /
  // December 2, 2026 / Winchester Town Hall. The big line is the meeting type, never the
  // document's file name: sign_update.py sends it as "meeting" (short names such as
  // "WTLC Meeting" and "NEMSD Meeting" are set in its "organizations" list). If it is missing,
  // it is built here from the board's name, using a short name in brackets when there is one.
  function meetingName(it) {
    if (it.meeting) return String(it.meeting);
    var g = String(it.group || "").replace(/\s+/g, " ").trim();
    var m = /\(([^)]{1,15})\)\s*$/.exec(g);
    var short = m ? m[1].trim() : g;
    if (!short) return "Public Meeting";
    return /\bmeeting$/i.test(short) ? short : short + " Meeting";
  }
  function fmtDate(d) { // "Wednesday, December 2, 2026" (a calendar date, see localDate)
    return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }

  // ---------- building slides ----------
  function buildSlides(items) {
    var out = [];
    var today = todayIso();
    items.forEach(function (it, i) {
      if (!it || String(it.date || "") < today) return; // past date: never show
      var pages = Array.isArray(it.pages) ? it.pages : [];
      if (pages.length === 0) {
        out.push({ item: it, itemNo: i, page: null, pageNo: 0, pageCount: 0 });
      } else {
        pages.forEach(function (p, n) {
          out.push({ item: it, itemNo: i, page: p, pageNo: n + 1, pageCount: pages.length });
        });
      }
    });
    // renumber items after any were dropped
    var seen = {}, count = 0;
    out.forEach(function (s) { if (!(s.itemNo in seen)) seen[s.itemNo] = ++count; s.itemPos = seen[s.itemNo]; });
    out.forEach(function (s) { s.itemCount = count; });
    // severe weather pages (status.js) go at the end of each round; with nothing posted,
    // the clock screen and the weather page take turns
    var wx = statusSlides();
    if (wx.length) {
      if (!out.length) out.push({ kind: "idle" });
      out = out.concat(wx);
    }
    return out;
  }

  // ---------- office status / severe weather (status.js) ----------
  // Every call is guarded: if status.js is missing or has a problem, the sign carries on as before.
  function statusSlides() {
    try {
      var list = window.SignStatus ? window.SignStatus.slides() : [];
      return Array.isArray(list) ? list.filter(function (s) { return s && s.kind === "wx" && s.id; }) : [];
    } catch (e) { return []; }
  }
  function isIdle(s) { return !s || s.kind === "idle"; }
  function slideKey(list) {
    return list.map(function (s) {
      return s.kind === "wx" ? s.id : s.kind === "idle" ? "idle" : s.item.id + "|" + s.page;
    }).join("\n");
  }
  function slideSeconds(s) {
    return s && s.kind === "wx" && +s.seconds > 0 ? +s.seconds : settings.secondsPerPage;
  }
  function weatherPage(s) {
    var page = null;
    try { page = window.SignStatus.render(s, currentItems.length > 0 && slides.some(function (x) { return x.item; })); } catch (e) { page = null; }
    if (!page) {   // fallback: the alert's name on the red page
      page = el("div", "wx-page");
      page.appendChild(el("h1", "wx-head", (s.alert && s.alert.event) || "Weather alert"));
    }
    return page;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function slideTitle(it) {
    if (it.kind === "agenda") return meetingName(it);
    return it.title || "";
  }

  function infoBlock(s) {
    var frag = $("tplInfo").content.cloneNode(true);
    var info = frag.querySelector(".info");
    var it = s.item;
    var eb = info.querySelector(".eyebrow");
    if (it.kind === "notice") { eb.textContent = "Public Notice"; eb.classList.add("notice"); }
    else { eb.textContent = "Meeting Agenda"; }
    if (it.kind === "notice" && it.group === "Election Notice") eb.textContent = "Election Notice";
    info.querySelector(".group").textContent = it.kind === "notice" ? "" : (it.group || "");
    var tEl = info.querySelector(".title");
    tEl.textContent = slideTitle(it);
    var d = localDate(it.date);
    var when = "";
    if (it.kind === "agenda") {
      when = d ? fmtDate(d) : "";
    } else if (it.kind === "notice") {
      var p = localDate(it.posted);
      when = p ? "Posted " + fmtDate(p) : "";
    }
    info.querySelector(".when").textContent = when;
    info.querySelector(".where").textContent = it.kind === "agenda" ? (it.location || "") : "";
    return info;
  }

  // shrink a title's text until it fits its two-line row (never grows the row)
  function fitTitles(root) {
    Array.prototype.forEach.call(root.querySelectorAll(".title"), function (t) {
      t.style.fontSize = "";
      var size = parseFloat(getComputedStyle(t).fontSize), min = size * 0.55;
      var tries = 0;
      // allow a few pixels for letter shapes that poke past the line box
      while (t.scrollHeight > t.clientHeight * 1.04 + 2 && size > min && tries++ < 40) {
        size -= size * 0.05;
        t.style.fontSize = size + "px";
      }
    });
  }

  function render(layer, s) {
    layer.getAnimations && layer.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); });
    layer.innerHTML = "";
    layer.classList.remove("idle", "wx");
    if (isIdle(s)) { // nothing posted: dark clock screen (doubles as a screensaver)
      layer.classList.add("idle");
      // the other layer may still hold an old idle screen: only the new one keeps the ids
      Array.prototype.forEach.call(document.querySelectorAll("#idleBlock, #idleTime, #idleDate, #idleStatus"), function (e) { e.removeAttribute("id"); });
      layer.appendChild(idleScreen());
      tickClock();
      return Promise.resolve();
    }
    if (s.kind === "wx") { // severe weather page, full screen between the header and footer
      layer.classList.add("wx");
      layer.appendChild(weatherPage(s));
      return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
    }
    layer.appendChild(infoBlock(s));
    fitTitles(layer);
    if (!s.page) {
      layer.appendChild(cardFor("This document is posted online.", "Scan the code or visit the address below to read it."));
      return Promise.resolve();
    }
    var wrap = el("div", "page-wrap");
    var img = new Image();
    img.className = "page";
    img.alt = (slideTitle(s.item) || "Document") + ", page " + s.pageNo + " of " + s.pageCount;
    wrap.appendChild(img);
    layer.appendChild(wrap);
    img.decoding = "sync";
    img.src = s.page;
    // fully decode the page before the fade starts, so the fade never stutters
    var ready = (img.decode ? img.decode() : new Promise(function (res, rej) { img.onload = res; img.onerror = rej; }))
      .then(function () { if (img.naturalWidth) { img.style.setProperty("--r", img.naturalHeight / img.naturalWidth); zoomToPrint(wrap, img); } });
    return ready.catch(function () {
      needsRefetch = true;
      wrap.replaceWith(cardFor("This document is posted online.", "Scan the code or visit the address below to read it."));
    }).then(function () {
      // wait two frames so the new layer is painted before it starts fading in
      return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
    });
  }

  // 1.19: zoom a page to its printed part (Luke, Dec 25-26 2026). The blank paper above and below
  // the writing is trimmed to a 1/4-inch edge; the side borders stay. If the page then reaches the
  // full width with room to spare, that room goes back as paper, split evenly top and bottom, so
  // the white page fills its space and the writing sits in the middle. Tiny specks from a scanner
  // (under 12 dark pixels, more than 1/2 inch from any writing) don't count as writing.
  // Without a banner a letter page already fills the width, so it looks just as before.
  // Anything that goes wrong leaves the page as it was (the whole page, as in 1.18).
  var printCache = {};
  function printedPart(img) {   // {top, bottom} blank pixels to trim, or null
    var key = img.currentSrc || img.src;
    if (key in printCache) return printCache[key];
    var res = null;
    try {
      var w = img.naturalWidth, h = img.naturalHeight, sc = Math.min(1, 1600 / w);
      var cw = Math.round(w * sc), ch = Math.round(h * sc);
      var c = document.createElement("canvas"); c.width = cw; c.height = ch;
      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch); g.drawImage(img, 0, 0, cw, ch);
      var d = g.getImageData(0, 0, cw, ch).data, rows = new Array(ch);
      for (var y = 0; y < ch; y++) {
        var n = 0;
        for (var x = 0, o = y * cw * 4; x < cw; x++, o += 4) if (d[o] * 0.299 + d[o + 1] * 0.587 + d[o + 2] * 0.114 < 200) n++;
        rows[y] = n;
      }
      var runs = [], st = -1, sum = 0;
      for (y = 0; y <= ch; y++) {
        var v = y < ch ? rows[y] : 0;
        if (v && st < 0) { st = y; sum = 0; }
        if (v) sum += v;
        if (!v && st >= 0) { runs.push([st, y - 1, sum]); st = -1; }
      }
      var ppi = cw / 8.5, speck = 12 * (cw / 1200) * (cw / 1200);
      var keep = runs.filter(function (r, i) {
        if (r[2] >= speck) return true;
        for (var j = 0; j < runs.length; j++) if (j !== i && Math.min(Math.abs(r[0] - runs[j][1]), Math.abs(runs[j][0] - r[1])) <= ppi / 2) return true;
        return false;
      });
      if (keep.length) {
        var edge = ppi / 4;
        res = { top: Math.max(0, keep[0][0] - edge) / sc, bottom: Math.max(0, ch - 1 - keep[keep.length - 1][1] - edge) / sc };
        if (res.top + res.bottom < 1) res = null;
      }
    } catch (e) { res = null; }
    printCache[key] = res;
    return res;
  }
  function zoomToPrint(wrap, img) {
    var cut = printedPart(img);
    if (!cut) return;
    var crop = el("div", "page-crop");
    img.className = "";
    img.replaceWith(crop); crop.appendChild(img);
    var last = "";
    function size() {
      var cs = getComputedStyle(wrap);
      // 1.20: the width comes from the slide, never from the page area itself: the page area
      // widens to fit what is in it, so measuring it made the zoomed page grow past the right edge
      var W = Math.min(wrap.clientWidth, wrap.parentNode ? wrap.parentNode.clientWidth : wrap.clientWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var H = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      if (!(W > 0 && H > 0) || W + "x" + H === last) return;
      last = W + "x" + H;
      var nw = img.naturalWidth, nh = img.naturalHeight, inner = nh - cut.top - cut.bottom;
      var k = Math.min(W / nw, H / inner);
      var showH = Math.min(nh, H / k), spare = showH - inner;
      var top = Math.max(0, cut.top - spare / 2);
      if (top + showH > nh) top = nh - showH;
      crop.style.width = nw * k + "px"; crop.style.height = showH * k + "px";
      img.style.width = nw * k + "px"; img.style.marginTop = (-top * k) + "px";
    }
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(wrap);   // a banner comes or goes
  }

  // Nothing posted: no header or footer, just the logo, a big clock and how to find postings.
  // The whole block moves to a new spot every minute so no part of the screen shows the same
  // thing for long (helps prevent burn-in).
  function idleScreen() {
    var wrap = el("div", "idle-screen");
    var b = el("div", "idle-block"); b.id = "idleBlock";
    // white copy of the logo's shape sits just behind it, so the logo's see-through
    // lettering reads white on the dark screen (img/seal-backing.png, made at install)
    var badge = el("div", "idle-badge");
    var back = new Image(); back.className = "idle-backing"; back.src = "img/seal-backing.png"; back.alt = "";
    back.onerror = function () { back.remove(); };
    var logo = new Image(); logo.className = "idle-logo"; logo.src = "img/seal-idle.png"; logo.alt = "Town of Winchester, Wisconsin";
    logo.onerror = function () { logo.onerror = null; back.remove(); logo.src = "img/seal.png"; };
    badge.appendChild(back); badge.appendChild(logo); b.appendChild(badge);
    b.appendChild(el("div", "idle-time")).id = "idleTime";
    b.appendChild(el("div", "idle-date")).id = "idleDate";
    // office status line (holiday, closure, severe weather); hidden on a normal day
    var stl = el("div", "idle-status"); stl.id = "idleStatus"; stl.hidden = true;
    try { if (window.SignStatus) window.SignStatus.fillIdle(stl); } catch (e) { stl.hidden = true; }
    b.appendChild(stl);
    b.appendChild(el("div", "idle-rule"));
    // wording follows what this sign shows: agendas only, or agendas and notices
    var what = settings.showsNotices ? "agendas or notices" : "agendas";
    b.appendChild(el("div", "idle-msg", loading ? "Loading postings…" : "No upcoming meeting " + what + " right now"));
    b.appendChild(el("div", "idle-sub", (settings.showsNotices ? "New agendas and notices appear" : "New agendas appear") +
      " on this screen as soon as they are posted."));
    var row = el("div", "idle-row");   // lead line, website, then the QR code under them
    row.appendChild(el("div", "idle-lead", "Agendas, minutes & notices"));
    row.appendChild(el("div", "idle-url", settings.portalLabel));
    var qb = el("div", "idle-qr"); var q = new Image(); q.src = "img/qr.svg"; q.alt = ""; qb.appendChild(q);
    row.appendChild(qb); b.appendChild(row);
    wrap.appendChild(b);
    return wrap;
  }

  // The idle block jumps to a random spot on the screen every minute (close to the edges is
  // fine), so no part of the screen shows the same thing for long. Each new spot is chosen
  // well away from the last one.
  // 1.13: the spot comes from the minute itself (not chance), so the web view puts the block
  // in the same place as the sign at the same minute.
  var idleMinute = -1, idleLast = null;
  function minuteRandom(minute) {   // repeatable "random" numbers for one minute
    var a = (minute * 2654435761) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function placeIdle(b) {
    var box = b.parentNode;
    if (!box || !box.clientHeight || !b.offsetWidth) return false;
    var edge = Math.min(window.innerWidth, window.innerHeight) * 0.015;   // small margin
    var freeX = Math.max(0, box.clientWidth - b.offsetWidth - edge * 2);
    var freeY = Math.max(0, box.clientHeight - b.offsetHeight - edge * 2);
    var minute = Math.floor(now() / 60000);
    var before = minuteRandom(minute - 1);
    idleLast = [before(), before()];            // where the block was the minute before
    var rnd = minuteRandom(minute);
    var x, y, tries = 0;
    do {
      x = rnd(); y = rnd();
    } while (idleLast && tries++ < 20 &&
             Math.hypot((x - idleLast[0]) * freeX, (y - idleLast[1]) * freeY) < Math.hypot(freeX, freeY) * 0.3);
    b.style.left = Math.round(edge + x * freeX) + "px";
    b.style.top = Math.round(edge + y * freeY) + "px";
    b.dataset.placed = "1";
    return true;
  }
  function moveIdle() {
    var b = $("idleBlock");
    if (!b) return;
    b.classList.add("fading");
    setTimeout(function () { placeIdle(b); b.classList.remove("fading"); }, 700);
  }
  window.__placeIdle = function () { var b = $("idleBlock"); return b && placeIdle(b); }; // for testing

  function cardFor(msg, sub) {
    var c = el("div", "card");
    c.appendChild(el("div", "card-msg", msg));
    if (sub) c.appendChild(el("div", "card-sub", sub));
    var q = new Image(); q.className = "card-qr"; q.src = "img/qr.svg"; q.alt = "";
    c.appendChild(q);
    c.appendChild(el("div", "card-url", settings.portalLabel));
    return c;
  }

  // ---------- rotation ----------
  // Transition: zoom out a little, slide left while the next slide comes in from
  // the right, then zoom back in. The page follows the heading by 100 ms.
  var ZOOM = 0.88;
  var T_ZOOM = 380, T_SLIDE = 720;           // ms
  var TOTAL = T_ZOOM * 2 + T_SLIDE;
  var STAGGER = 100;
  var EASE_ZOOM = "cubic-bezier(0.23, 1, 0.32, 1)";     // ease-out
  var EASE_SLIDE = "cubic-bezier(0.77, 0, 0.175, 1)";   // ease-in-out for on-screen movement
  // (no "reduce motion" check: this is a wall sign with no viewer preference, and some
  //  Raspberry Pi desktops report reduced motion by default, which would turn the slide off)

  function frames(dir) { // dir: "out" (leaving to the left) or "in" (arriving from the right)
    var a = T_ZOOM / TOTAL, b = (T_ZOOM + T_SLIDE) / TOTAL;
    function t(x, sc) { return "translate3d(" + x + "%,0,0) scale(" + sc + ")"; }
    if (dir === "out") return [
      { transform: t(0, 1), offset: 0, easing: EASE_ZOOM },
      { transform: t(0, ZOOM), offset: a, easing: EASE_SLIDE },
      { transform: t(-112, ZOOM), offset: b },
      { transform: t(-112, ZOOM), offset: 1 }
    ];
    return [
      { transform: t(112, ZOOM), offset: 0 },
      { transform: t(112, ZOOM), offset: a, easing: EASE_SLIDE },
      { transform: t(0, ZOOM), offset: b, easing: EASE_ZOOM },
      { transform: t(0, 1), offset: 1 }
    ];
  }

  function parts(layer) {
    return {
      head: layer.querySelector(".info"),
      body: layer.querySelector(".page-wrap, .card, .wx-page")
    };
  }

  function animate(el, dir, delay) {
    if (!el || !el.animate) return Promise.resolve();
    var anim = el.animate(frames(dir), { duration: TOTAL, delay: delay, fill: "both" });
    return anim.finished.catch(function () {}).then(function () { return anim; });
  }

  var animating = false;
  function show(i) {
    var s = slides.length ? slides[i] : null;
    var back = layers[1 - front];
    var old = layers[front];
    var prev = idx >= 0 ? slides[idx] : null;
    return render(back, s).then(function () {
      var first = !old.classList.contains("on") || animating;
      var sameItem = prev && s && prev.item && s.item && prev.item.id === s.item.id;
      back.setAttribute("aria-hidden", "false");
      old.setAttribute("aria-hidden", "true");
      idx = i;
      // the weather banner steps aside while its own full-screen weather page is showing
      document.body.classList.remove("wx-on");
      document.body.classList.toggle("idle-mode", isIdle(s));
      if (isIdle(s)) tickClock(); // measure the idle block now that the header and footer are gone
      if (first) { // no motion: just swap
        updateFooter(s);
        old.classList.remove("on", "leaving");
        back.classList.add("on");
        front = 1 - front;
        if (s && s.kind === "wx") document.body.classList.add("wx-on");
        startProgress();
        return;
      }
      animating = true;
      var o = parts(old), n = parts(back);
      // same posting, next page: the heading stays still, only the page moves
      if (sameItem && n.head && o.head) n.head.style.visibility = "hidden";
      old.classList.remove("on"); old.classList.add("leaving");
      back.classList.add("on");
      front = 1 - front;
      var runs = [];
      if (!sameItem) {
        runs.push(animate(o.head, "out", 0));
        runs.push(animate(n.head, "in", 0));
      }
      // switch the Page / Posting counter as the new slide arrives (middle of the slide)
      setTimeout(function () { updateFooter(s); }, T_ZOOM + T_SLIDE / 2);
      runs.push(animate(o.body, "out", sameItem ? 0 : STAGGER));
      runs.push(animate(n.body, "in", sameItem ? 0 : STAGGER));
      return Promise.all(runs).then(function (anims) {
        old.classList.remove("leaving");
        if (n.head) n.head.style.visibility = "";
        anims.forEach(function (a) { if (a && a.cancel) a.cancel(); }); // drop fills; new slide rests at full size
        animating = false;
        if (s && s.kind === "wx" && slides[idx] === s) document.body.classList.add("wx-on");
        startProgress(); // the page's time starts once it has settled
      });
    });
  }

  var qrCache = {};
  function docQr(link) {   // 1.14: QR code (SVG) for a document's own link; "" if it can't be made
    if (typeof link !== "string" || !/^https:\/\//.test(link) || typeof window.qrcode !== "function") return "";
    if (qrCache[link]) return qrCache[link];
    try {
      var q = window.qrcode(0, "M"); q.addData(link); q.make();
      var svg = q.createSvgTag(4, 0);
      qrCache[link] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      return qrCache[link];
    } catch (e) { return ""; }
  }

  function updateFooter(s) {
    // bottom right, top to bottom: Page x of y / Posting x of y / Updated ...
    if (s && !s.item) s = s.kind === "wx" ? { wx: true, hours: !!s.hours, coming: !!s.coming } : null;   // weather or hours page, or clock screen: no posting
    $("pageCount").textContent = s && s.pageCount > 1 ? "Page " + s.pageNo + " of " + s.pageCount : "";
    $("counter").textContent = s && s.wx ? (s.hours ? "Town Hall Hours" : s.coming ? "Meetings coming up" : "Town Hall notice") : s && s.itemCount > 1 ? "Posting " + s.itemPos + " of " + s.itemCount : "";
    var checked = status && status.checked ? new Date(status.checked) : null;
    $("updated").textContent = checked && !isNaN(checked) ? "Updated " + fmtShort(checked) + ", " + fmtTime(checked) : "";
    // QR code: opens this exact document when there is one, otherwise the portal
    // (1.14: made on the sign from the document's own link; "View this document online")
    var qr = $("qr"), lead = $("portalLead");
    var doc = s && s.item ? (s.item.qr || docQr(s.item.link)) : "";
    var want = doc || "img/qr.svg";
    if (qr.getAttribute("src") !== want) { qr.parentNode.style.display = ""; qr.src = want; }
    lead.textContent = doc ? "View this document online" : "All agendas, minutes & notices";
    $("portalLabel").textContent = doc ? "Scan with your phone" : settings.portalLabel;
  }

  function startProgress() {
    var parts = [$("progress"), $("progressDot")];
    parts.forEach(function (el) {
      el.classList.remove("run");
      el.style.transitionDuration = "0ms";
    });
    if (slides.length <= 1) return; // nothing to count down to
    void parts[0].offsetWidth; // restart from the left edge
    var secs = slideSeconds(slides[idx]);
    var ahead = 0;
    if (clocked && slotEnd > slotStart) {   // 1.13: the bar shows the page's own time slot
      secs = (slotEnd - slotStart) / 1000;
      ahead = Math.max(0, Math.min(secs, (now() - slotStart) / 1000));
    }
    parts.forEach(function (el) {
      el.style.transitionDuration = secs + "s, 200ms";
      el.style.transitionDelay = (ahead ? -ahead : 0) + "s, 0s";
      el.classList.add("run");
    });
  }

  function schedule() {
    clearTimeout(timer);
    if (clocked) return;   // 1.13: the shared clock picks the pages
    timer = setTimeout(next, Math.max(5, slideSeconds(slides[idx])) * 1000);
  }

  function next() {
    if (Date.now() - startedAt > FULL_RELOAD_MS) { location.reload(); return; }
    if (clocked) return;
    // drop slides whose date passed while we were running (e.g. at midnight), and add or
    // drop severe weather pages as alerts start and end
    var fresh = buildSlides(currentItems);
    if (slideKey(fresh) !== slideKey(slides)) { slides = fresh; idx = -1; }
    var n = slides.length ? (idx + 1) % slides.length : 0;
    if (slides.length <= 1 && idx === n && !needsRedraw) { schedule(); return; }
    needsRedraw = false;
    show(n).then(schedule, schedule);
  }

  // take a posting down within 5 seconds of 12:01 AM, without waiting for the next page turn
  // (also brings in or drops a severe weather page within 5 seconds of status.js seeing it)
  function dropExpired() {
    if (clocked || animating || signature === "") return;
    if (slideKey(buildSlides(currentItems)) !== slideKey(slides)) { clearTimeout(timer); next(); }
  }

  // ---------- loading playlist ----------
  var currentItems = [];
  var needsRedraw = false;

  function load() {
    if (clocked || WEB) return Promise.resolve();   // 1.13: live.json brings the postings
    var url = PLAYLIST_URL + "?t=" + Date.now();
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (pl) {
      applyPlaylist(pl, false);
    }).catch(function () {
      // local server hiccup: keep showing what we have
    });
  }

  function applyPlaylist(pl, fromLive) {
      needsRefetch = false;
      status = pl.status || null;
      if (pl.settings) {
        settings.secondsPerPage = +pl.settings.secondsPerPage || settings.secondsPerPage;
        settings.portalUrl = pl.settings.portalUrl || settings.portalUrl;
        settings.portalLabel = pl.settings.portalLabel || settings.portalLabel;
        settings.showsNotices = !!pl.settings.showsNotices;   // notices on: the idle screen mentions them too
      }
      var items = Array.isArray(pl.items) ? pl.items : [];
      var sig = JSON.stringify([items, settings]);
      if (sig !== signature) {
        var keep = idx >= 0 && slides[idx] && slides[idx].item ? slides[idx].item.id + "|" + slides[idx].page : null;
        signature = sig;
        currentItems = items;
        if (fromLive) { needsRedraw = true; return; }   // the shared clock picks the page
        slides = buildSlides(items);
        var pos = -1;
        if (keep) slides.forEach(function (s, i) { if (s.item && s.item.id + "|" + s.page === keep) pos = i; });
        if (pos >= 0) { idx = pos; updateFooter(slides[pos]); }
        else { idx = -1; needsRedraw = true; clearTimeout(timer); next(); }
      } else {
        updateFooter(slides[idx] || null);
      }
  }

  // ---------- shared clock: live.json (1.13) ----------
  // sign_publish.py writes live.json: the postings and office status now showing ("current")
  // and, after a change, what comes next and the exact moment it starts ("next"). It puts the
  // same file on the records portal first, so the sign and its web view switch at the same
  // moment. Both then pick each page from the clock, counted from a fixed start, so both show
  // the same page at the same second.
  // If live.json is missing, or its publisher hasn't written it for 5 minutes, the sign goes
  // back to reading playlist.json itself, exactly as in 1.12, so postings never stop.
  var LIVE_URL = "live.json";
  var LIVE_STALE_MS = 5 * 60 * 1000;
  var LIVE_POLL_MS = WEB ? 15 * 1000 : 2 * 1000;
  var EPOCH = Date.UTC(2026, 0, 1, 6, 0, 0);   // midnight Jan 1, 2026, Central: the clock's starting point
  var live = null, liveId = "", clocked = false, livePaused = false, showing = false;
  var slotStart = 0, slotEnd = 0;

  function activeBundle(t) {
    if (!live) return null;
    var n = live.next;
    if (n && typeof n.from === "number" && t >= n.from && n.playlist) return n;
    return live.current && live.current.playlist ? live.current : null;
  }
  function applyBundle(b) {
    liveId = b.id;
    try { if (window.SignStatus && window.SignStatus.setData) window.SignStatus.setData(b.status || null); } catch (e) { /* banner stays as it is */ }
    applyPlaylist(b.playlist, true);
  }
  function setClocked(on) {
    if (on === clocked) return;
    clocked = on;
    if (ST) ST.clocked = on;
    clearTimeout(timer);
    if (!on) {   // back to 1.12: this sign reads playlist.json and status.json itself
      liveId = ""; signature = ""; slotStart = slotEnd = 0;
      load();
    }
  }
  function loadLive() {
    var sent = Date.now();
    return fetch(LIVE_URL + "?t=" + sent, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      if (ST) ST.sample(r.headers.get("Date"), sent, Date.now());
      return r.json();
    }).then(function (j) {
      if (!j || typeof j !== "object" || !j.current || !j.current.playlist) throw new Error("bad live.json");
      if (!WEB && !(now() - Date.parse(j.written || "") < LIVE_STALE_MS)) throw new Error("publisher stopped");
      live = j;
      setClocked(true);
      clockTick();
    }).catch(function () {
      if (!WEB) { live = null; setClocked(false); }   // the sign carries on by itself
    });
  }
  // Which page the clock gives at time t: slots of each page's own length, back to back from EPOCH.
  function slotAt(list, t) {
    var total = 0;
    var d = list.map(function (s) { var ms = Math.max(5, slideSeconds(s)) * 1000; total += ms; return ms; });
    if (!total) return null;
    var pos = ((t - EPOCH) % total + total) % total, i = 0;
    while (i < d.length - 1 && pos >= d[i]) { pos -= d[i]; i++; }
    return { index: i, start: t - pos, end: t - pos + d[i] };
  }
  function afterShow() {
    showing = false;
    startProgress();
    var nx = slides.length > 1 ? slides[(idx + 1) % slides.length] : null;   // fetch the next page early
    if (nx && nx.page) { var im = new Image(); im.src = nx.page; }
    webNotify();
  }
  function clockTick() {
    if (!clocked || livePaused) return;
    var t = now();
    var b = activeBundle(t);
    if (!b) return;
    if (b.id !== liveId) applyBundle(b);
    try { if (window.SignStatus && window.SignStatus.refresh) window.SignStatus.refresh(); } catch (e) { /* ignore */ }
    if (animating || showing) return;
    var fresh = buildSlides(currentItems);
    var changed = slideKey(fresh) !== slideKey(slides);
    if (changed) slides = fresh;
    var at = slotAt(slides, t);
    if (!at) {   // nothing posted: the clock screen
      slotStart = slotEnd = 0;
      if (changed || needsRedraw || idx !== 0) {
        needsRedraw = false; showing = true;
        show(0).then(afterShow, afterShow);
      }
      return;
    }
    if (changed || needsRedraw || at.index !== idx) {
      needsRedraw = false; showing = true;
      slotStart = at.start; slotEnd = at.end;
      show(at.index).then(afterShow, afterShow);
    }
  }

  // ---------- web view (records portal) ----------
  // The portal's Current Postings page holds this page and can pause it (the picture stops)
  // and play it again (back to what the sign shows now). It is told what is showing.
  function webState() {
    var s = idx >= 0 ? slides[idx] : null;
    return {
      paused: livePaused, live: clocked, slides: slides.length, index: idx,
      itemId: s && s.item ? s.item.id : null, weather: !!(s && s.kind === "wx"),
      pageNo: s ? s.pageNo || 0 : 0, pageCount: s ? s.pageCount || 0 : 0,
      itemPos: s ? s.itemPos || 0 : 0, itemCount: s ? s.itemCount || 0 : 0
    };
  }
  function webNotify() {
    if (!WEB || window.parent === window) return;
    try {
      window.parent.postMessage({ type: "winchester-sign-view", state: webState(), items: currentItems, today: todayIso() }, location.origin);
    } catch (e) { /* no page around this one */ }
  }
  if (WEB) {
    window.__signView = {
      pause: function () {
        livePaused = true;
        [$("progress"), $("progressDot")].forEach(function (e) { e.classList.remove("run"); e.style.transitionDuration = "0ms"; });
        webNotify();
      },
      play: function () { livePaused = false; needsRedraw = true; clockTick(); webNotify(); },
      state: webState
    };
  }

  // ---------- mouse pointer ----------
  // Hidden by default (sign.css). Moving, clicking or scrolling the mouse shows it;
  // it disappears again after CURSOR_IDLE_MS without any mouse activity.
  var cursorTimer = null;
  function wakeCursor() {
    document.documentElement.classList.add("cursor-on");
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(function () {
      document.documentElement.classList.remove("cursor-on");
    }, CURSOR_IDLE_MS);
  }
  ["mousemove", "mousedown", "wheel"].forEach(function (ev) {
    document.addEventListener(ev, wakeCursor, { passive: true });
  });

  // ---------- start ----------
  $("qr").onerror = function () {
    if (this.getAttribute("src") !== "img/qr.svg") this.src = "img/qr.svg";   // fall back to the portal code
    else this.parentNode.style.display = "none";
  };
  tickClock();
  setInterval(function () { tickClock(); dropExpired(); }, 5 * 1000);
  var fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  fontsReady.then(load).then(loadLive).then(function () {
    // no playlist yet (first start, before the first download finishes)
    if (signature === "" && idx < 0) { loading = true; show(0).then(function () { loading = false; webNotify(); }); }
  });
  setInterval(function () { load(); }, CHECK_MS);
  // 1.13: follow live.json (every 2 seconds on the sign, 15 on the web) and the clock (4 times a second)
  setInterval(function () { loadLive(); }, LIVE_POLL_MS);
  setInterval(function () { if (clocked) { tickClock(); clockTick(); } }, 250);
  setInterval(function () { if (needsRefetch || signature === "") load(); }, 10 * 1000);
})();
