/* TextWeave content script — injected into every page of the browser window.
   Provides a floating toolbar, live text-selection capture and canvas-based
   highlight animations. Fully self-contained, no communication with Rust
   required for the animation itself. */
(function () {
  if (window.__textweaveInjected) return;
  window.__textweaveInjected = true;

  var state = {
    range: null,
    text: "",
    playing: false,
    rafId: 0,
    style: "marker",
    color: "#ffd43b",
    status: ""
  };

  var STYLES = ["marker", "cursor", "underline", "box", "fade"];

  /* ---------- overlay (shadow DOM so page CSS cannot break it) ---------- */

  var host = document.createElement("div");
  host.id = "textweave-host";
  var shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = [
    "<style>",
    ":host { all: initial; }",
    "#bar { position: fixed; top: 10px; left: 50%; transform: translateX(-50%);",
    "  z-index: 2147483647; display: flex; gap: 6px; align-items: center;",
    "  background: rgba(24, 26, 32, 0.92); color: #e8e8ea; padding: 8px 10px;",
    "  border-radius: 12px; font: 13px/1.4 -apple-system, 'Segoe UI', Roboto, sans-serif;",
    "  box-shadow: 0 6px 24px rgba(0,0,0,0.45); backdrop-filter: blur(6px);",
    "  max-width: min(96vw, 900px); flex-wrap: wrap; justify-content: center; }",
    "#bar input[type=text] { background: #2c2f38; border: 1px solid #454a57; color: #fff;",
    "  border-radius: 8px; padding: 6px 9px; width: 240px; font: inherit; outline: none; }",
    "#bar input[type=text]:focus { border-color: #ffd43b; }",
    "#bar select, #bar button { background: #2c2f38; border: 1px solid #454a57; color: #e8e8ea;",
    "  border-radius: 8px; padding: 6px 10px; font: inherit; cursor: pointer; }",
    "#bar button:hover, #bar select:hover { background: #3a3e4a; }",
    "#bar button.primary { background: #ffd43b; border-color: #ffd43b; color: #1c1c22; font-weight: 600; }",
    "#bar button.primary:hover { background: #ffe066; }",
    "#bar input[type=color] { width: 30px; height: 30px; padding: 2px; border: 1px solid #454a57;",
    "  border-radius: 8px; background: #2c2f38; cursor: pointer; }",
    "#status { flex-basis: 100%; text-align: center; color: #9aa0ad; font-size: 12px;",
    "  min-height: 14px; margin-top: 2px; }",
    "#status.hot { color: #ffd43b; }",
    "</style>",
    '<div id="bar">',
    '  <input id="url" type="text" placeholder="Paste a link and press Enter" />',
    '  <button id="go" title="Open link">Open</button>',
    '  <select id="style" title="Animation style">',
    '    <option value="marker">Textmarker</option>',
    '    <option value="cursor">Cursor marking</option>',
    '    <option value="underline">Underline draw</option>',
    '    <option value="box">Box outline</option>',
    '    <option value="fade">Fade in</option>',
    "  </select>",
    '  <input id="color" type="color" value="#ffd43b" title="Highlight color" />',
    '  <button id="play" class="primary" title="Animate the current selection">Play</button>',
    '  <button id="clear" title="Clear highlight">Clear</button>',
    '  <div id="status">Select text on the page, pick a style, press Play</div>',
    "</div>"
  ].join("\n");

  function mount() {
    (document.body || document.documentElement).appendChild(host);
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });

  var $ = function (id) { return shadow.getElementById(id); };
  var urlInput = $("url"), styleSel = $("style"), colorIn = $("color"),
      playBtn = $("play"), clearBtn = $("clear"), statusEl = $("status");

  function setStatus(msg, hot) {
    statusEl.textContent = msg;
    statusEl.className = hot ? "hot" : "";
  }

  function navigate() {
    var v = urlInput.value.trim();
    if (!v) return;
    if (v.indexOf("://") === -1) v = "https://" + v;
    window.location.href = v;
  }
  $("go").addEventListener("click", navigate);
  urlInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") navigate();
    e.stopPropagation();
  });

  styleSel.addEventListener("change", function () {
    state.style = styleSel.value;
    if (state.range) drawFrame(1);
  });
  colorIn.addEventListener("input", function () {
    state.color = colorIn.value;
    if (state.range) drawFrame(1);
  });
  clearBtn.addEventListener("click", clearAll);
  playBtn.addEventListener("click", play);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") clearAll();
  });

  /* ---------- selection capture ---------- */

  function captureSelection() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (!state.playing) { state.range = null; state.text = ""; }
      return;
    }
    var r = sel.getRangeAt(0).cloneRange();
    var t = sel.toString();
    if (!t.trim()) return;
    state.range = r;
    state.text = t;
    setStatus(t.length + " characters selected — press Play", false);
    if (!state.playing) drawFrame(1);
  }

  var selTimer = 0;
  document.addEventListener("selectionchange", function () {
    clearTimeout(selTimer);
    selTimer = setTimeout(captureSelection, 120);
  });
  document.addEventListener("mouseup", function () {
    setTimeout(captureSelection, 10);
  });

  /* ---------- canvas overlay ---------- */

  var canvas = document.createElement("canvas");
  canvas.id = "textweave-canvas";
  var cstyle = canvas.style;
  cstyle.position = "fixed";
  cstyle.inset = "0";
  cstyle.width = "100vw";
  cstyle.height = "100vh";
  cstyle.pointerEvents = "none";
  cstyle.zIndex = "2147483646";
  (document.body || document.documentElement).appendChild(canvas);
  var ctx = canvas.getContext("2d");

  function resize() {
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state.range && !state.playing) drawFrame(1);
  }
  window.addEventListener("resize", resize);
  window.addEventListener("scroll", function () {
    if (state.range && !state.playing) drawFrame(1);
  }, { passive: true });
  resize();

  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rects() {
    if (!state.range) return [];
    var list = [];
    var cr = state.range.getClientRects();
    for (var i = 0; i < cr.length; i++) {
      var r = cr[i];
      if (r.width > 0.5 && r.height > 0.5) list.push(r);
    }
    return list;
  }

  function roundRect(x, y, w, h, rad) {
    rad = Math.min(rad, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /* progress p in [0,1] across all rects, in reading order */
  function drawFrame(p) {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    var rs = rects();
    if (!rs.length) return;
    var c = hexToRgb(state.color);
    var rgba = function (a) {
      return "rgba(" + c.r + "," + c.g + "," + c.b + "," + a + ")";
    };
    var style = state.style;
    var n = rs.length;

    if (style === "fade") {
      ctx.fillStyle = rgba(0.45 * p);
      for (var i = 0; i < n; i++) roundRect(rs[i].x - 1, rs[i].y - 1, rs[i].width + 2, rs[i].height + 2, 3), ctx.fill();
      return;
    }

    if (style === "marker" || style === "cursor") {
      var total = n;
      for (var j = 0; j < n; j++) {
        var local = Math.min(1, Math.max(0, p * total - j));
        if (local <= 0) break;
        var r = rs[j];
        var w = r.width * easeInOut(local);
        ctx.fillStyle = rgba(0.5);
        roundRect(r.x - 1, r.y - 1, Math.max(w, 2) + 2, r.height + 2, 3);
        ctx.fill();
        ctx.fillStyle = rgba(0.22);
        roundRect(r.x - 1, r.y - 1, Math.max(w * 0.7, 2) + 2, r.height + 2, 3);
        ctx.fill();
        if (style === "cursor" && local > 0 && local < 1) {
          drawCursor(r.x + w, r.y + r.height / 2);
        }
        if (style === "cursor" && j === n - 1 && local >= 1) {
          drawCursor(r.x + r.width, r.y + r.height / 2);
        }
      }
      return;
    }

    if (style === "underline") {
      ctx.strokeStyle = rgba(0.95);
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      var per = 1 / n;
      for (var k = 0; k < n; k++) {
        var lp = Math.min(1, Math.max(0, (p - k * per) / per));
        if (lp <= 0) break;
        var r2 = rs[k];
        var y = r2.y + r2.height + 2;
        ctx.beginPath();
        ctx.moveTo(r2.x, y);
        ctx.lineTo(r2.x + r2.width * easeOut(lp), y);
        ctx.stroke();
      }
      return;
    }

    if (style === "box") {
      ctx.strokeStyle = rgba(0.95);
      ctx.lineWidth = 3;
      var pad = 4;
      var per2 = 1 / n;
      for (var m = 0; m < n; m++) {
        var bp = Math.min(1, Math.max(0, (p - m * per2) / per2));
        if (bp <= 0) break;
        var r3 = rs[m];
        var x = r3.x - pad, y2 = r3.y - pad, w2 = r3.width + pad * 2, h2 = r3.height + pad * 2;
        var perim = 2 * (w2 + h2);
        var d = perim * easeInOut(bp);
        ctx.beginPath();
        var cx = x, cy = y2;
        var segs = [[w2, 0], [0, h2], [-w2, 0], [0, -h2]];
        for (var s = 0; s < 4 && d > 0; s++) {
          var len = Math.hypot(segs[s][0], segs[s][1]);
          var take = Math.min(d, len);
          ctx.lineTo(cx + segs[s][0] * (take / len), cy + segs[s][1] * (take / len));
          cx += segs[s][0] * (take / len);
          cy += segs[s][1] * (take / len);
          d -= take;
        }
        ctx.stroke();
      }
      return;
    }
  }

  function drawCursor(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(20,20,24,0.95)";
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 14);
    ctx.lineTo(4, 11);
    ctx.lineTo(7, 17);
    ctx.lineTo(9, 16);
    ctx.lineTo(6, 10);
    ctx.lineTo(10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  /* ---------- playback ---------- */

  function play() {
    if (state.playing) return;
    if (!state.range || !state.text) {
      setStatus("Select text on the page first", true);
      return;
    }
    var ms = Math.min(6000, Math.max(900, state.text.length * 45));
    state.playing = true;
    var start = performance.now();
    setStatus("Animating (" + state.style + ")…", false);
    function tick(now) {
      var p = Math.min(1, (now - start) / ms);
      drawFrame(p);
      if (p < 1) {
        state.rafId = requestAnimationFrame(tick);
      } else {
        state.playing = false;
        setStatus("Done — " + state.text.length + " characters highlighted", false);
      }
    }
    state.rafId = requestAnimationFrame(tick);
  }

  function clearAll() {
    state.playing = false;
    cancelAnimationFrame(state.rafId);
    state.range = null;
    state.text = "";
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    setStatus("Select text on the page, pick a style, press Play", false);
  }

  window.addEventListener("beforeunload", function () {
    cancelAnimationFrame(state.rafId);
  });
})();