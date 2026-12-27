-- People and access -------------------------------------------------------

create table users (
  id               uuid primary key default gen_random_uuid(),
  auth_provider_id text unique,
  handle           text check (handle ~ '^[A-Za-z0-9_]{3,30}$'),
  display_name     text not null default '' check (length(display_name) <= 60),
  bio              text not null default '' check (length(bio) <= 1000),
  role             text not null default 'member' check (role in ('member', 'moderator', 'admin')),
  age_confirmed_at timestamptz,
  created_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  purged_at        timestamptz,
  -- Only an erased account may lose its handle and sign-in link.
  check (purged_at is not null or (handle is not null and auth_provider_id is not null))
);
create unique index users_handle_key on users (lower(handle));

create table invites (
  id         uuid primary key default gen_random_uuid(),
  code_hash  bytea not null unique,
  created_by uuid references users,        -- null: created from the command line
  used_by    uuid references users,
  used_at    timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((used_by is null) = (used_at is null))
);

-- Groups (bans refer to them) --------------------------------------------

create table groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 80),
  description text not null default '' check (length(description) <= 2000),
  created_by  uuid not null references users,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table group_members (
  group_id   uuid not null references groups on delete cascade,
  user_id    uuid not null references users,
  role       text not null default 'member' check (role in ('member', 'moderator', 'owner')),
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user on group_members (user_id);
create unique index group_members_one_owner on group_members (group_id) where role = 'owner';

create table bans (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users,
  group_id      uuid references groups,    -- null: banned from the whole site
  reason        text not null check (length(reason) between 1 and 1000),
  internal_note text not null default '' check (length(internal_note) <= 2000),
  issued_by     uuid not null references users,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz,
  lifted_at     timestamptz,
  lifted_by     uuid references users
);
create unique index bans_one_site_ban on bans (user_id) where group_id is null and lifted_at is null;
create unique index bans_one_group_ban on bans (user_id, group_id) where group_id is not null and lifted_at is null;

-- Relationships ----------------------------------------------------------

create table friendships (
  user_low_id  uuid not null references users,
  user_high_id uuid not null references users,
  requested_by uuid not null references users,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  primary key (user_low_id, user_high_id),
  check (user_low_id < user_high_id),
  check (requested_by in (user_low_id, user_high_id)),
  check ((status = 'accepted') = (accepted_at is not null))
);
create index friendships_high on friendships (user_high_id);

create table follows (
  follower_id uuid not null references users,
  followed_id uuid not null references users,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index follows_followed on follows (followed_id);

create table blocks (
  blocker_id uuid not null references users,
  blocked_id uuid not null references users,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked on blocks (blocked_id);

create table mutes (
  muter_id   uuid not null references users,
  muted_id   uuid not null references users,
  created_at timestamptz not null default now(),
  primary key (muter_id, muted_id),
  check (muter_id <> muted_id)
);

-- Content ----------------------------------------------------------------

create table posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references users,
  body       text not null check (length(body) <= 5000),
  link_url   text check (length(link_url) <= 2000),
  audience   text not null check (audience in ('everyone', 'friends', 'group')),
  group_id   uuid references groups,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references users,
  check ((audience = 'group') = (group_id is not null))
);
create index posts_author on posts (author_id, created_at desc, id desc);
create index posts_group on posts (group_id, created_at desc, id desc) where group_id is not null;

create table comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references posts on delete cascade,
  author_id  uuid not null references users,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references users
);
create index comments_post on comments (post_id, created_at, id);
create index comments_author on comments (author_id);

create table feed_items (
  id         uuid primary key default gen_random_uuid(),
  type       text not null,                -- 'post', 'group_created', more later
  actor_id   uuid not null references users,
  subject_id uuid not null,
  audience   text not null check (audience in ('everyone', 'friends', 'group')),
  group_id   uuid references groups,
  created_at timestamptz not null default now(),
  unique (type, subject_id),
  check ((audience = 'group') = (group_id is not null))
);
create index feed_items_actor on feed_items (actor_id, created_at desc, id desc);
create index feed_items_group on feed_items (group_id, created_at desc, id desc) where group_id is not null;

-- Moderation -------------------------------------------------------------

create table reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references users,
  target_type text not null check (target_type in ('user', 'group', 'post', 'comment')),
  target_id   uuid not null,
  reason      text not null,
  note        text not null default '' check (length(note) <= 2000),
  snapshot    jsonb,
  status      text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  handled_by  uuid references users,
  handled_at  timestamptz,
  created_at  timestamptz not null default now(),
  check ((status = 'open') = (handled_at is null))
);
create index reports_status on reports (status, created_at);

create table moderation_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid not null references users,
  action      text not null,
  target_type text not null,
  target_id   uuid not null,
  reason      text not null default '',
  created_at  timestamptz not null default now()
);
create index moderation_log_time on moderation_log (created_at desc, id desc);

create function moderation_log_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'moderation_log entries cannot be changed or deleted';
end $$;
create trigger moderation_log_append_only before update or delete or truncate on moderation_log
  for each statement execute function moderation_log_is_append_only();

-- Plumbing: fixed-window rate limits, shared by every server process ------

create table rate_limits (
  key          text not null,
  window_start timestamptz not null,
  count        integer not null default 1,
  primary key (key, window_start)
);
