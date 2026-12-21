/**
 * @file Default-off switches for every path that can act outside this repo.
 *
 * A switch is on only when the environment value is "1" or "true". A missing
 * value, an empty value or any other value keeps the path off. GitHub Actions
 * paths read repository variables with the same names.
 */

/** @type {Record<string, string>} */
export const WRITE_SWITCHES = Object.freeze({
  pulseWrites: 'TITAN_ENABLE_PULSE_WRITES',
  judgeComment: 'TITAN_ENABLE_JUDGE_COMMENT',
  deploy: 'TITAN_ENABLE_DEPLOY',
  workerDispatch: 'TITAN_ENABLE_WORKER_DISPATCH',
  workerMirror: 'TITAN_ENABLE_WORKER_MIRROR',
  notify: 'TITAN_ENABLE_NOTIFY',
});

/**
 * @param {Record<string, string|undefined>} env
 * @param {string} name Switch name or environment variable name.
 * @returns {boolean}
 */
export function isSwitchOn(env, name) {
  const key = WRITE_SWITCHES[name] ?? name;
  const raw = env?.[key];
  if (typeof raw !== 'string') return false;
  const value = raw.trim().toLowerCase();
  return value === '1' || value === 'true';
}

export default { WRITE_SWITCHES, isSwitchOn };
