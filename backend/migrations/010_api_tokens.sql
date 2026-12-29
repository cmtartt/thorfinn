-- Keys for scripts and other programs, made by admins. Only a hash is kept, so a token can be shown just once.
-- Cancelling a token deletes its row.
create table api_tokens (
  id           uuid primary key default gen_random_uuid(),
  public_id    text collate "C" not null default new_public_id() unique,
  user_id      uuid not null references users,
  name         text not null check (length(name) between 1 and 60),
  token_hash   bytea not null unique,
  can_write    boolean not null default false,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  last_used_at timestamptz
);
create index api_tokens_user on api_tokens (user_id);
