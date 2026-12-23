/* Town of Winchester window sign - office status banner and severe weather page.
   Reads status.json (written every 5 minutes by sign_status.py) and:
     - shows a banner above the footer on holidays (gold), Clerk Hub closures (red)
       and severe NWS weather alerts (red); the agenda page gets a little smaller;
     - gives sign.js ONE full-screen weather page, once per round, while severe alerts are
       in effect (several alerts share that one page);
     - fills the status line on the clock screen (nothing posted);
     - 1.15: gives sign.js one "This week's hours" page per round (hours_week in status.json,
       from the Clerk Hub's week), and a teal "Town Hall hours change" banner on changed days.
   On a normal day nothing is added. Everything here is wrapped so that any problem
   (missing or bad status.json, an error in this file) leaves the sign as it was. */
(function () {
  "use strict";
  var STATUS_URL = "status.json";
  var LOAD_MS = 60 * 1000;          // read status.json every minute
  var TICK_MS = 5 * 1000;           // re-check the day and alert end times (same pace as sign.js)
  var STALE_MS = 20 * 60 * 1000;    // weather older than this is not shown (never an old alert)
  var MAX_PAGES = 3;

  var data = null;
  var shown = "";                   // what the banner and clock line show now

  // ---------- clock (1.13): the shared clock in signtime.js, Central Time ----------
  // On the sign this is the Pi's own clock, exactly as before. The web view uses the same
  // clock and time zone, so the banner and the weather page match the sign.
  var ST = window.SignTime || null;
  var TZ = ST ? ST.tz : undefined;
  function T() { return ST ? ST.now() : Date.now(); }

  // ---------- dates ----------
  function pad(n) { return ("0" + n).slice(-2); }
  function todayIso(now) {
    if (ST) return ST.ymd(now ? now.getTime() : T());
    var n = now || new Date();
    return n.getFullYear() + "-" + pad(n.getMonth() + 1) + "-" + pad(n.getDate());
  }
  function ms(iso) { var t = Date.parse(iso || ""); return isNaN(t) ? NaN : t; }
  function fmtTime(d) { return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }); }
  function untilShort(iso) {   // "Tuesday, 6:00 PM" (adds the date when it's a week or more away)
    var d = new Date(ms(iso));
    if (ms(iso) - T() > 6 * 864e5) return untilLong(iso);
    return d.toLocaleDateString("en-US", { weekday: "long", timeZone: TZ }) + ", " + fmtTime(d);
  }
  function untilLong(iso) {    // "Tuesday, December 22, 6:00 PM"
    var d = new Date(ms(iso));
    return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: TZ }) + ", " + fmtTime(d);
  }

  // ---------- what applies right now ----------
  function today() {
    var days = data && data.days;
    var d = days && typeof days === "object" ? days[todayIso()] : null;
    return d && typeof d.main === "string" && d.main ? d : null;
  }
  function fresh() {
    var g = ms(data && data.generated);
    return !isNaN(g) && T() - g < STALE_MS && T() - g > -STALE_MS;
  }
  function alerts() {
    if (!data || !Array.isArray(data.weather) || !fresh()) return [];
    var now = T();
    return data.weather.filter(function (a) {
      return a && typeof a.event === "string" && a.event && ms(a.ends) > now;
    }).slice(0, MAX_PAGES);
  }
  function area() { return (data && data.weather_area) || "Vilas County"; }
  function office() { return (data && data.office) || {}; }

  function banner() {
    var d = today();
    var a = alerts();
    // 1.14: a heads-up before a closure ("upcoming") gives way to a weather alert; a closure today doesn't
    var lines = d && Array.isArray(d.lines) ? d.lines.filter(function (x) { return typeof x === "string" && x; }) : null;
    if (d && d.kind !== "upcoming") return { kind: d.kind === "holiday" ? "holiday" : d.kind === "hours" ? "hours" : "closure", main: d.main, sub: d.sub || "", lines: lines };
    if (d && !a.length) return { kind: (d.of === "closure" ? "closure" : d.of === "hours" ? "hours" : "holiday") + " sb-upcoming", main: d.main, sub: d.sub || "", lines: lines };
    if (!a.length) return null;
    var more = a.length - 1 + (+data.weather_more || 0);
    return {
      kind: "weather",
      main: a[0].event + " for " + area(),
      sub: "National Weather Service \u00b7 until " + untilShort(a[0].ends) +
        (more > 0 ? " \u00b7 " + more + " more alert" + (more > 1 ? "s" : "") : "")
    };
  }

  // ---------- banner (above the footer) ----------
  var root = document.documentElement;
  function setBanner(b) {
    var el = document.getElementById("statusBanner");
    if (!el) return;
    if (!b) {
      el.hidden = true;
      document.body.classList.remove("has-banner");
      root.style.removeProperty("--banner-h");
      return;
    }
    el.className = "status-banner sb-" + b.kind;
    var sub = el.querySelector(".sb-sub");
    if (b.lines && b.lines.length) {      // 1.14: one line each, as the Clerk asked
      el.querySelector(".sb-main").textContent = b.lines[0];
      sub.textContent = "";
      b.lines.slice(1).forEach(function (t, i) {
        var l = document.createElement("div"); l.className = i === 0 ? "sb-l sb-l1" : "sb-l"; l.textContent = t; sub.appendChild(l);
      });
      sub.hidden = b.lines.length < 2;
    } else {
      el.querySelector(".sb-main").textContent = b.main;
      sub.textContent = b.sub;
      sub.hidden = !b.sub;
    }
    el.hidden = false;
    document.body.classList.add("has-banner");
    measure();
  }
  function measure() {   // the agenda page gets smaller by exactly the banner's height
    var el = document.getElementById("statusBanner");
    if (el && !el.hidden && el.offsetHeight) root.style.setProperty("--banner-h", el.offsetHeight + "px");
  }

  // ---------- clock screen line ----------
  function fillIdle(el) {
    if (!el) return;
    var b = banner();
    el.textContent = "";
    el.className = "idle-status";
    if (!b) { el.hidden = true; return; }
    el.className = "idle-status sb-" + b.kind;
    var ls = b.lines && b.lines.length ? b.lines : [b.main].concat(b.sub ? [b.sub] : []);
    ls.forEach(function (t, i) {
      var x = document.createElement("div"); x.className = i === 0 ? "is-main" : i === 1 && b.lines ? "is-sub is-l1" : "is-sub"; x.textContent = t; el.appendChild(x);
    });
    el.hidden = false;
  }

  // ---------- weather page (sign.js asks for this) ----------
  // Always ONE page, however many alerts are in effect: the most severe is the headline,
  // any others are listed on the same page under "Also in effect".
  function slides() {
    var out = [], list = alerts();
    if (list.length) {
      var secs = Math.max(5, Math.min(120, +(data && data.weather_page_seconds) || 20));
      out.push({
        kind: "wx", seconds: secs, alert: list[0], others: list.slice(1),
        id: "wx|" + list.map(function (a) { return a.event + "|" + a.ends; }).join("|")
      });
    }
    // 1.15: one "This week's hours" page per round (sign.js shows it like the weather page)
    var w = week();
    if (w) out.push({ kind: "wx", hours: true, week: w, seconds: Math.max(5, Math.min(120, +(data && data.hours_page_seconds) || 20)),
      id: "hours|" + JSON.stringify(w) });
    return out;
  }
  function week() {
    var w = data && data.hours_week;
    if (!w || typeof w !== "object" || !Array.isArray(w.days) || w.days.length !== 7) return null;
    var ok = w.days.every(function (d) { return d && typeof d.day === "string" && typeof d.date === "string"; });
    return ok ? w : null;
  }

  // 1.15: the week's hours page. Today is marked; holidays and closed days stand out.
  function renderHours(s) {
    var w = s.week, today = todayIso();
    var page = node("div", "wx-page hours-page");
    page.appendChild(node("div", "hp-chip", "TOWN HALL HOURS"));
    page.appendChild(node("h1", "hp-head", w.title || "This week's hours"));
    if (w.range) page.appendChild(node("div", "hp-range", w.range));
    var t = node("div", "hp-table");
    var hd = node("div", "hp-row hp-th");
    ["Day", "Office", "Phone"].forEach(function (x) { hd.appendChild(node("div", null, x)); });
    t.appendChild(hd);
    w.days.forEach(function (d) {
      var row = node("div", "hp-row" + (d.date === today ? " hp-today" : "") + (d.holiday ? " hp-holiday" : "") + (d.changed ? " hp-changed" : ""));
      var c1 = node("div", "hp-day");
      c1.appendChild(node("div", "hp-name", d.day + (d.date === today ? " (today)" : "")));
      c1.appendChild(node("div", "hp-date", d.label || ""));
      row.appendChild(c1);
      var closedAll = !d.office && !d.phone;
      if (closedAll && d.why) {
        var c = node("div", "hp-closed", "Closed: " + d.why);
        row.appendChild(c);
      } else {
        row.appendChild(node("div", d.office ? "hp-open" : "hp-off", d.office || "Closed"));
        row.appendChild(node("div", d.phone ? "hp-open" : "hp-off", d.phone || "Not answered"));
      }
      if (d.changed && !d.holiday) row.appendChild(node("div", "hp-tag", "CHANGED THIS WEEK"));
      t.appendChild(row);
    });
    page.appendChild(t);
    if (Array.isArray(w.usual) && w.usual.length) page.appendChild(node("div", "hp-usual", "Usual hours: " + w.usual.join(". ") + "."));
    if (w.phone) page.appendChild(node("div", "hp-phone", "Questions? Call the Town Clerk: " + w.phone));
    return page;
  }

  function node(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function render(s, hasPostings) {
    if (s && s.hours) return renderHours(s);
    var a = s.alert, o = office();
    var page = node("div", "wx-page");
    page.appendChild(node("div", "wx-chip", a.chip || "WEATHER ALERT"));
    page.appendChild(node("h1", "wx-head", a.event));
    page.appendChild(node("div", "wx-sub", area() + " \u00b7 until " + untilLong(a.ends)));
    var others = Array.isArray(s.others) ? s.others : [];
    var more = +(data && data.weather_more) || 0;
    if (others.length || more) {
      var also = node("div", "wx-also");
      also.appendChild(node("div", "wx-also-label", "Also in effect"));
      others.forEach(function (o) { also.appendChild(node("div", "wx-also-item", o.event + " \u00b7 until " + untilShort(o.ends))); });
      if (more) also.appendChild(node("div", "wx-also-item", more + " more severe weather alert" + (more > 1 ? "s" : "")));
      page.appendChild(also);
    }
    page.appendChild(node("div", "wx-rule"));
    var facts = node("dl", "wx-facts");
    function fact(label, value) {
      if (!value) return;
      var row = node("div", "wx-fact");
      row.appendChild(node("dt", null, label));
      row.appendChild(node("dd", null, value));
      facts.appendChild(row);
    }
    fact("Source", "National Weather Service");
    var days = Array.isArray(o.days) ? o.days.join(", ") : "";
    fact("Office hours", [days, o.hours].filter(Boolean).join(" "));
    fact("Phone", [o.phone, o.phone_days].filter(Boolean).join(" \u00b7 "));
    page.appendChild(facts);
    if (hasPostings) page.appendChild(node("div", "wx-foot", "Agendas and notices continue on the next screen."));
    return page;
  }

  // ---------- keep it current ----------
  function update() {
    try {
      var b = banner();
      var key = b ? JSON.stringify(b) : "";
      if (key !== shown) {
        shown = key;
        setBanner(b);
        var idle = document.getElementById("idleStatus");
        if (idle) {
          fillIdle(idle);
          if (window.__placeIdle) window.__placeIdle();   // the clock block changed size: place it again
        }
      }
    } catch (e) {
      try { shown = ""; setBanner(null); } catch (e2) { /* leave the sign as it is */ }
    }
  }

  function load() {
    if (!window.fetch) return;
    if (ST && ST.clocked) return;   // 1.13: sign.js hands over the status that goes with live.json
    fetch(STATUS_URL + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      data = j && typeof j === "object" ? j : null;
      update();
    }).catch(function () {
      // no status.json (or a bad one): keep holidays/closures already known, drop old weather by its age
      update();
    });
  }

  window.SignStatus = {
    slides: slides,
    render: render,
    fillIdle: fillIdle,
    _set: function (j) { data = j; update(); },   // for testing
    // 1.13: sign.js gives the status that belongs with the postings now showing, and
    // asks for a re-check on its own tick, so the sign and the web view change together
    setData: function (j) { data = j && typeof j === "object" ? j : null; update(); },
    refresh: function () { update(); },
    _banner: banner
  };

  load();
  setInterval(load, LOAD_MS);
  setInterval(update, TICK_MS);
  window.addEventListener("resize", function () { try { measure(); } catch (e) {} });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { try { measure(); } catch (e) {} });
})();
