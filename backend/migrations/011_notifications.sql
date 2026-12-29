-- What members are told about inside the app. A row says that something happened and what it is about. Names, counts
-- and wording are looked up each time it is shown, so a block, a removal or a deleted account applies at once.
create table notifications (
  id          uuid primary key default gen_random_uuid(),
  public_id   text collate "C" not null default new_public_id() unique,
  user_id     uuid not null references users,   -- who is told
  kind        text not null check (kind in ('reaction', 'comment', 'thread', 'removed', 'group_ban', 'group_unban', 'report_closed', 'new_reports')),
  target_type text not null check (target_type in ('post', 'comment', 'group', 'avatar', 'banner', 'group_banner', 'report', 'queue')),
  target_id   uuid not null,
  group_id    uuid references groups,
  rule        text,                             -- which report reason a removal was for
  note        text not null default '',         -- the reason given with a group ban
  since       timestamptz not null default now(), -- comments and reports from here on are the new ones
  seen_count  integer not null default 0,       -- how many reactions there were when it was last read
  at          timestamptz not null default now(),
  read_at     timestamptz
);
-- These gather up: one entry per post, comment or queue, however much happens.
create unique index notifications_gathered on notifications (user_id, kind, target_id) where kind in ('reaction', 'comment', 'thread', 'new_reports');
create index notifications_list on notifications (user_id, at desc, public_id desc);
create index notifications_unread on notifications (user_id) where read_at is null;
create index notifications_time on notifications (at);

-- Notices about moderation have no switch: people are always told.
alter table users
  add column notify_reactions boolean not null default true,
  add column notify_comments  boolean not null default true;
