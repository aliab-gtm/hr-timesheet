import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, addDoc, deleteDoc, doc, onSnapshot,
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
  $("employee-list").innerHTML = "";
  $("entry-employee").innerHTML = '<option value="" disabled selected>Select employee…</option>';
  for (const [id, emp] of Object.entries(employees)) {
    const li = document.createElement("li");
    li.textContent = `${emp.name} — ${emp.position}`;
    const del = document.createElement("button");
    del.textContent = "✕";
    del.className = "delete";
    del.onclick = () => {
      if (confirm(`Delete ${emp.name}? Their entries stay in the database.`))
        deleteDoc(doc(db, "employees", id));
    };
    li.appendChild(del);
    $("employee-list").appendChild(li);

    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = emp.name;
    $("entry-employee").appendChild(opt);
  }
}

$("employee-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await addDoc(collection(db, "employees"), {
      name: $("emp-name").value.trim(),
      position: $("emp-position").value.trim(),
    });
    e.target.reset();
  } catch (err) {
    alert("Cannot add employee: " + err.message);
  }
});

// ---------- entries ----------
function localISO(date, len) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, len);
}

$("entry-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const type = e.submitter.dataset.type; // 'in' | 'out'
  try {
    await addDoc(collection(db, "entries"), {
      employeeId: $("entry-employee").value,
      type,
      ts: Timestamp.fromDate(new Date($("entry-time").value)),
    });
  } catch (err) {
    alert("Cannot save entry: " + err.message);
    return;
  }
  $("entry-time").value = localISO(new Date(), 16);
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

// ---------- render ----------
const fmtTime = (ts) => ts.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDate = (ts) => ts.toDate().toLocaleDateString();

function fmtHours(ms) {
  const mins = Math.round(ms / 60000);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}

function renderTimesheet() {
  const { start, end } = getRange();
  const endIncl = new Date(end.getTime() - 1);
  $("range-label").textContent =
    `${start.toLocaleDateString()} – ${endIncl.toLocaleDateString()}`;

  // group per employee per day: hours = last check-out − first check-in
  const days = {}; // key: empId|yyyy-mm-dd
  for (const en of entries) {
    const key = en.employeeId + "|" + localISO(en.ts.toDate(), 10);
    days[key] ??= { employeeId: en.employeeId, firstIn: null, lastOut: null, date: en.ts };
    if (en.type === "in" && (!days[key].firstIn || en.ts.toMillis() < days[key].firstIn.toMillis()))
      days[key].firstIn = en.ts;
    if (en.type === "out" && (!days[key].lastOut || en.ts.toMillis() > days[key].lastOut.toMillis()))
      days[key].lastOut = en.ts;
  }

  const tbody = $("timesheet-table").querySelector("tbody");
  tbody.innerHTML = Object.keys(days).length
    ? ""
    : '<tr class="empty"><td colspan="6">No entries for this range.</td></tr>';
  const totals = {}; // empId -> ms
  for (const day of Object.values(days)) {
    const emp = employees[day.employeeId] || { name: "(deleted)", position: "" };
    let hours = "—";
    if (day.firstIn && day.lastOut && day.lastOut.toMillis() > day.firstIn.toMillis()) {
      const ms = day.lastOut.toMillis() - day.firstIn.toMillis();
      totals[day.employeeId] = (totals[day.employeeId] || 0) + ms;
      hours = fmtHours(ms);
    }
    const tr = document.createElement("tr");
    tr.innerHTML =
      `<td>${emp.name}</td><td>${emp.position}</td><td>${fmtDate(day.date)}</td>` +
      `<td>${day.firstIn ? fmtTime(day.firstIn) : "—"}</td>` +
      `<td>${day.lastOut ? fmtTime(day.lastOut) : "—"}</td><td>${hours}</td>`;
    tbody.appendChild(tr);
  }

  const totalsBody = $("totals-table").querySelector("tbody");
  totalsBody.innerHTML = "";
  for (const [empId, ms] of Object.entries(totals)) {
    const emp = employees[empId] || { name: "(deleted)", position: "" };
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${emp.name}</td><td>${emp.position}</td><td>${fmtHours(ms)}</td>`;
    totalsBody.appendChild(tr);
  }

  const raw = $("raw-entries");
  raw.innerHTML = "";
  for (const en of entries) {
    const emp = employees[en.employeeId] || { name: "(deleted)" };
    const li = document.createElement("li");
    li.textContent = `${emp.name} — ${en.type === "in" ? "Check In" : "Check Out"} — ${fmtDate(en.ts)} ${fmtTime(en.ts)}`;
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
$("filter-date").value = localISO(new Date(), 10);
$("entry-time").value = localISO(new Date(), 16);
