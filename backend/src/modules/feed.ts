import { Router } from 'express';
import { page, PAGE_FETCH, readCursor, viewerOf, type Deps } from '../http.ts';
import { person } from './accounts.ts';
import { POST_COLUMNS, POST_HIDDEN, POST_JOINS, shapePost } from './posts.ts';

/**
 * The home feed: entries from you, people you follow and your groups, minus anyone muted.
 * To add an entry type: write a feed_items row when it's created, join its table here,
 * add a line to "hidden", and give it a shape. Types without a line stay hidden.
 */
export function feed({ db, pack }: Deps): Router {
  const router = Router();
  const types = ['post', ...(pack.settings.features.groups ? ['group_created'] : [])];

  router.get('/feed', async (req, res) => {
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `with sources as materialized (
         select $1::uuid as id union select followed_id from follows where follower_id = $1
       ), my_groups as materialized (select group_id from group_members where user_id = $1),
       muted as materialized (select muted_id from mutes where muter_id = $1)
       select f.id as feed_id, f.type, f.created_at as feed_at, f.created_at::text as cursor_at, f.id as cursor_id,
              f.actor_id, a.handle as actor_handle, a.display_name as actor_name, a.avatar_id as actor_avatar,
              g.id as new_group_id, g.name as new_group_name, g.description as new_group_description,
              ${POST_COLUMNS}
       from feed_items f
       join users a on a.id = f.actor_id
       left join posts p on f.type = 'post' and p.id = f.subject_id ${POST_JOINS}
       left join groups g on f.type = 'group_created' and g.id = f.subject_id
       where f.type = any($5) and (f.created_at, f.id) < ($2::timestamptz, $3::uuid)
         and (f.actor_id in (select id from sources) or f.group_id in (select group_id from my_groups))
         and f.actor_id not in (select muted_id from muted)
         and can_view_item($1, f.actor_id,
               case f.type when 'post' then p.id is null or ${POST_HIDDEN}
                           when 'group_created' then g.id is null or g.deleted_at is not null
                           else true end,
               f.audience, f.group_id)
       order by f.created_at desc, f.id desc limit $4`,
      [viewerOf(res).id, cursor.at, cursor.id, PAGE_FETCH, types]);
    res.json(page(rows, (r) => ({
      id: r.feed_id, type: r.type, at: r.feed_at,
      actor: person({ id: r.actor_id, handle: r.actor_handle, display_name: r.actor_name, avatar_id: r.actor_avatar }),
      ...(r.type === 'post' ? { post: shapePost(r) } : {}),
      ...(r.type === 'group_created' ? { group: { id: r.new_group_id, name: r.new_group_name, description: r.new_group_description } } : {}),
    })));
  });
  return router;
}
