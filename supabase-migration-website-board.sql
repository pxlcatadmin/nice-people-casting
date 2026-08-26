-- The website board, moved out of a JSON file in Storage and into real rows.
--
-- Why: Storage sits behind a CDN, so a file that changes constantly was being
-- served stale. Twice that made a saved change look like it had not saved. Rows
-- have no CDN in front of them, so the problem disappears rather than depending
-- on remembering a cache-busting trick at every read.
--
-- It also gives us conflict detection: two people editing at once can no longer
-- silently overwrite each other, because a write states which version it was
-- based on and the loser is told rather than ignored.
--
-- Safe to run more than once.

create table if not exists website_models (
  slug            text primary key,
  full_name       text        not null default '',
  -- position orders the live board. NULL means pending: set up, but not showing
  -- on the site. That covers both a new signing and someone taken off for now.
  position        integer,
  photos          jsonb       not null default '[]'::jsonb,
  measurements    jsonb       not null default '{}'::jsonb,
  last_check_in   date,
  last_test_shoot date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists website_models_position_idx
  on website_models (position) where position is not null;

-- One row, holding the things that belong to the board as a whole.
create table if not exists website_settings (
  id                integer primary key default 1 check (id = 1),
  -- signings deliberately hidden from the "not set up yet" prompt
  dismissed         jsonb   not null default '[]'::jsonb,
  -- bumped on every change; the publish pipeline compares the two to decide
  -- whether the live site is behind
  version           integer not null default 1,
  published_version integer not null default 0,
  updated_at        timestamptz not null default now()
);

insert into website_settings (id) values (1) on conflict (id) do nothing;

-- Every other table in this project denies the anon key and is reached only
-- from the server with the service role. These match that.
alter table website_models   enable row level security;
alter table website_models   force  row level security;
alter table website_settings enable row level security;
alter table website_settings force  row level security;

-- keep updated_at honest without the app having to remember
create or replace function website_touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists website_models_touch on website_models;
create trigger website_models_touch before update on website_models
  for each row execute function website_touch_updated_at();

drop trigger if exists website_settings_touch on website_settings;
create trigger website_settings_touch before update on website_settings
  for each row execute function website_touch_updated_at();
