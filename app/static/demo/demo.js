// Demo mode for Spendly. Loaded only on /demo.
// It replaces the page's data requests with a small fake backend that lives inside this browser tab:
// sample data, nothing is sent to the server, nothing is saved, and a refresh starts again.
(function () {
  var realFetch = window.fetch.bind(window);
  var pad = function (n) { return String(n).padStart(2, "0"); };
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var monthKey = function (y, m) { return y + "-" + pad(m); };            // m is 1-12
  var thisMonth = monthKey(today.getFullYear(), today.getMonth() + 1);
  var lastDay = function (y, m) { return new Date(y, m, 0).getDate(); };

  function normalize(v) { return String(v == null ? "" : v).split(/\s+/).filter(Boolean).join(" ").toLowerCase(); }
  function isDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split("-").map(Number), d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }
  function monthsBetween(start, end) {                                      // "YYYY-MM" .. "YYYY-MM"
    var out = [], y = +start.slice(0, 4), m = +start.slice(5, 7), ey = +end.slice(0, 4), em = +end.slice(5, 7);
    while (y < ey || (y === ey && m <= em)) { out.push([y, m]); if (++m > 12) { m = 1; y++; } }
    return out;
  }

  // ---------- the fake database ----------
  var db = { nextId: 1, expenses: [], budgets: {}, catBudgets: {}, recurring: [], log: {}, nextRid: 1 };

  function addExpense(amount, category, note, date) {
    var e = { id: db.nextId++, date: date, category: category, amount: amount, note: note || "" };
    db.expenses.push(e);
    return e;
  }

  function applyRecurring() {
    var created = 0;
    db.recurring.forEach(function (r) {
      monthsBetween(r.start_month, thisMonth).forEach(function (ym) {
        var key = r.id + "|" + ym[0] + "-" + pad(ym[1]);
        var day = Math.min(r.day, lastDay(ym[0], ym[1]));
        if (db.log[key] || new Date(ym[0], ym[1] - 1, day) > today) return;
        db.log[key] = true;
        addExpense(r.amount, r.category, r.note || "Recurring", ym[0] + "-" + pad(ym[1]) + "-" + pad(day));
        created++;
      });
    });
    return created;
  }

  (function seed() {
    var pm = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    var prev = monthKey(pm.getFullYear(), pm.getMonth() + 1);
    db.budgets[prev] = 45000;
    [["food", 5000], ["travel", 3000], ["shopping", 5000], ["groceries", 8000]].forEach(function (c) {
      db.catBudgets[c[0]] = {};
      db.catBudgets[c[0]][prev] = c[1];
    });
    db.recurring.push({ id: db.nextRid++, amount: 15000, category: "rent", note: "Flat rent", day: 1, start_month: prev });
    db.recurring.push({ id: db.nextRid++, amount: 799, category: "bills", note: "Wi-Fi", day: 3, start_month: prev });
    var sample = [
      [2, "food", 420, "Breakfast with friends"], [4, "groceries", 1850, "Weekly vegetables"], [6, "travel", 640, "Cab to office"],
      [8, "food", 980, "Dinner out"], [9, "shopping", 3200, "Shoes"], [11, "groceries", 1420, "Monthly kirana"],
      [13, "food", 1650, "Birthday cake and snacks"], [15, "travel", 1200, "Train tickets"], [17, "shopping", 2800, "Headphones"],
      [19, "food", 560, "Lunch"], [21, "groceries", 930, "Fruits and milk"], [23, "bills", 450, "Mobile recharge"],
      [25, "food", 780, "Pizza night"], [27, "travel", 380, "Metro card"], [28, "shopping", 1100, "Books"]
    ];
    sample.forEach(function (s) {
      addExpense(s[2], s[1], s[3], prev + "-" + pad(s[0]));
      if (s[0] <= today.getDate()) addExpense(Math.round(s[2] * 0.9), s[1], s[3], thisMonth + "-" + pad(s[0]));
    });
    applyRecurring();
  })();

  // ---------- helpers that mirror the real server ----------
  function inMonth(month) {
    return db.expenses.filter(function (e) { return !month || e.date.slice(0, 7) === month; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id; });
  }
  function summary(month) {
    var by = {};
    inMonth(month).forEach(function (e) { by[e.category] = (by[e.category] || 0) + e.amount; });
    var rows = Object.keys(by).map(function (c) { return { category: c, total: by[c] }; })
      .sort(function (a, b) { return b.total - a.total; });
    return { month: month || null, total: rows.reduce(function (s, r) { return s + r.total; }, 0), by_category: rows };
  }
  function budgetFor(month) {
    var best = null;
    Object.keys(db.budgets).forEach(function (k) { if (k <= month && (best === null || k > best)) best = k; });
    return best === null ? 0 : db.budgets[best];
  }
  function catBudgetsFor(month) {
    var out = [];
    Object.keys(db.catBudgets).sort().forEach(function (cat) {
      var best = null;
      Object.keys(db.catBudgets[cat]).forEach(function (k) { if (k <= month && (best === null || k > best)) best = k; });
      if (best !== null && db.catBudgets[cat][best] > 0) out.push({ category: cat, amount: db.catBudgets[cat][best] });
    });
    return out;
  }
  var bad = function (status, detail) { return { status: status, body: { detail: detail } }; };
  var okay = function (body, status) { return { status: status || 200, body: body }; };
  var money = function (v) { return typeof v === "number" && isFinite(v); };

  // ---------- the routes the page uses ----------
  function route(method, path, query, body) {
    var m;
    if (path === "/expenses" && method === "GET") return okay(inMonth(query.get("month")));
    if (path === "/summary" && method === "GET") return okay(summary(query.get("month")));
    if (path === "/expenses" && method === "POST") {
      var cat = normalize(body.category), date = body.date || (thisMonth + "-" + pad(today.getDate()));
      if (!money(body.amount) || body.amount <= 0) return bad(422, "Amount must be greater than 0");
      if (!cat) return bad(400, "Category is required");
      if (!isDate(date)) return bad(422, "Invalid date");
      return okay(addExpense(body.amount, cat, body.note, date), 201);
    }
    if ((m = path.match(/^\/expenses\/(\d+)$/))) {
      var e = db.expenses.filter(function (x) { return x.id === +m[1]; })[0];
      if (!e) return bad(404, "Expense not found");
      if (method === "DELETE") { db.expenses = db.expenses.filter(function (x) { return x !== e; }); return okay({ detail: "Deleted" }); }
      if (method === "PUT") {
        var keys = ["amount", "category", "note", "date"].filter(function (k) { return body[k] != null; });
        if (!keys.length) return bad(400, "Nothing to update");
        if (body.amount != null && (!money(body.amount) || body.amount <= 0)) return bad(422, "Amount must be greater than 0");
        if (body.category != null && !normalize(body.category)) return bad(400, "Category is required");
        if (body.date != null && !isDate(body.date)) return bad(422, "Invalid date");
        if (body.amount != null) e.amount = body.amount;
        if (body.category != null) e.category = normalize(body.category);
        if (body.note != null) e.note = body.note;
        if (body.date != null) e.date = body.date;
        return okay(e);
      }
    }
    if (path === "/budget" && method === "GET") return okay({ month: query.get("month"), amount: budgetFor(query.get("month")) });
    if (path === "/budget" && method === "PUT") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month || "") || !money(body.amount) || body.amount < 0) return bad(422, "Invalid budget");
      db.budgets[body.month] = body.amount;
      return okay({ month: body.month, amount: body.amount });
    }
    if (path === "/category-budgets" && method === "GET") return okay({ month: query.get("month"), budgets: catBudgetsFor(query.get("month")) });
    if (path === "/category-budgets" && method === "PUT") {
      var c = normalize(body.category);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month || "") || !money(body.amount) || body.amount < 0) return bad(422, "Invalid budget");
      if (!c) return bad(400, "Category is required");
      db.catBudgets[c] = db.catBudgets[c] || {};
      db.catBudgets[c][body.month] = body.amount;
      return okay({ month: body.month, budgets: catBudgetsFor(body.month) });
    }
    if (path === "/recurring" && method === "GET") return okay(db.recurring);
    if (path === "/recurring" && method === "POST") {
      var rc = normalize(body.category), start = body.start_month || thisMonth;
      if (!money(body.amount) || body.amount <= 0) return bad(422, "Amount must be greater than 0");
      if (!rc) return bad(400, "Category is required");
      if (!(body.day >= 1 && body.day <= 31)) return bad(422, "Day must be between 1 and 31");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) return bad(422, "Invalid start month");
      if (monthsBetween(start, thisMonth).length > 120) return bad(400, "Start month is too far back (max 10 years)");
      var r = { id: db.nextRid++, amount: body.amount, category: rc, note: body.note || "", day: body.day, start_month: start };
      db.recurring.push(r);
      return okay(Object.assign({}, r, { created: applyRecurring() }), 201);
    }
    if (path === "/recurring/apply" && method === "POST") return okay({ created: applyRecurring() });
    if ((m = path.match(/^\/recurring\/(\d+)$/)) && method === "DELETE") {
      var before = db.recurring.length;
      db.recurring = db.recurring.filter(function (x) { return x.id !== +m[1]; });
      return db.recurring.length === before ? bad(404, "Recurring expense not found") : okay({ detail: "Stopped. Past expenses were kept." });
    }
    if (path === "/import") return bad(400, "Import is turned off in the demo.");
    if (path === "/api/logout") return okay({ detail: "Logged out" });
    return null;
  }

  window.fetch = function (input, options) {
    var url = new URL(typeof input === "string" ? input : input.url, location.origin);
    var method = String((options && options.method) || "GET").toUpperCase();
    var body = {};
    if (options && typeof options.body === "string" && options.body) { try { body = JSON.parse(options.body); } catch (e) { body = {}; } }
    var result = url.origin === location.origin ? route(method, url.pathname, url.searchParams, body) : null;
    if (!result) return realFetch(input, options);
    return Promise.resolve(new Response(JSON.stringify(result.body), { status: result.status, headers: { "Content-Type": "application/json" } }));
  };

  // ---------- small changes to the page ----------
  document.addEventListener("DOMContentLoaded", function () {
    var bar = document.createElement("div");
    bar.id = "demoBanner";
    bar.setAttribute("role", "note");
    bar.style.cssText = "background:#101a2b;color:#fff;text-align:center;padding:9px 16px;font:500 14px/1.4 Inter,system-ui,sans-serif";
    bar.appendChild(document.createTextNode("Demo mode: sample data only. Nothing you do here is saved. "));
    var link = document.createElement("a");
    link.href = "/login";
    link.textContent = "Log in";
    link.style.cssText = "color:#8fd0ff;font-weight:600";
    bar.appendChild(link);
    document.body.insertBefore(bar, document.body.firstChild);

    var set = function (id, fn) { var el = document.getElementById(id); if (el) fn(el); };
    set("meName", function (el) { el.textContent = "Guest"; });
    set("avatar", function (el) { el.style.backgroundImage = ""; el.textContent = "G"; });
    set("meBtn", function (el) { el.onclick = null; el.style.cursor = "default"; el.title = "Demo visitor"; });
    set("logoutBtn", function (el) { el.textContent = "Exit demo"; });
    // the owner's contact details are not shown to people who are not logged in
    ["fEmailBox", "fPhoneBox", "sMail"].forEach(function (id) { set(id, function (el) { el.style.display = "none"; }); });
    set("exportLink", function (el) {
      el.addEventListener("click", function (ev) {
        ev.preventDefault();
        set("importMsg", function (m) { m.style.color = ""; m.textContent = "Export is turned off in the demo."; });
      });
    });
  });
})();