import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, setDoc, deleteDoc, doc, onSnapshot,
  query, where, orderBy, getDocs, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = (id) => document.getElementById(id);

let employees = {}; // id -> {name, position}
let entries = [];   // entries within current filter range

// ---------- auth ----------
onAuthStateChanged(auth, (user) => {
  $("login-screen").hidden = !!user;
  $("app-screen").hidden = !user;
  if (user) {
    watchEmployees();
    loadEntries();
  }
});

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-error").textContent = "";
  try {
    await signInWithEmailAndPassword(auth, $("login-email").value, $("login-password").value);
  } catch {
    $("login-error").textContent = "Wrong email or password.";
  }
});

$("logout-btn").addEventListener("click", () => signOut(auth));

// ---------- employees ----------
function watchEmployees() {
  onSnapshot(query(collection(db, "employees"), orderBy("name")), (snap) => {
    employees = {};
    snap.forEach((d) => (employees[d.id] = d.data()));
    renderEmployees();
    renderTimesheet();
  }, (err) => alert("Cannot load employees: " + err.message));
}

function renderEmployees() {
  $("entry-employee").innerHTML = '<option value="" disabled selected>Select employee…</option>';
  for (const [id, emp] of Object.entries(employees)) {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = `${emp.name} — ${emp.position}`;
    $("entry-employee").appendChild(opt);
  }
}

// ---------- entries ----------
function localISO(date, len) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, len);
}

$("entry-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const empId = $("entry-employee").value;
  const date = $("entry-date").value;
  const t = $("entry-time").value.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!t || +t[2] > 59 || (t[3] && (+t[1] < 1 || +t[1] > 12)) || (!t[3] && +t[1] > 23)) {
    alert('Time must look like "10:07 AM" (or 24-hour "22:07").');
    return;
  }
  let h = +t[1];
  if (t[3]) h = t[3].toLowerCase() === "pm" ? (h % 12) + 12 : h % 12;
  const time = `${String(h).padStart(2, "0")}:${t[2]}`;
  try {
    // one check-in per employee per day: same-day check-in updates the time
    await setDoc(doc(db, "entries", `${empId}_${date}`), {
      employeeId: empId,
      type: "in",
      ts: Timestamp.fromDate(new Date(`${date}T${time}`)),
      note: $("entry-note").value.trim(),
    });
  } catch (err) {
    alert("Cannot save entry: " + err.message);
    return;
  }
  setEntryNow();
  $("entry-note").value = "";
  $("filter-date").value = date; // jump the view to the day just saved
  loadEntries();
});

