-- The automatic check of pictures: what it saw, and what that did.
create table picture_checks (
  media_id    uuid primary key references media on delete cascade,
  state       text not null default 'waiting' check (state in ('waiting', 'done')),
  next_try_at timestamptz not null default now(),
  checked_at  timestamptz,
  found       jsonb,  -- [{ id, level, saw }], one for each concern in the pack
  did         text check (did in ('nothing', 'queued', 'hidden', 'sealed')),
  wrong_by    uuid references users,  -- a moderator said the result was wrong
  wrong_at    timestamptz,
  check ((state = 'waiting') = (checked_at is null)),
  check ((state = 'waiting') = (did is null)),
  check ((wrong_by is null) = (wrong_at is null))
);
create index picture_checks_done on picture_checks (checked_at) where state = 'done';
create index groups_banner on groups (banner_id) where banner_id is not null;

alter table media
  -- hidden: nobody sees it until a moderator decides.
  -- sealed: suspected child sexual abuse material. Nobody sees it, staff included, and it never comes back.
  add column held text check (held in ('hidden', 'sealed')),
  add column preserved_at timestamptz;
-- Kept as evidence: nothing of this account's is erased, not even if the person deletes it.
alter table users add column preserved_at timestamptz;

create or replace function can_view_media(p_viewer uuid, p_media uuid) returns boolean language sql stable as $$
  select coalesce((
    select m.deleted_at is null and m.held is null and case
      when m.purpose in ('avatar', 'user_banner') then can_view_profile(p_viewer, m.owner_id)
                         and exists (select 1 from users u where u.id = m.owner_id and m.id in (u.avatar_id, u.banner_id))
      when m.purpose = 'post' then exists (select 1 from post_media pm where pm.media_id = m.id and can_view_post(p_viewer, pm.post_id))
      else exists (select 1 from groups g where m.id in (g.picture_id, g.banner_id) and can_view_group(p_viewer, g.id))
    end from media m where m.id = p_media), false)
$$;

-- Only pictures that every member can see are ever checked, so a banner of an invite-only circle never is.
create view pictures_to_check as
  select m.id, m.created_at from media m
  where m.deleted_at is null and m.held is null
    and not exists (select 1 from picture_checks c where c.media_id = m.id and c.state = 'done')
    and case when m.purpose in ('avatar', 'user_banner')
          then is_active(m.owner_id) and exists (select 1 from users u where u.id = m.owner_id and m.id in (u.avatar_id, u.banner_id))
        when m.purpose = 'group_banner'
          then exists (select 1 from groups g where g.banner_id = m.id and g.deleted_at is null and g.join_mode <> 'invite')
        else false end;

-- A flagged picture gets a report of its own, so deciding about it never decides about anything else.
alter table reports
  add column admins_only boolean not null default false,
  drop constraint reports_target_type_check,
  add constraint reports_target_type_check check (target_type in ('user', 'group', 'post', 'comment', 'picture'));

create or replace function public_id_of(p_type text, p_id uuid) returns text language sql stable as $$
  select case p_type
    when 'user'    then (select public_id from users    where id = p_id)
    when 'group'   then (select public_id from groups   where id = p_id)
    when 'post'    then (select public_id from posts    where id = p_id)
    when 'comment' then (select public_id from comments where id = p_id)
    when 'report'  then (select public_id from reports  where id = p_id)
    when 'picture' then (select public_id from media    where id = p_id)
  end
$$;

-- While an admin has yet to decide about a suspicion, everything of theirs is kept too.
create function is_preserved(p_user uuid) returns boolean language sql stable as $$
  select exists (select 1 from users where id = p_user and preserved_at is not null)
      or exists (select 1 from reports where about_user_id = p_user and admins_only and status = 'open')
$$;

-- As before, but a report only admins can see is signalled only to admins.
create or replace function signal_report() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', 'counts ' || u.id) from users u
    where u.role <> 'member' and (u.role = 'admin' or not new.admins_only) and u.id is distinct from new.about_user_id;
  return null;
end $$;
