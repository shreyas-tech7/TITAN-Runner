/**
 * @file Worker reader for config/allow.json. One list for repos, labels and senders.
 */
import allow from '../../../config/allow.json' with { type: 'json' };
import { isRepoAllowed, isLabelAllowed, issueLabelNames, taskLabelFrom } from '../../../src/security/allowlistRules.js';

export const WORKER_ALLOW = allow;
export const TASK_LABEL = taskLabelFrom(allow);

export function workerRepo(env) {
  const owner = String(env?.GITHUB_OWNER ?? '').trim();
  const repo = String(env?.GITHUB_REPO ?? '').trim();
  if (!owner || !repo) return '';
  return `${owner}/${repo}`;
}

export function isAllowedWorkerRepo(env) {
  const repo = workerRepo(env);
  return repo.length > 0 && isRepoAllowed(allow, repo);
}

export function isAllowedIssue(issue, env) {
  if (!isAllowedWorkerRepo(env)) return false;
  const login = typeof issue?.user?.login === 'string' ? issue.user.login.toLowerCase() : '';
  const owner = String(env?.GITHUB_OWNER ?? '').trim().toLowerCase();
  if (!login || issue?.user?.type === 'Bot' || login !== owner) return false;
  if (!allow.senders.some((sender) => sender.toLowerCase() === login)) return false;
  return issueLabelNames(issue).some((name) => isLabelAllowed(allow, name));
}

export default { WORKER_ALLOW, TASK_LABEL, workerRepo, isAllowedWorkerRepo, isAllowedIssue };
