// How a person appears in any answer the API gives.

/** What a list shows about the person in table `u`. `person` reads it back, with the same prefix. */
export const personColumns = (u: string, prefix = '') => `${u}.public_id as ${prefix}id, ${u}.handle as ${prefix}handle, ${u}.display_name as ${prefix}display_name, ${pictureId(`${u}.avatar_id`)} as ${prefix}avatar_id, ${u}.bot_owner_id is not null as ${prefix}bot`;
/** The public ID of a picture. */
export const pictureId = (column: string) => `(select public_id from media where id = ${column})`;
/** For staff pages, which also name people whose profile the viewer can't open: whether it would open. `viewer` is a parameter, like $1. */
export const profileColumn = (viewer: string, u: string, prefix = '') => `can_view_profile(${viewer}, ${u}.id) as ${prefix}has_profile`;
export const staffPerson = (u: Record<string, unknown>, prefix = '') => ({ ...person(u, prefix), hasProfile: u[`${prefix}has_profile`] === true });
export const person = (u: Record<string, unknown>, prefix = '') => ({
  id: u[`${prefix}id`], handle: u[`${prefix}handle`], displayName: u[`${prefix}display_name`], avatarId: u[`${prefix}avatar_id`] ?? null,
  // Said wherever the person appears, so nobody mistakes a program for a member.
  bot: u[`${prefix}bot`] === true,
});
