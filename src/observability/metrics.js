// @ts-check
// Counters, gauges and histograms, written out in the Prometheus text format.

/** @param {Record<string, string | number>} labels */
const key = (labels) =>
  Object.keys(labels)
    .sort()
    .map((k) => `${k}="${String(labels[k]).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`)
    .join(",");

export class Registry {
  constructor() {
    /** @type {Map<string, Counter | Gauge | Histogram>} */
    this.metrics = new Map();
  }
  /** @param {string} name @param {string} help */
  counter(name, help) {
    return this.#add(new Counter(name, help));
  }
  /** @param {string} name @param {string} help @param {() => number} [collect] */
  gauge(name, help, collect) {
    return this.#add(new Gauge(name, help, collect));
  }
  /** @param {string} name @param {string} help @param {number[]} buckets */
  histogram(name, help, buckets = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5]) {
    return this.#add(new Histogram(name, help, buckets));
  }
  render() {
    return [...this.metrics.values()].map((m) => m.render()).join("");
  }
  /** @template {Counter | Gauge | Histogram} M @param {M} m @returns {M} */
  #add(m) {
    if (this.metrics.has(m.name)) throw new Error(`Metric ${m.name} already exists`);
    this.metrics.set(m.name, m);
    return m;
  }
}

class Counter {
  /** @param {string} name @param {string} help */
  constructor(name, help) {
    this.name = name;
    this.help = help;
    /** @type {Map<string, number>} */
    this.values = new Map();
  }
  /** @param {Record<string, string | number>} [labels] @param {number} [by] */
  inc(labels = {}, by = 1) {
    const k = key(labels);
    this.values.set(k, (this.values.get(k) ?? 0) + by);
  }
  /** @param {Record<string, string | number>} [labels] */
  get(labels = {}) {
    return this.values.get(key(labels)) ?? 0;
  }
  render() {
    const lines = [...this.values].map(([k, v]) => `${this.name}${k ? `{${k}}` : ""} ${v}`);
    return `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} counter\n${lines.join("\n")}${lines.length ? "\n" : ""}`;
  }
}

class Gauge {
  /** @param {string} name @param {string} help @param {() => number} [collect] */
  constructor(name, help, collect) {
    this.name = name;
    this.help = help;
    this.collect = collect;
    this.value = 0;
  }
  /** @param {number} v */
  set(v) {
    this.value = v;
  }
  /** @param {number} [by] */
  inc(by = 1) {
    this.value += by;
  }
  /** @param {number} [by] */
  dec(by = 1) {
    this.value -= by;
  }
  get() {
    return this.collect ? this.collect() : this.value;
  }
  render() {
    return `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} gauge\n${this.name} ${this.get()}\n`;
  }
}

class Histogram {
  /** @param {string} name @param {string} help @param {number[]} buckets */
  constructor(name, help, buckets) {
    this.name = name;
    this.help = help;
    this.buckets = [...buckets].sort((a, b) => a - b);
    /** @type {Map<string, { counts: number[], sum: number, count: number, labels: Record<string, string | number> }>} */
    this.series = new Map();
  }
  /** @param {number} value @param {Record<string, string | number>} [labels] */
  observe(value, labels = {}) {
    const k = key(labels);
    let s = this.series.get(k);
    if (!s) this.series.set(k, (s = { counts: this.buckets.map(() => 0), sum: 0, count: 0, labels }));
    this.buckets.forEach((b, i) => {
      if (value <= b) s.counts[i] += 1;
    });
    s.sum += value;
    s.count += 1;
  }
  /** Start a timer; call the result to record the seconds taken. @param {Record<string, string | number>} [labels] */
  startTimer(labels = {}) {
    const start = process.hrtime.bigint();
    return (/** @type {Record<string, string | number>} */ more = {}) => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      this.observe(seconds, { ...labels, ...more });
      return seconds;
    };
  }
  render() {
    let out = `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} histogram\n`;
    for (const s of this.series.values()) {
      const base = key(s.labels);
      const join = (/** @type {string} */ extra) => `{${[base, extra].filter(Boolean).join(",")}}`;
      this.buckets.forEach((b, i) => (out += `${this.name}_bucket${join(`le="${b}"`)} ${s.counts[i]}\n`));
      out += `${this.name}_bucket${join('le="+Inf"')} ${s.count}\n`;
      out += `${this.name}_sum${base ? `{${base}}` : ""} ${s.sum}\n`;
      out += `${this.name}_count${base ? `{${base}}` : ""} ${s.count}\n`;
    }
    return out;
  }
}

/** The app's metrics, in one place. */
export function createAppMetrics() {
  const registry = new Registry();
  return {
    registry,
    httpRequests: registry.counter("http_requests_total", "HTTP requests by route, method and status"),
    httpDuration: registry.histogram("http_request_duration_seconds", "HTTP request time in seconds"),
    appendDuration: registry.histogram("eventstore_append_duration_seconds", "Time to append and fsync a commit"),
    eventsTotal: registry.counter("eventstore_events_total", "Events appended, by type"),
    sseClients: registry.gauge("sse_clients", "Open Server-Sent Events streams"),
    rateLimited: registry.counter("rate_limited_total", "Requests refused by the rate limiter"),
    /** @type {ReturnType<Registry["gauge"]> | null} */
    savedJobs: null,
  };
}
