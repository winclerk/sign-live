/* Town of Winchester window sign - shared clock (sign version 1.13).
   The sign in the window and its live view on the records portal turn pages on
   the same clock, so both show the same page at the same second.
     - On the sign, the time is the Pi's own clock (set over the internet).
     - On the web, the time is the sign's web host's clock: each download of
       live.json carries the server's time, and the difference to this device's
       clock is worked out and kept.
   Dates and times are always Town Hall's (Central Time), whoever is looking.
   Loaded first; status.js and sign.js use it when it is there. */
(function () {
  "use strict";
  var TZ = "America/Chicago";
  var web = /[?&]web=1(&|$)/.test(location.search);
  var lo = -Infinity, hi = Infinity, offset = 0;   // server time minus this device's time (web only)

  function now() { return Date.now() + offset; }

  // Learn the server's time from one response: its Date header is whole seconds,
  // so each answer narrows the window the true difference must lie in.
  function sample(dateHeader, sentAt, gotAt) {
    if (!web) return;
    var d = Date.parse(dateHeader || "");
    if (isNaN(d) || !(gotAt >= sentAt)) return;
    var a = d - gotAt, b = d + 1000 - sentAt;
    if (a > hi || b < lo) { lo = a; hi = b; }       // a clock change: start again
    else { lo = Math.max(lo, a); hi = Math.min(hi, b); }
    offset = Math.round((lo + hi) / 2);
  }

  var fmt = {};
  function parts(t) {   // Central Time pieces of a moment: {y, m, d, H, M}
    var f = fmt.p || (fmt.p = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }));
    var o = {};
    f.formatToParts(new Date(t)).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, H: +o.hour % 24, M: +o.minute };
  }
  function ymd(t) {     // "2026-12-19" in Central Time
    var p = parts(t);
    return p.y + "-" + ("0" + p.m).slice(-2) + "-" + ("0" + p.d).slice(-2);
  }

  window.SignTime = {
    tz: TZ,
    web: web,
    clocked: false,     // set by sign.js once it follows live.json
    now: now,
    date: function () { return new Date(now()); },
    sample: sample,
    parts: parts,
    ymd: ymd,
    offset: function () { return offset; }
  };
})();
