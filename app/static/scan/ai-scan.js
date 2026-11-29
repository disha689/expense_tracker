// Spendly: reads a bill photo with AI when the server has it set up.
// It sits in front of the page's free scanner and hands over to it whenever the AI is not available or fails.
(function () {
  var input = document.getElementById("bill");
  var free = input && input.onchange;
  if (!input || !free) return;

  var enabled = false;
  fetch("/scan-status").then(function (r) { return r.ok ? r.json() : { ai: false }; })
    .then(function (s) { enabled = !!s.ai; }).catch(function () { enabled = false; });

  function say(text) { var el = document.getElementById("scanText"); if (el) el.textContent = text; }
  function preview(file) {
    var img = document.getElementById("billThumb"), ph = document.getElementById("thumbPh");
    if (img) { img.src = URL.createObjectURL(file); img.hidden = false; }
    if (ph) ph.hidden = true;
  }

  // a phone photo can be 5 MB or more: shrink it to a normal JPEG first (the bill stays readable)
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error("no blob")); }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
      img.src = url;
    });
  }

  function fill(d) {
    document.getElementById("amount").value = d.amount;
    if (d.date) document.getElementById("date").value = d.date;
    document.getElementById("category").value = d.category || "other";
    document.getElementById("note").value = d.merchant || d.note || "Bill scan";
    var shown = Number(d.amount).toLocaleString("en-IN", { maximumFractionDigits: 2 });
    say("AI read your bill: total " + shown + (d.date ? " on " + d.date : ", date not found") +
        (d.merchant ? " at " + d.merchant : "") + '. Please check the details and press "Add expense".');
  }

  // the free scanner, then always empty the file box, so the same photo can be chosen again if it did not work
  async function useFreeScanner(event) {
    try { return await free.call(input, event); } finally { input.value = ""; }
  }

  input.onchange = async function (event) {
    var file = input.files && input.files[0];
    if (!file || !enabled) return useFreeScanner(event);
    preview(file);
    say("Reading your bill with AI...");
    try {
      var blob = await shrink(file);
      var res = await fetch("/scan-bill", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob });
      if (res.ok) {
        fill(await res.json());
        input.value = "";
        return;
      }
      var info = await res.json().catch(function () { return {}; });
      if (res.status === 422) { say((info.detail || "I could not read this bill.") + " Trying the free scanner..."); }
      else if (res.status === 429) { say(info.detail || "Daily AI limit reached. Using the free scanner..."); }
    } catch (e) { /* any problem: use the free scanner */ }
    return useFreeScanner(event);   // the file is still selected, so the free scanner can read it
  };
})();
