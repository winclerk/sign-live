/* Town of Winchester window sign - office status banner and severe weather page.
   Reads status.json (written every 5 minutes by sign_status.py) and:
     - shows a banner above the footer on holidays (gold), Clerk Hub closures (red)
       and severe NWS weather alerts (red); the agenda page gets a little smaller;
     - gives sign.js ONE full-screen weather page, once per round, while severe alerts are
       in effect (several alerts share that one page);
     - fills the status line on the clock screen (nothing posted);
     - 1.15: gives sign.js one "This week's hours" page per round (hours_week in status.json,
       from the Clerk Hub's week), and a teal "Town Hall hours change" banner on changed days;
     - 1.16: a large, faded, still holiday icon on the right of the closure and hours banners
       (Luke's picks, layout B), and every banner line shrinks a little if it would run into it;
     - 1.17: when a day has two or more notices ("more" in status.json), the banner takes turns,
       10 seconds each, rolling up to the next one (Luke's pick C, Dec 23 2026). The turn comes
       from the shared clock, so the sign and the web view show the same notice at the same time.
     - 1.19: the hours page redrawn and grown to fill its space (Luke, Dec 25-26 2026).
     - 1.21: the hours page shows 20 seconds (Luke, Dec 26 2026).
     - 1.24: one "Meetings coming up" page per round (coming_up in status.json): meetings on the
       Clerk's calendar with no agenda posted yet, up to six on one list (Luke's pick A, Dec 28 2026).
       No meetings, no page.
   On a normal day nothing is added. Everything here is wrapped so that any problem
   (missing or bad status.json, an error in this file) leaves the sign as it was. */
