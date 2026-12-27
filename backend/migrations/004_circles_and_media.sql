-- Circles: closer communities, built on the same membership, posts, bans and safety rules as
-- groups. What a site calls them is up to its pack.
alter table groups
  add column kind text not null default 'group' check (kind in ('group', 'circle')),
  add column join_mode text not null default 'open' check (join_mode in ('invite', 'approval', 'open')),
  -- Customization. The app fills in defaults, so new options need no migration.
  add column settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  add constraint only_circles_restrict_joining check (kind = 'circle' or join_mode = 'open');
create index groups_kind on groups (kind, created_at desc, id desc) where deleted_at is null;

create table group_invites (
  group_id   uuid not null references groups on delete cascade,
  user_id    uuid not null references users,
  invited_by uuid not null references users,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_invites_user on group_invites (user_id);

create table join_requests (
  group_id   uuid not null references groups on delete cascade,
  user_id    uuid not null references users,
  note       text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index join_requests_user on join_requests (user_id);

-- May this person know the group exists? Invite-only ones show only to members and invitees.
create function can_view_group(p_viewer uuid, p_group uuid) returns boolean language sql stable as $$
  select is_active(p_viewer) and exists (
    select 1 from groups g where g.id = p_group and g.deleted_at is null
      and (g.join_mode <> 'invite' or group_role(p_viewer, g.id) is not null
           or exists (select 1 from group_invites i where i.group_id = g.id and i.user_id = p_viewer)))
$$;

-- Pictures. The files live in storage; this records whose they are and what they are for.
create table media (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references users,
  purpose      text not null check (purpose in ('avatar', 'post', 'group_picture', 'group_banner')),
  content_type text not null,
  width        integer not null,
  height       integer not null,
  bytes        integer not null,
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index media_deleted on media (deleted_at) where deleted_at is not null;
create index media_owner on media (owner_id);
alter table users add column avatar_id uuid references media;
-- Groundwork: nothing writes to these yet.
alter table groups add column picture_id uuid references media, add column banner_id uuid references media;
create table post_media (
  post_id  uuid not null references posts on delete cascade,
  media_id uuid not null references media,
  position integer not null,
  primary key (post_id, position)
);
create index post_media_media on post_media (media_id);

-- A picture is only ever as visible as the thing it belongs to.
create function can_view_media(p_viewer uuid, p_media uuid) returns boolean language sql stable as $$
  select coalesce((
    select m.deleted_at is null and case m.purpose
      when 'avatar' then can_view_profile(p_viewer, m.owner_id)
                         and exists (select 1 from users u where u.id = m.owner_id and u.avatar_id = m.id)
      when 'post' then exists (select 1 from post_media pm where pm.media_id = m.id and can_view_post(p_viewer, pm.post_id))
      else exists (select 1 from groups g where m.id in (g.picture_id, g.banner_id) and can_view_group(p_viewer, g.id))
    end from media m where m.id = p_media), false)
$$;
