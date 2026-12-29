-- A wide picture across the top of a profile, group or circle. groups.banner_id is already there.
alter table users add column banner_id uuid references media;
alter table media drop constraint media_purpose_check,
  add constraint media_purpose_check check (purpose in ('avatar', 'post', 'group_picture', 'group_banner', 'user_banner'));

create or replace function can_view_media(p_viewer uuid, p_media uuid) returns boolean language sql stable as $$
  select coalesce((
    select m.deleted_at is null and case
      when m.purpose in ('avatar', 'user_banner') then can_view_profile(p_viewer, m.owner_id)
                         and exists (select 1 from users u where u.id = m.owner_id and m.id in (u.avatar_id, u.banner_id))
      when m.purpose = 'post' then exists (select 1 from post_media pm where pm.media_id = m.id and can_view_post(p_viewer, pm.post_id))
      else exists (select 1 from groups g where m.id in (g.picture_id, g.banner_id) and can_view_group(p_viewer, g.id))
    end from media m where m.id = p_media), false)
$$;
