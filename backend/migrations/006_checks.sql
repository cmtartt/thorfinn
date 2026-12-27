-- Posts and comments waiting for, or done with, the automatic check. It holds no text and no verdict beyond
-- "a person should look": a flag becomes an ordinary report, with nobody as its reporter.
create table checks (
  target_type text not null check (target_type in ('post', 'comment')),
  target_id   uuid not null,
  state       text not null default 'waiting' check (state in ('waiting', 'clear', 'flagged')),
  created_at  timestamptz not null default now(),
  next_try_at timestamptz not null default now(),
  checked_at  timestamptz,
  primary key (target_type, target_id),
  check ((state = 'waiting') = (checked_at is null))
);
create index checks_waiting on checks (next_try_at) where state = 'waiting';
create index checks_done on checks (checked_at) where state <> 'waiting';
alter table reports alter column reporter_id drop not null;

-- Every wording a member has confirmed, not only the latest.
create table privacy_confirmations (
  user_id      uuid not null references users,
  version      text not null references privacy_notes,
  confirmed_at timestamptz not null default now(),
  primary key (user_id, version)
);
insert into privacy_confirmations select id, privacy_version, privacy_confirmed_at from users where privacy_version is not null;
