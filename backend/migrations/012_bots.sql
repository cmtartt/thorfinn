-- A bot is an account run by a program. It has no sign-in, only API tokens, and an admin who is responsible for it.
alter table users
  add column bot_owner_id uuid references users,
  add constraint bots_are_never_staff check (bot_owner_id is null or role = 'member'),
  add constraint bots_answer_to_someone_else check (bot_owner_id <> id);
create index users_bots on users (bot_owner_id) where bot_owner_id is not null;
