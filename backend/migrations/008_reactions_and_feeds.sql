-- One reaction per person per post or comment. Which reactions exist is up to the site's pack.
create table post_reactions (
  post_id    uuid not null references posts on delete cascade,
  user_id    uuid not null references users,
  reaction   text not null check (length(reaction) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index post_reactions_user on post_reactions (user_id);
create table comment_reactions (
  comment_id uuid not null references comments on delete cascade,
  user_id    uuid not null references users,
  reaction   text not null check (length(reaction) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
create index comment_reactions_user on comment_reactions (user_id);

-- For the firehose, which reads every post in order of time.
create index posts_time on posts (created_at desc, public_id desc) where deleted_at is null and removed_at is null;
-- feed_items is no longer written or read: both feeds read posts directly. The table stays so that a release
-- can still be rolled back.
