-- Tells the server, the moment a change is saved, whose open app should look again. The server passes that on over the
-- live connection (backend/src/live.ts). A signal never says what happened: the app asks for that the usual way, so the
-- visibility rules apply. Someone is only signalled when something they can see changed, because even an empty signal
-- would give away a report, a block or a mute.
--   news <user>     something new for the bell
--   counts <user>   only the numbers changed, such as after reading the bell on another device
--   out <user>      banned or deleted: close their connections
create function signal_notification() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', case when new.read_at is null then 'news ' else 'counts ' end || new.user_id);
  return null;
end $$;
create trigger live_notification after insert or update on notifications for each row execute function signal_notification();

-- Only whoever was asked has a number waiting.
create function signal_friend_request() returns trigger language plpgsql as $$
declare r friendships := coalesce(new, old);
begin
  if tg_op <> 'DELETE' or old.status = 'pending' then
    perform pg_notify('live', 'counts ' || case when r.requested_by = r.user_low_id then r.user_high_id else r.user_low_id end);
  end if;
  return null;
end $$;
create trigger live_friend_request after insert or update or delete on friendships for each row execute function signal_friend_request();

create function signal_group_invite() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', 'counts ' || coalesce(new.user_id, old.user_id));
  return null;
end $$;
create trigger live_group_invite after insert or delete on group_invites for each row execute function signal_group_invite();

-- New reports reach staff through their notifications. This is for one being closed. Never the person it is about.
create function signal_report() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', 'counts ' || u.id) from users u where u.role <> 'member' and u.id is distinct from new.about_user_id;
  return null;
end $$;
create trigger live_report after update of status on reports for each row when (old.status <> new.status) execute function signal_report();

create function signal_ban() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', 'out ' || new.user_id);
  return null;
end $$;
create trigger live_ban after insert on bans for each row when (new.group_id is null) execute function signal_ban();

create function signal_user() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', case when new.deleted_at is null then 'counts ' else 'out ' end || new.id);
  return null;
end $$;
create trigger live_user after update of deleted_at, role on users for each row
  when (old.deleted_at is distinct from new.deleted_at or old.role <> new.role) execute function signal_user();
