-- THE VISIBILITY RULE.
-- Every query that returns something a member made must go through these
-- functions. Never copy the logic elsewhere. Rule numbers match the spec.

-- In good standing: has an account, not deleted, not banned from the site.
-- (A site shadow ban, if ever wanted, belongs in passes_people_rules, step 3.)
create function is_active(p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from users u where u.id = p_user and u.deleted_at is null
      and not exists (
        select 1 from bans b where b.user_id = u.id and b.group_id is null
          and b.lifted_at is null and (b.expires_at is null or b.expires_at > now())))
$$;

create function is_blocked_pair(p_a uuid, p_b uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a))
$$;

create function are_friends(p_a uuid, p_b uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from friendships
    where user_low_id = least(p_a, p_b) and user_high_id = greatest(p_a, p_b) and status = 'accepted')
$$;

-- The viewer's role in a live group, or null when they aren't a member.
create function group_role(p_user uuid, p_group uuid) returns text language sql stable as $$
  select m.role from group_members m join groups g on g.id = m.group_id
  where m.user_id = p_user and m.group_id = p_group and g.deleted_at is null
    and not exists (
      select 1 from bans b where b.user_id = p_user and b.group_id = p_group
        and b.lifted_at is null and (b.expires_at is null or b.expires_at > now()))
$$;

-- Rules 1, 2, 3 and 5: may this viewer see anything by this author here?
create function passes_people_rules(p_viewer uuid, p_author uuid, p_hidden boolean, p_group uuid)
returns boolean language sql stable as $$
  select is_active(p_viewer)                                                      -- 1
     and not p_hidden                                                             -- 2
     and is_active(p_author)                                                      -- 3
     and (not is_blocked_pair(p_viewer, p_author)                                 -- 5
          or coalesce(p_group is not null
                      and group_role(p_viewer, p_group) in ('owner', 'moderator'), false))
$$;

-- The full check for anything with an audience: posts and feed entries.
create function can_view_item(p_viewer uuid, p_author uuid, p_hidden boolean, p_audience text, p_group uuid)
returns boolean language sql stable as $$
  select passes_people_rules(p_viewer, p_author, p_hidden, p_group)
     and coalesce(
       p_viewer = p_author                                                        -- 4
       or p_audience = 'everyone'                                                 -- 6
       or (p_audience = 'friends' and are_friends(p_viewer, p_author))            -- 7
       or (p_audience = 'group' and group_role(p_viewer, p_group) is not null),   -- 8
       false)                                                                     -- 9
$$;

create function can_view_profile(p_viewer uuid, p_target uuid) returns boolean language sql stable as $$
  select passes_people_rules(p_viewer, p_target, false, null)
$$;

create function can_view_post(p_viewer uuid, p_post uuid) returns boolean language sql stable as $$
  select coalesce((
    select can_view_item(p_viewer, p.author_id, p.deleted_at is not null or p.removed_at is not null,
                         p.audience, p.group_id)
    from posts p where p.id = p_post), false)
$$;

-- A comment needs both: a visible post, and a commenter who passes rules 1-5.
create function can_view_comment(p_viewer uuid, p_comment uuid) returns boolean language sql stable as $$
  select coalesce((
    select can_view_post(p_viewer, c.post_id)
       and passes_people_rules(p_viewer, c.author_id,
                               c.deleted_at is not null or c.removed_at is not null, p.group_id)
    from comments c join posts p on p.id = c.post_id where c.id = p_comment), false)
$$;
