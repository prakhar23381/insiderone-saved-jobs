// Reading and filtering the jobs. Pure functions, so they are easy to test.
import { readFile } from "node:fs/promises";

/** @typedef {{ id: string, title: string, company: string, location: string, stipend?: number | null }} Job */

/** @param {string | URL} [path] @returns {Promise<Job[]>} */
export async function loadJobs(path = new URL("../jobs.json", import.meta.url)) {
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw);
}

/** Jobs whose title, company or location contains the search words. @param {Job[]} jobs @param {unknown} query */
export function searchJobs(jobs, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return jobs;
  return jobs.filter((j) => [j.title, j.company, j.location].some((f) => String(f).toLowerCase().includes(q)));
}

/** @param {Job[]} jobs @param {string} id */
export function findJob(jobs, id) {
  return jobs.find((j) => j.id === id) ?? null;
}
