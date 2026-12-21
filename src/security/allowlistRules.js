/**
 * @file Pure allow list rules. No I/O, so the Node code and the Worker share them.
 */

const lower = (value) => String(value ?? '').trim().toLowerCase();

/** @param {string[]} list */
function has(list, value) {
  return Array.isArray(list) && list.some((item) => lower(item) === lower(value));
}

export function isRepoAllowed(allow, repo) {
  return typeof repo === 'string' && repo.length > 0 && has(allow?.repos, repo);
}

export function isLabelAllowed(allow, label) {
  return typeof label === 'string' && label.length > 0 && has(allow?.labels, label);
}

export function isSenderAllowed(allow, login) {
  return typeof login === 'string' && login.length > 0 && has(allow?.senders, login);
}

export function isTargetAllowed(allow, target) {
  if (typeof target !== 'string' || target.length === 0) return false;
  const value = lower(target).replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return (allow?.targets ?? []).some((item) => value === lower(item) || value.startsWith(`${lower(item)}/`));
}

/** @param {string[]} labels */
export function taskLabelFrom(allow) {
  return allow?.labels?.[0] ?? 'titan-task';
}

export function selfImproveLabelFrom(allow) {
  return allow?.labels?.[1] ?? 'titan-self-improve';
}

export function ignoredLabelFrom(allow) {
  return allow?.labels?.[2] ?? 'titan-ignored';
}

/** @param {object} issue */
export function issueLabelNames(issue) {
  return (issue?.labels ?? []).map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean);
}

/** @param {object} issue */
export function issueRepoFrom(issue) {
  const raw = typeof issue?.repository_url === 'string' ? issue.repository_url : issue?.html_url;
  if (typeof raw !== 'string') return null;
  const repoUrl = raw.match(/\/repos\/([^/?#]+)\/([^/?#]+)/);
  if (repoUrl) return `${repoUrl[1]}/${repoUrl[2]}`;
  const webUrl = raw.match(/^https?:\/\/[^/]+\/([^/?#]+)\/([^/?#]+)/);
  if (webUrl) return `${webUrl[1]}/${webUrl[2]}`;
  return null;
}

export default {
  isRepoAllowed,
  isLabelAllowed,
  isSenderAllowed,
  isTargetAllowed,
  taskLabelFrom,
  selfImproveLabelFrom,
  ignoredLabelFrom,
  issueLabelNames,
  issueRepoFrom,
};
