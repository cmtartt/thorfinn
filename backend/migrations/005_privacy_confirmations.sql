-- The exact wording of every privacy note anyone has confirmed, so it can always be shown later.
create table privacy_notes (
  version       text primary key,
  body          text not null,
  first_used_at timestamptz not null default now()
);
-- Which one each member confirmed, and when. Null for accounts made before this existed.
alter table users
  add column privacy_version text references privacy_notes,
  add column privacy_confirmed_at timestamptz,
  add check ((privacy_version is null) = (privacy_confirmed_at is null));
