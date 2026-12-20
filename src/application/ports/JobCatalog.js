// @ts-check
// Port: the jobs that can be saved.

/**
 * @typedef {{ id: string, title: string, company: string, location: string, stipend?: number }} Job
 * @typedef {object} JobCatalog
 * @property {() => Promise<void>} load
 * @property {(id: string) => boolean} has
 * @property {(id: string) => Job | null} get
 * @property {() => Job[]} all
 * @property {() => string} revision  Changes whenever the jobs change (used in ETags).
 * @property {() => void} close
 */
export {};