// ---------- filters ----------
function getRange() {
  const mode = $("filter-mode").value;
  const d = new Date($("filter-date").value + "T00:00");
  let start, end;
  if (mode === "daily") {
    start = d;
    end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  } else if (mode === "weekly") {
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    start = monday;
    end = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  } else {
    start = new Date(d.getFullYear(), d.getMonth(), 1);
    end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  return { start, end };
}

async function loadEntries() {
  const { start, end } = getRange();
  try {
    const snap = await getDocs(query(
      collection(db, "entries"),
      where("ts", ">=", Timestamp.fromDate(start)),
      where("ts", "<", Timestamp.fromDate(end)),
      orderBy("ts")
    ));
    entries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    alert("Cannot load entries: " + err.message);
    return;
  }
  renderTimesheet();
}

$("filter-mode").addEventListener("change", loadEntries);
$("filter-date").addEventListener("change", loadEntries);

function shiftFilter(dir) {
  const mode = $("filter-mode").value;
  const d = new Date($("filter-date").value + "T00:00");
  if (mode === "daily") d.setDate(d.getDate() + dir);
  else if (mode === "weekly") d.setDate(d.getDate() + 7 * dir);
  else { d.setDate(1); d.setMonth(d.getMonth() + dir); }
  $("filter-date").value = localISO(d, 10);
  loadEntries();
}
$("prev-btn").addEventListener("click", () => shiftFilter(-1));
$("next-btn").addEventListener("click", () => shiftFilter(1));
$("today-btn").addEventListener("click", () => {
  $("filter-date").value = localISO(new Date(), 10);
  loadEntries();
});

// ---------- render ----------
const fmtTime = (ts) => ts.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDate = (ts) => ts.toDate().toLocaleDateString();
const esc = (s) => (s || "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function renderTimesheet() {
  const { start, end } = getRange();
  const endIncl = new Date(end.getTime() - 1);
  $("range-label").textContent =
    `${start.toLocaleDateString()} – ${endIncl.toLocaleDateString()}`;

  // group per employee per day: first check-in of the day
  const days = {}; // key: empId|yyyy-mm-dd
  for (const en of entries) {
    if (en.type !== "in") continue;
    const dayKey = localISO(en.ts.toDate(), 10);
    const key = en.employeeId + "|" + dayKey;
    // the canonical one-per-day doc always wins over stale pre-update duplicates
    const canonical = en.id === `${en.employeeId}_${dayKey}`;
    if (!days[key] || canonical ||
        (!days[key].canonical && en.ts.toMillis() < days[key].firstIn.toMillis()))
      days[key] = { employeeId: en.employeeId, firstIn: en.ts, date: en.ts, note: en.note, canonical };
  }

  const tbody = $("timesheet-table").querySelector("tbody");
  tbody.innerHTML = Object.keys(days).length
    ? ""
    : '<tr class="empty"><td colspan="5">No entries for this range.</td></tr>';
  const totals = {}; // empId -> days present
  for (const day of Object.values(days)) {
    const emp = employees[day.employeeId] || { name: "(deleted)", position: "" };
    totals[day.employeeId] = (totals[day.employeeId] || 0) + 1;
    const tr = document.createElement("tr");
    tr.innerHTML =
      `<td>${esc(emp.name)}</td><td>${esc(emp.position)}</td><td>${fmtDate(day.date)}</td>` +
      `<td>${esc(day.note) || "—"}</td><td>${fmtTime(day.firstIn)}</td>`;
    tbody.appendChild(tr);
  }

  const totalsBody = $("totals-table").querySelector("tbody");
  totalsBody.innerHTML = "";
  for (const [empId, count] of Object.entries(totals)) {
    const emp = employees[empId] || { name: "(deleted)", position: "" };
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${esc(emp.name)}</td><td>${esc(emp.position)}</td><td>${count}</td>`;
    totalsBody.appendChild(tr);
  }

  const raw = $("raw-entries");
  raw.innerHTML = "";
  for (const en of entries) {
    if (en.type !== "in") continue;
    const emp = employees[en.employeeId] || { name: "(deleted)" };
    const li = document.createElement("li");
    li.textContent = `${emp.name} — Check In — ${fmtDate(en.ts)} ${fmtTime(en.ts)}` +
      (en.note ? ` — ${en.note}` : "");
    const del = document.createElement("button");
    del.textContent = "✕";
    del.className = "delete";
    del.onclick = async () => {
      await deleteDoc(doc(db, "entries", en.id));
      loadEntries();
    };
    li.appendChild(del);
    raw.appendChild(li);
  }
}

// ---------- pickers ----------
// clicking anywhere on a date field opens its calendar (not just the icon)
for (const id of ["entry-date", "filter-date"]) {
  $(id).addEventListener("click", () => { try { $(id).showPicker(); } catch {} });
}

// ---------- export ----------
$("export-btn").addEventListener("click", () => {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text("Timesheet Tracker", 14, 16);
  doc.setFontSize(10);
  doc.text($("range-label").textContent, 14, 23);
  doc.autoTable({ html: "#timesheet-table", startY: 28 });
  doc.setFontSize(12);
  doc.text("Totals", 14, doc.lastAutoTable.finalY + 10);
  doc.autoTable({ html: "#totals-table", startY: doc.lastAutoTable.finalY + 13 });
  doc.save(`timesheet-${$("filter-mode").value}-${$("filter-date").value}.pdf`);
});

// ---------- init ----------
const fmt12 = (h, m) =>
  `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;

$("time-options").innerHTML = Array.from({ length: (24 * 60) / 15 }, (_, i) =>
  `<option value="${fmt12(Math.floor((i * 15) / 60), (i * 15) % 60)}">`
).join("");

function setEntryNow() {
  const now = new Date();
  $("entry-date").value = localISO(now, 10);
  $("entry-time").value = fmt12(now.getHours(), now.getMinutes());
}
$("filter-date").value = localISO(new Date(), 10);
setEntryNow();
