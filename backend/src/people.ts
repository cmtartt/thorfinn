// How a person appears in any answer the API gives.

/** What a list shows about the person in table `u`. `person` reads it back, with the same prefix. */
export const personColumns = (u: string, prefix = '') => `${u}.public_id as ${prefix}id, ${u}.handle as ${prefix}handle, ${u}.display_name as ${prefix}display_name, ${pictureId(`${u}.avatar_id`)} as ${prefix}avatar_id, ${u}.bot_owner_id is not null as ${prefix}bot`;
/** The public ID of a picture. */
export const pictureId = (column: string) => `(select public_id from media where id = ${column})`;
export const person = (u: Record<string, unknown>, prefix = '') => ({
  id: u[`${prefix}id`], handle: u[`${prefix}handle`], displayName: u[`${prefix}display_name`], avatarId: u[`${prefix}avatar_id`] ?? null,
  // Said wherever the person appears, so nobody mistakes a program for a member.
  bot: u[`${prefix}bot`] === true,
});
