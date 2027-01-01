-- Private messages between two friends.
create table messages (
  id           uuid primary key default gen_random_uuid(),
  public_id    text collate "C" not null default new_public_id() unique,
  sender_id    uuid not null references users,
  recipient_id uuid not null references users,
  body         text not null check (length(body) between 1 and 2000),
  -- The moment of writing, not of the transaction's start: with the pair locked, later always means saved later.
  created_at   timestamptz not null default clock_timestamp(),
  read_at      timestamptz,
  deleted_at   timestamptz,  -- by the sender, for both people
  check (sender_id <> recipient_id)
);
create index messages_pair on messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at desc, public_id desc);
create index messages_sender on messages (sender_id);
create index messages_recipient on messages (recipient_id);
create index messages_unread on messages (recipient_id) where read_at is null and deleted_at is null;

-- May one write to the other? Only accepted friends, and ending a friendship or a block stops it both ways.
create function can_message(p_from uuid, p_to uuid) returns boolean language sql stable as $$
  select are_friends(p_from, p_to) and passes_people_rules(p_from, p_to, false, null)
     and not exists (select 1 from users where id in (p_from, p_to) and bot_owner_id is not null)
$$;

-- THE VISIBILITY RULE for messages: only the two people in it, staff or not, and never across a block.
create function can_view_message(p_viewer uuid, p_message uuid) returns boolean language sql stable as $$
  select coalesce((
    select p_viewer in (m.sender_id, m.recipient_id)
       and passes_people_rules(p_viewer, case when m.sender_id = p_viewer then m.recipient_id else m.sender_id end, m.deleted_at is not null, null)
    from messages m where m.id = p_message), false)
$$;

-- chat <user>   a conversation of theirs changed. Like every signal, it doesn't say which or how.
-- Reading is only signalled to the reader's own devices: the sender is never told.
create function signal_message() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.deleted_at is not distinct from new.deleted_at then
    if old.read_at is distinct from new.read_at then perform pg_notify('live', 'chat ' || new.recipient_id); end if;
    return null;
  end if;
  perform pg_notify('live', 'chat ' || new.sender_id);
  if passes_people_rules(new.recipient_id, new.sender_id, false, null) then perform pg_notify('live', 'chat ' || new.recipient_id); end if;
  return null;
end $$;
create trigger live_message after insert or update on messages for each row execute function signal_message();

-- Reporting one. The copy kept with the report is all that moderators ever see.
alter table reports
  drop constraint reports_target_type_check,
  add constraint reports_target_type_check check (target_type in ('user', 'group', 'post', 'comment', 'picture', 'message'));

create or replace function public_id_of(p_type text, p_id uuid) returns text language sql stable as $$
  select case p_type
    when 'user'    then (select public_id from users    where id = p_id)
    when 'group'   then (select public_id from groups   where id = p_id)
    when 'post'    then (select public_id from posts    where id = p_id)
    when 'comment' then (select public_id from comments where id = p_id)
    when 'report'  then (select public_id from reports  where id = p_id)
    when 'picture' then (select public_id from media    where id = p_id)
    when 'message' then (select public_id from messages where id = p_id)
  end
$$;
