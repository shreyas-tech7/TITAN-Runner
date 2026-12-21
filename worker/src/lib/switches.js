/**
 * @file Default-off switches for Worker paths that can write, dispatch or send.
 * A switch is on only when the Worker variable is "1" or "true".
 */
export function switchOn(env, name) {
  const raw = env?.[name];
  if (typeof raw !== 'string') return false;
  const value = raw.trim().toLowerCase();
  return value === '1' || value === 'true';
}

export default { switchOn };
