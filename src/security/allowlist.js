/**
 * @file Reader for config/allow.json, the one list of what TITAN may touch.
 *
 * The list holds repos, labels, senders and targets. Code reads this file. A
 * target that is not on the list is refused with one log line.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorizeActor } from './authorization.js';
import {
  isRepoAllowed,
  isLabelAllowed,
  isSenderAllowed,
  isTargetAllowed,
  taskLabelFrom,
  selfImproveLabelFrom,
  ignoredLabelFrom,
  issueLabelNames,
  issueRepoFrom,
} from './allowlistRules.js';

export const ALLOW_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../config/allow.json');

function textList(value, name) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new Error(`config/allow.json: ${name} must be a list of non-empty strings`);
  }
  return Object.freeze(value.map((item) => item.trim()));
}

/** @param {string} [path] */
export function loadAllowList(path = ALLOW_PATH) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  return Object.freeze({
    repos: textList(raw.repos, 'repos'),
    labels: textList(raw.labels, 'labels'),
    senders: textList(raw.senders, 'senders'),
    targets: textList(raw.targets, 'targets'),
  });
}

export const ALLOW_LIST = loadAllowList();

const CHECKS = {
  repo: isRepoAllowed,
  label: isLabelAllowed,
  sender: isSenderAllowed,
  target: isTargetAllowed,
};

/**
 * Check a target against the allow list. A refused target gets one log line.
 * @param {'repo'|'label'|'sender'|'target'} kind
 * @param {string} value
 * @param {object} [allow]
 * @param {{ warn?: Function }} [log]
 * @returns {boolean}
 */
export function guardTarget(kind, value, allow = ALLOW_LIST, log = console) {
  const check = CHECKS[kind];
  if (!check) throw new Error(`unknown allow list kind: ${kind}`);
  if (check(allow, value)) return true;
  log?.warn?.(`allowlist refused ${kind} not on the list: ${String(value ?? '').slice(0, 120)}`);
  return false;
}

/**
 * Strict issue task check: author is the owner account, the label is on the
 * allow list, and the issue repo is on the allow list when the payload names it.
 * @returns {{ ok: boolean, reason: string, login: string|null }}
 */
export function authorizeIssueTask(issue, authz, allow = ALLOW_LIST) {
  const names = issueLabelNames(issue);
  if (!names.some((name) => isLabelAllowed(allow, name))) {
    return { ok: false, reason: 'label is not on the allow list', login: null };
  }
  const login = typeof issue?.user?.login === 'string' ? issue.user.login.toLowerCase() : null;
  const owner = typeof authz?.repoOwner === 'string' ? authz.repoOwner.toLowerCase() : null;
  if (!login || !owner || login !== owner || !isSenderAllowed(allow, login)) {
    return { ok: false, reason: 'author is not the owner account on the allow list', login };
  }
  return authorizeActor(issue, { allowlist: [], repoOwner: owner, trustAssociations: false });
}

export {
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

export default {
  ALLOW_PATH,
  ALLOW_LIST,
  loadAllowList,
  guardTarget,
  authorizeIssueTask,
  isRepoAllowed,
  isLabelAllowed,
  isSenderAllowed,
  isTargetAllowed,
};
