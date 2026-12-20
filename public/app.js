const list = document.getElementById("jobs");
const search = document.getElementById("search");
const savedList = document.getElementById("saved");
const savedCount = document.getElementById("saved-count");
const savedEmpty = document.getElementById("saved-empty");
const status = document.getElementById("status");

let jobs = [];
let saved = [];
let searchRun = 0;

function describe(job) {
  const pay = typeof job.stipend === "number" ? `Rs ${job.stipend.toLocaleString("en-IN")} a month` : "Stipend not listed";
  return `${job.title} at ${job.company}, ${job.location}. ${pay}.`;
}

function item(job, button) {
  const li = document.createElement("li");
  const text = document.createElement("span");
  text.textContent = describe(job);
  li.append(text, button);
  return li;
}

function button(label, action, id, pressed) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.dataset.action = action;
  b.dataset.id = id;
  if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed));
  return b;
}

function render() {
  const savedIds = new Set(saved.map((j) => j.id));
  list.replaceChildren(
    ...jobs.map((job) => {
      const on = savedIds.has(job.id);
      return item(job, button(on ? "Saved" : "Save", "toggle", job.id, on));
    }),
  );
  savedList.replaceChildren(...saved.map((job) => item(job, button("Remove", "remove", job.id))));
  savedCount.textContent = saved.length;
  savedEmpty.hidden = saved.length > 0;
}

async function request(method, path) {
  const res = await fetch(path, { method });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

async function show(query = "") {
  const run = ++searchRun;
  const result = await request("GET", `/api/jobs?q=${encodeURIComponent(query)}`);
  if (run !== searchRun) return; // a newer search has started; drop this older answer
  jobs = result;
  render();
}

async function loadSaved() {
  saved = await request("GET", "/api/saved");
  render();
}

function report(err) {
  status.textContent = err ? `Something went wrong: ${err.message}` : "";
}

document.addEventListener("click", async (event) => {
  const b = event.target.closest("button[data-action]");
  if (!b) return;
  const { id, action } = b.dataset;
  const remove = action === "remove" || b.getAttribute("aria-pressed") === "true";
  b.disabled = true;
  try {
    await request(remove ? "DELETE" : "PUT", `/api/saved/${encodeURIComponent(id)}`);
    await loadSaved();
    report(null);
  } catch (err) {
    report(err);
    b.disabled = false;
  }
});

search.addEventListener("input", () => show(search.value).catch(report));
Promise.all([show(), loadSaved()]).catch(report);
