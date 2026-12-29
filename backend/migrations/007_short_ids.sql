-- The IDs people see, in links and in the API: 11 random letters and digits. UUIDs stay inside the database.
-- gen_random_uuid() draws on the operating system's secure generator. This keeps only its random bytes, and
-- skips values that would make some characters likelier than others.
create function new_public_id() returns text language plpgsql volatile as $$
declare
  alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  result text := '';
  bytes bytea;
  b integer;
begin
  loop
    bytes := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      continue when i in (6, 8); -- partly fixed by the UUID format
      b := get_byte(bytes, i);
      continue when b >= 248;
      result := result || substr(alphabet, b % 62 + 1, 1);
      if length(result) = 11 then return result; end if;
    end loop;
  end loop;
end $$;

-- Rows that already exist each get their own.
alter table users          add column public_id text collate "C" not null default new_public_id() unique;
alter table groups         add column public_id text collate "C" not null default new_public_id() unique;
alter table posts          add column public_id text collate "C" not null default new_public_id() unique;
alter table comments       add column public_id text collate "C" not null default new_public_id() unique;
alter table media          add column public_id text collate "C" not null default new_public_id() unique;
alter table reports        add column public_id text collate "C" not null default new_public_id() unique;
alter table invites        add column public_id text collate "C" not null default new_public_id() unique;
alter table moderation_log add column public_id text collate "C" not null default new_public_id() unique;

-- For reports and the log, which can point at several kinds of thing. Null once the thing has been erased.
create function public_id_of(p_type text, p_id uuid) returns text language sql stable as $$
  select case p_type
    when 'user'    then (select public_id from users    where id = p_id)
    when 'group'   then (select public_id from groups   where id = p_id)
    when 'post'    then (select public_id from posts    where id = p_id)
    when 'comment' then (select public_id from comments where id = p_id)
    when 'report'  then (select public_id from reports  where id = p_id)
  end
$$;

-- The copies kept with reports held UUIDs too.
update reports set snapshot = snapshot || jsonb_build_object('avatarId', (select public_id from media where id::text = snapshot ->> 'avatarId')) where snapshot ? 'avatarId';
update reports set snapshot = snapshot || jsonb_build_object('groupId', (select public_id from groups where id::text = snapshot ->> 'groupId')) where snapshot ? 'groupId';
update reports set snapshot = snapshot || jsonb_build_object('postId', (select public_id from posts where id::text = snapshot ->> 'postId')) where snapshot ? 'postId';
