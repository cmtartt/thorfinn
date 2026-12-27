-- Which group a staff action happened in; null for site-wide actions.
alter table moderation_log add column group_id uuid references groups;

-- Who a report is about, so staff can act on it and can't handle reports about themselves.
alter table reports add column about_user_id uuid references users;
-- Reporting the same thing twice doesn't fill the queue.
create unique index reports_one_open on reports (reporter_id, target_type, target_id) where status = 'open';
create index reports_target on reports (target_type, target_id);
