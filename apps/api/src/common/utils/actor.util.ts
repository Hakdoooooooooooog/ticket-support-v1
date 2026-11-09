/**
 * Resolves the system actor email used for automated actions, SLA sweepers, and delivery retries.
 * Configurable via SYSTEM_ACTOR_EMAIL or ACTOR_EMAIL environment variables.
 */
export function getSystemActorEmail(): string {
  return (
    process.env.SYSTEM_ACTOR_EMAIL?.trim() ||
    process.env.ACTOR_EMAIL?.trim() ||
    'system@ticketsupport.local'
  );
}

/**
 * Resolves the admin actor email used for administrative fallback actions.
 * Configurable via ADMIN_ACTOR_EMAIL or ACTOR_EMAIL environment variables.
 */
export function getAdminActorEmail(): string {
  return (
    process.env.ADMIN_ACTOR_EMAIL?.trim() ||
    process.env.ACTOR_EMAIL?.trim() ||
    'admin@ticketsupport.local'
  );
}

/**
 * Resolves the default customer/user actor email.
 * Configurable via DEFAULT_ACTOR_EMAIL or ACTOR_EMAIL environment variables.
 */
export function getDefaultUserActorEmail(): string {
  return (
    process.env.DEFAULT_ACTOR_EMAIL?.trim() ||
    process.env.ACTOR_EMAIL?.trim() ||
    'user@ticketsupport.local'
  );
}