(function () {
  "use strict";
  var STATUS_URL = "status.json";
  var LOAD_MS = 60 * 1000;          // read status.json every minute
  var TICK_MS = 5 * 1000;           // re-check the day and alert end times (same pace as sign.js)
  var STALE_MS = 20 * 60 * 1000;    // weather older than this is not shown (never an old alert)
  var MAX_PAGES = 3;
  var TURN_MS = 10 * 1000;          // 1.17: each notice shows 10 seconds when there are two or more
  var ROLL_MS = 350;                // 1.17: half of the roll-up (out, then in)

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

  function one(d) {
    var lines = Array.isArray(d.lines) ? d.lines.filter(function (x) { return typeof x === "string" && x; }) : null;
    if (d.kind !== "upcoming") return { kind: d.kind === "holiday" ? "holiday" : d.kind === "hours" ? "hours" : "closure", main: d.main, sub: d.sub || "", lines: lines, big: d.big };
    return { kind: (d.of === "closure" ? "closure" : d.of === "hours" ? "hours" : "holiday") + " sb-upcoming", main: d.main, sub: d.sub || "", lines: lines, big: d.big, upcoming: true };
  }
  function banners() {   // 1.17: every notice for today, the day's own first
    var d = today();
    var a = alerts();
    var list = [];
    if (d) {
      list.push(one(d));
      (Array.isArray(d.more) ? d.more : []).forEach(function (m) { if (m && typeof m.main === "string" && m.main) list.push(one(m)); });
    }
    // 1.14: a heads-up before a closure ("upcoming") gives way to a weather alert; a closure today doesn't
    if (a.length) list = list.filter(function (b) { return !b.upcoming; });
    if (list.length) return list;
    if (!a.length) return [];
    var more = a.length - 1 + (+data.weather_more || 0);
    return [{
      kind: "weather",
      main: a[0].event + " for " + area(),
      sub: "National Weather Service \u00b7 until " + untilShort(a[0].ends) +
        (more > 0 ? " \u00b7 " + more + " more alert" + (more > 1 ? "s" : "") : "")
    }];
  }
  function banner() {    // the notice showing now: with two or more, each gets TURN_MS in turn
    var list = banners();
    if (!list.length) return null;
    return list[Math.floor(T() / TURN_MS) % list.length];
  }

  // ---------- 1.16: the holiday icon (Luke's picks, Dec 23 2026) ----------
  // Icons from Lucide (lucide.dev), ISC License. Copyright (c) for portions of Lucide are held by
  // Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by
  // Lucide Contributors 2022. Permission to use, copy, modify, and/or distribute this software for
  // any purpose with or without fee is hereby granted, provided that the above copyright notice and
  // this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR
  // DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE.
  var ICONS = {
    "gift": "<rect x=\"3\" y=\"8\" width=\"18\" height=\"4\" rx=\"1\" /><path d=\"M12 8v13\" /><path d=\"M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7\" /><path d=\"M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5\" />",
    "party-popper": "<path d=\"M5.8 11.3 2 22l10.7-3.79\" /><path d=\"M4 3h.01\" /><path d=\"M22 8h.01\" /><path d=\"M15 2h.01\" /><path d=\"M22 20h.01\" /><path d=\"m22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10\" /><path d=\"m22 13-.82-.33c-.86-.34-1.82.2-1.98 1.11c-.11.7-.72 1.22-1.43 1.22H17\" /><path d=\"m11 2 .33.82c.34.86-.2 1.82-1.11 1.98C9.52 4.9 9 5.52 9 6.23V7\" /><path d=\"M11 13c1.93 1.93 2.83 4.17 2 5-.83.83-3.07-.07-5-2-1.93-1.93-2.83-4.17-2-5 .83-.83 3.07.07 5 2Z\" />",
    "heart-handshake": "<path d=\"M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z\" /><path d=\"M12 5 9.04 7.96a2.17 2.17 0 0 0 0 3.08c.82.82 2.13.85 3 .07l2.07-1.9a2.82 2.82 0 0 1 3.79 0l2.96 2.66\" /><path d=\"m18 15-2-2\" /><path d=\"m15 18-2-2\" />",
    "landmark": "<line x1=\"3\" x2=\"21\" y1=\"22\" y2=\"22\" /><line x1=\"6\" x2=\"6\" y1=\"18\" y2=\"11\" /><line x1=\"10\" x2=\"10\" y1=\"18\" y2=\"11\" /><line x1=\"14\" x2=\"14\" y1=\"18\" y2=\"11\" /><line x1=\"18\" x2=\"18\" y1=\"18\" y2=\"11\" /><polygon points=\"12 2 20 7 4 7\" />",
    "ribbon": "<path d=\"M12 11.22C11 9.997 10 9 10 8a2 2 0 0 1 4 0c0 1-.998 2.002-2.01 3.22\" /><path d=\"m12 18 2.57-3.5\" /><path d=\"M6.243 9.016a7 7 0 0 1 11.507-.009\" /><path d=\"M9.35 14.53 12 11.22\" /><path d=\"M9.35 14.53C7.728 12.246 6 10.221 6 7a6 5 0 0 1 12 0c-.005 3.22-1.778 5.235-3.43 7.5l3.557 4.527a1 1 0 0 1-.203 1.43l-1.894 1.36a1 1 0 0 1-1.384-.215L12 18l-2.679 3.593a1 1 0 0 1-1.39.213l-1.865-1.353a1 1 0 0 1-.203-1.422z\" />",
    "star": "<path d=\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z\" />",
    "flag": "<path d=\"M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z\" /><line x1=\"4\" x2=\"4\" y1=\"22\" y2=\"15\" />",
    "hammer": "<path d=\"m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9\" /><path d=\"m18 15 4-4\" /><path d=\"m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5\" />",
    "sailboat": "<path d=\"M22 18H2a4 4 0 0 0 4 4h12a4 4 0 0 0 4-4Z\" /><path d=\"M21 14 10 2 3 14h18Z\" /><path d=\"M10 2v16\" />",
    "ghost": "<path d=\"M9 10h.01\" /><path d=\"M15 10h.01\" /><path d=\"M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z\" />",
    "wheat": "<path d=\"M2 22 16 8\" /><path d=\"M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z\" /><path d=\"M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z\" /><path d=\"M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z\" /><path d=\"M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4Z\" /><path d=\"M11.47 17.47 13 19l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L5 19l1.53-1.53a3.5 3.5 0 0 1 4.94 0Z\" /><path d=\"M15.47 13.47 17 15l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L9 15l1.53-1.53a3.5 3.5 0 0 1 4.94 0Z\" /><path d=\"M19.47 9.47 21 11l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L13 11l1.53-1.53a3.5 3.5 0 0 1 4.94 0Z\" />",
    "cloud-lightning": "<path d=\"M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973\" /><path d=\"m13 12-3 5h4l-3 5\" />",
    "calendar-x": "<path d=\"M8 2v4\" /><path d=\"M16 2v4\" /><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\" /><path d=\"M3 10h18\" /><path d=\"m14 14-4 4\" /><path d=\"m10 14 4 4\" />",
    "clock": "<circle cx=\"12\" cy=\"12\" r=\"10\" /><polyline points=\"12 6 12 12 16 14\" />"
  };
  var ICON_WORDS = [
    [/christmas/i, "gift"], [/new year/i, "party-popper"], [/martin luther king|\bmlk\b/i, "heart-handshake"],
    [/presidents/i, "landmark"], [/memorial day/i, "ribbon"], [/juneteenth/i, "star"],
    [/independence day|fourth of july|4th of july/i, "flag"], [/labor day/i, "hammer"], [/columbus/i, "sailboat"],
    [/halloween/i, "ghost"], [/veterans/i, "flag"], [/thanksgiving/i, "wheat"]
  ];
  function iconFor(b) {   // the holiday's own icon, a storm cloud for weather, a clock for changed hours
    if (!b || /^weather/.test(b.kind)) return "";
    if (/^hours/.test(b.kind)) return "clock";
    var text = (b.lines && b.lines.length ? b.lines.slice(0, 3).join(" ") : "") + " " + (b.main || "");
    for (var i = 0; i < ICON_WORDS.length; i++) if (ICON_WORDS[i][0].test(text)) return ICON_WORDS[i][1];
    return /weather/i.test(text) ? "cloud-lightning" : "calendar-x";
  }
  function setArt(el, name) {
    var art = el.querySelector(".sb-art");
    if (!name || !ICONS[name]) { if (art) art.parentNode.removeChild(art); el.classList.remove("has-art"); return; }
    if (!art) { art = document.createElement("span"); art.className = "sb-art"; art.setAttribute("aria-hidden", "true"); el.insertBefore(art, el.firstChild); }
    if (art.getAttribute("data-icon") !== name) {
      art.setAttribute("data-icon", name);
      art.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + "</svg>";
    }
    el.classList.add("has-art");
  }
  function fitLines(el) {   // shrink a line that would still run into the icon (all capitals, an old long note)
    var ls = el.querySelectorAll(".sb-main, .sb-l");
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      l.style.fontSize = ""; l.classList.remove("sb-wrap");
      var base = parseFloat(getComputedStyle(l).fontSize) || 0, size = base;
      while (base && l.scrollWidth > l.clientWidth + 1 && size > base * 0.7) { size -= base * 0.04; l.style.fontSize = size + "px"; }
      if (l.scrollWidth > l.clientWidth + 1) l.classList.add("sb-wrap");   // never cut words off: wrap as a last resort
    }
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
        var l = document.createElement("div"); l.className = i < (b.big > 1 ? b.big : 1) ? "sb-l sb-l1" + (i + 1 < b.big ? " sb-l1-tight" : "") : "sb-l"; l.textContent = t; sub.appendChild(l);
      });
      sub.hidden = b.lines.length < 2;
    } else {
      el.querySelector(".sb-main").textContent = b.main;
      sub.textContent = b.sub;
      sub.hidden = !b.sub;
    }
    el.hidden = false;
    document.body.classList.add("has-banner");
    try { setArt(el, b.lines && b.lines.length ? iconFor(b) : ""); fitLines(el); } catch (e) {}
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
    // 1.24: one "Meetings coming up" page per round
    var cu = comingUp();
    if (cu.length) out.push({ kind: "wx", coming: true, meetings: cu,
      seconds: Math.max(5, Math.min(120, +(data && data.coming_up_page_seconds) || 20)),
      id: "coming|" + JSON.stringify(cu) });
    return out;
  }
  function comingUp() {   // 1.24: meetings from today on (one whose day has passed drops off at midnight)
    var list = data && Array.isArray(data.coming_up) ? data.coming_up : [], t = todayIso();
    var until = data && data.coming_up_until ? Date.parse(data.coming_up_until) : NaN;   // a short preview ends here
    if (!isNaN(until) && T() >= until) return [];
    return list.filter(function (m) {
      return m && typeof m.title === "string" && m.title && typeof m.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && m.date >= t;
    }).slice(0, 6);
  }
  function week() {
    var w = data && data.hours_week;
    if (!w || typeof w !== "object" || !Array.isArray(w.days) || w.days.length !== 7) return null;
    var ok = w.days.every(function (d) { return d && typeof d.day === "string" && typeof d.date === "string"; });
    return ok ? w : null;
  }

  // 1.19: the week's hours page, redrawn (Luke's design A, Dec 25-26 2026). A compact table:
  // Saturday and Sunday share one row unless they differ (then all seven rows shrink to fit);
  // closed days in the closure banner's dark red, changed days in the hours banner's teal with a
  // gold "CHANGED THIS WEEK" chip under the part that changed; today has a gold outline that
  // pulses three times and takes the table's shape where it sits. The whole page grows to fill
  // the space it has (with or without a banner): first everything, until the widest day or hours
  // reach the edge of their column, then the rows get taller until the page is full.
  function renderHours(s) {
    var w = s.week, today = todayIso();
    var days = w.days.map(function (d) {
      var closedAll = !d.office && !d.phone && !!d.why;
      return { day: d.day, date: d.date, label: d.label || "", office: d.office || "", phone: d.phone || "", why: closedAll ? d.why : "",
               red: closedAll || !!d.holiday, oc: !!d.office_changed, pc: !!d.phone_changed,
               teal: !!d.changed && !d.holiday && !closedAll };
    });
    var sat = days[5], sun = days[6];
    if (sat.office === sun.office && sat.phone === sun.phone && sat.why === sun.why && !sat.red && !sun.red && !sat.teal && !sun.teal) {
      days = days.slice(0, 5).concat([{ day: "Sat\u2013Sun", date: today === sun.date ? sun.date : sat.date, label: spanLabel(sat.label, sun.label),
        office: sat.office, phone: sat.phone, why: "", red: false, teal: false, oc: false, pc: false }]);
    }
    var page = node("div", "wx-page hours-page" + (days.length === 7 ? " hp-seven" : ""));
    page.appendChild(node("div", "hp-chip", "TOWN HALL HOURS"));
    page.appendChild(node("h1", "hp-head", w.title || "This Week's Hours"));
    if (w.range) page.appendChild(node("div", "hp-range", w.range));
    var t = node("div", "hp-table");
    var hd = node("div", "hp-row hp-th");
    ["Day", "Office", "Phone"].forEach(function (x) { hd.appendChild(node("div", null, x)); });
    t.appendChild(hd);
    days.forEach(function (d) {
      var row = node("div", "hp-row" + (d.red ? " hp-red" : d.teal ? " hp-teal" : "") + (d.date === today ? " hp-today" : ""));
      var c1 = node("div", "hp-day");
      c1.appendChild(node("div", "hp-name", d.day));
      c1.appendChild(node("div", "hp-date", d.label));
      row.appendChild(c1);
      if (d.why) row.appendChild(node("div", "hp-closed", d.why === "Closed" ? "Closed" : "Closed: " + d.why));
      else {
        [[d.office, "Closed", d.oc], [d.phone, "Not answered", d.pc]].forEach(function (v) {
          var cell = node("div", "hp-cell " + (v[0] ? "hp-open" : "hp-off"));
          cell.appendChild(node("span", null, v[0] || v[1]));
          if (v[2] && d.teal) cell.appendChild(node("em", "hp-tag", "CHANGED THIS WEEK"));
          row.appendChild(cell);
        });
      }
      t.appendChild(row);
    });
    page.appendChild(t);
    if (Array.isArray(w.usual) && w.usual.length) {
      var us = node("div", "hp-usual");   // two lines: office, then phone
      w.usual.forEach(function (u, n) { us.appendChild(node("div", null, (n === 0 ? "Normal hours: " : "") + u + ".")); });
      page.appendChild(us);
    }
    if (w.phone) page.appendChild(node("div", "hp-phone", "Questions? Call the Town Clerk: " + w.phone));
    fitWhenShown(page);
    return page;
  }
  function spanLabel(a, b) {   // "December 26" + "December 27" -> "December 26–27"
    var x = a.split(" "), y = b.split(" ");
    return x.length === 2 && y.length === 2 && x[0] === y[0] ? x[0] + " " + x[1] + "\u2013" + y[1] : a + " \u2013 " + b;
  }
  // grow the page to fill its space; again whenever that space changes (a banner comes or goes)
  function fitWhenShown(page) {
    var last = "";
    function run() {
      if (!page.isConnected || !page.clientHeight) return;
      var key = page.clientWidth + "x" + page.clientHeight;
      if (key === last) return;
      last = key;
      try { fitHours(page); } catch (e) { /* keep the page at its base size */ }
    }
    if (window.ResizeObserver) new ResizeObserver(run).observe(page);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { last = ""; run(); });
    requestAnimationFrame(function () { requestAnimationFrame(run); });
  }
  function fitHours(page) {
    var lines = page.querySelectorAll(".hp-usual div, .hp-phone");
    function fits() {
      if (page.scrollHeight > page.clientHeight + 1) return false;
      var t = page.querySelector(".hp-table");
      if (t && t.scrollHeight > t.clientHeight + 1) return false;
      var last = page.lastElementChild;
      if (last && last.getBoundingClientRect().bottom > page.getBoundingClientRect().bottom - parseFloat(getComputedStyle(page).paddingBottom) + 1) return false;
      var cells = page.querySelectorAll(".hp-day, .hp-cell, .hp-closed");
      for (var i = 0; i < cells.length; i++) if (cells[i].scrollWidth > cells[i].clientWidth + 1) return false;
      return true;
    }
    function search(name, lo, hi) {   // the largest value of this setting that still fits
      page.style.setProperty(name, lo);
      if (!fits()) return lo;
      for (var n = 0; n < 14; n++) { var mid = (lo + hi) / 2; page.style.setProperty(name, mid.toFixed(4)); if (fits()) lo = mid; else hi = mid; }
      page.style.setProperty(name, lo.toFixed(4));
      return lo;
    }
    page.classList.add("hp-fitting");
    Array.prototype.forEach.call(lines, function (l) { l.style.fontSize = ""; });
    page.style.setProperty("--kv", 1);
    search("--k", 0.5, 2);
    search("--kv", 1, 3);
    // the normal hours and phone lines keep one size on every version; only a line that is too wide shrinks
    Array.prototype.forEach.call(lines, function (l) {
      var base = parseFloat(getComputedStyle(l).fontSize), size = base;
      while (l.scrollWidth > l.clientWidth + 1 && size > base * 0.6) { size -= base * 0.02; l.style.fontSize = size + "px"; }
    });
    page.classList.remove("hp-fitting");
  }

  function node(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // 1.24: "Meetings coming up" (Luke's pick A, Dec 28 2026): one list, soonest first; each meeting has
  // a date block, its name, time and place, and an "Agenda not posted yet" tag. Grows or shrinks to fit.
  var WD = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  var MO = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  function renderComing(s) {
    var page = node("div", "wx-page cu-page");
    page.appendChild(node("div", "cu-chip", "COMING UP"));
    page.appendChild(node("h1", "cu-head", "Meetings coming up"));
    page.appendChild(node("div", "cu-sub", "Agendas aren\u2019t posted yet for these meetings"));
    var list = node("div", "cu-list");
    (s.meetings || []).forEach(function (m) {
      var p = m.date.split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
      var row = node("div", "cu-row");
      var dt = node("div", "cu-date");
      dt.appendChild(node("span", null, WD[d.getUTCDay()]));
      dt.appendChild(node("b", null, String(d.getUTCDate())));
      dt.appendChild(node("span", null, MO[d.getUTCMonth()]));
      row.appendChild(dt);
      var tx = node("div", "cu-text");
      tx.appendChild(node("div", "cu-name", m.title));
      var when = [m.time, m.location].filter(function (x) { return typeof x === "string" && x; }).join(" \u00b7 ");
      if (when) tx.appendChild(node("div", "cu-when", when));
      tx.appendChild(node("div", "cu-tag", "AGENDA NOT POSTED YET"));
      row.appendChild(tx);
      list.appendChild(row);
    });
    page.appendChild(list);
    var note = node("div", "cu-note");
    note.appendChild(node("div", null, "Each agenda is posted on this sign"));
    note.appendChild(node("div", null, "and at records.winchesterwi.com when it\u2019s ready."));
    page.appendChild(note);
    var ph = office().phone;
    if (ph) page.appendChild(node("div", "cu-phone", "Questions? Call the Town Clerk: " + ph));
    fitComingWhenShown(page);
    return page;
  }
  function fitComingWhenShown(page) {   // largest size (up to the design size) at which everything fits
    var last = "";
    function fits() {
      if (page.scrollHeight > page.clientHeight + 1) return false;
      var cells = page.querySelectorAll(".cu-name, .cu-when, .cu-note div, .cu-phone, .cu-head");
      for (var i = 0; i < cells.length; i++) if (cells[i].scrollWidth > cells[i].clientWidth + 1) return false;
      return true;
    }
    function run() {
      if (!page.isConnected || !page.clientHeight) return;
      var key = page.clientWidth + "x" + page.clientHeight;
      if (key === last) return;
      last = key;
      try {
        var lo = 0.45, hi = 1;
        page.style.setProperty("--k", hi);
        if (fits()) return;
        page.style.setProperty("--k", lo);
        if (!fits()) return;
        for (var n = 0; n < 12; n++) { var mid = (lo + hi) / 2; page.style.setProperty("--k", mid.toFixed(4)); if (fits()) lo = mid; else hi = mid; }
        page.style.setProperty("--k", lo.toFixed(4));
      } catch (e) { /* keep the page at its base size */ }
    }
    if (window.ResizeObserver) new ResizeObserver(run).observe(page);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { last = ""; run(); });
    requestAnimationFrame(function () { requestAnimationFrame(run); });
  }

  function render(s, hasPostings) {
    if (s && s.hours) return renderHours(s);
    if (s && s.coming) return renderComing(s);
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

  // ---------- 1.17: roll up to the next notice (Luke's pick C) ----------
  var rolling = false;
  function still() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function rollTo(b, done) {
    var el = document.getElementById("statusBanner");
    if (!el || el.hidden || still()) { setBanner(b); done(); return; }
    rolling = true;
    el.classList.add("sb-roll-out");
    setTimeout(function () {
      try {
        setBanner(b);                                  // new words and icon, waiting below
        el.classList.add("sb-roll-wait");
        void el.offsetHeight;
        el.classList.remove("sb-roll-wait");           // ...and rising into place
      } catch (e) {}
      setTimeout(function () { rolling = false; }, ROLL_MS);
      done();
    }, ROLL_MS);
  }

  // ---------- keep it current ----------
  var shownList = "";
  function update() {
    if (rolling) return;
    try {
      var list = banners();
      var b = banner();
      var key = b ? JSON.stringify(b) : "";
      var listKey = JSON.stringify(list);
      if (key !== shown) {
        var turn = shown !== "" && b && list.length > 1 && listKey === shownList;   // same notices, next turn
        shown = key;
        shownList = listKey;
        var after = function () {
          var idle = document.getElementById("idleStatus");
          if (idle) {
            fillIdle(idle);
            if (window.__placeIdle) window.__placeIdle();   // the clock block changed size: place it again
          }
        };
        if (turn) { rollTo(b, after); return; }
        setBanner(b);
        var idle = document.getElementById("idleStatus");
        if (idle) {
          fillIdle(idle);
          if (window.__placeIdle) window.__placeIdle();   // the clock block changed size: place it again
        }
      }
      shownList = listKey;
    } catch (e) {
      try { shown = ""; shownList = ""; rolling = false; setBanner(null); } catch (e2) { /* leave the sign as it is */ }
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
    _banner: banner,
    _banners: banners
  };

  load();
  setInterval(load, LOAD_MS);
  setInterval(update, TICK_MS);
  setInterval(function () { if (banners().length > 1) update(); }, 1000);   // 1.17: on time for each turn
  // 1.17: keep the light sweep on the shared clock, so the sign and the web view sweep together and
  // each turn to the next notice comes just after a sweep has left the banner
  setInterval(function () {
    try {
      if (!document.getAnimations) return;
      var want = T() % 5000;
      document.getAnimations().forEach(function (an) {
        if (an.animationName !== "sb-sweep" || an.currentTime == null) return;
        var off = Math.abs(an.currentTime % 5000 - want);
        if (off > 150 && off < 4850) an.currentTime = an.currentTime - an.currentTime % 5000 + want;
      });
    } catch (e) {}
  }, 1000);
  function refit() { var el = document.getElementById("statusBanner"); if (el && !el.hidden) fitLines(el); measure(); }
  window.addEventListener("resize", function () { try { refit(); } catch (e) {} });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { try { refit(); } catch (e) {} });
})();
