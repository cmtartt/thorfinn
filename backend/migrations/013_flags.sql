-- Feature flags that an admin has changed. The site pack says which exist; one with no row here is off.
create table flags (
  id    uuid primary key default gen_random_uuid(),
  name  text not null unique,
  is_on boolean not null
);
