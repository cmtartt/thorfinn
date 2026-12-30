-- Who reacted can now be seen. Reactions from before were made when nobody could see them, so they stay a number:
-- every row already here gets false, and every new one true. Changing an old reaction names it from then on.
alter table post_reactions add column named boolean not null default false;
alter table post_reactions alter column named set default true;
alter table comment_reactions add column named boolean not null default false;
alter table comment_reactions alter column named set default true;
