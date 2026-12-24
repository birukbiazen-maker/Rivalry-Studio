-- Bulk data for load tests, on top of a demo-seeded database. NEVER run against production.
--   psql "$LOAD_DATABASE_URL" -v users=300 -v posts=20000 -v reactions=120000 -v comments=15000 -f infra/load/seed-load.sql
-- Load users share the demo password ("SceneAi-demo-2026") and are confirmed and onboarded.
\set ON_ERROR_STOP on
begin;

insert into users (id, email, username, "displayName", "passwordHash", "emailVerifiedAt", "onboardedAt", "createdAt", "updatedAt")
select 'load_u_' || g, 'load' || g || '@load.test', 'load_' || g, 'Load Fan ' || g,
       (select "passwordHash" from users where email = 'admin@sceneai.local'),
       now(), now(), now() - interval '60 days', now()
from generate_series(1, :users) g;

insert into user_preferences ("userId", "favoriteClubId", notifications, "updatedAt")
select u.id, (select id from clubs order by md5(u.id || 'c') limit 1), '{}', now()
from users u where u.id like 'load_u_%';

insert into posts (id, "authorId", body, language, "communityId", "createdAt", "updatedAt")
select 'load_p_' || g,
       'load_u_' || (1 + (g * 7919) % :users),
       case when g % 3 = 0 then 'የደርቢ ቀን ደረሰ! ፈረሰኞቹ ዛሬ ያሳያሉ። #' || g else 'Derby day banter number ' || g || ': this is our year, again.' end,
       (case when g % 3 = 0 then 'am' else 'en' end)::"Language",
       case when g % 4 = 0 then (select id from communities order by md5(g::text) limit 1) end,
       now() - (random() * interval '20 days'),
       now()
from generate_series(1, :posts) g;

insert into reactions ("postId", "userId", kind, "createdAt")
select 'load_p_' || (1 + floor(random() * :posts)::int), 'load_u_' || (1 + floor(random() * :users)::int),
       (array['laugh','fire','goal','cold','respect'])[1 + floor(random() * 5)::int], now()
from generate_series(1, :reactions)
on conflict do nothing;

insert into comments (id, "postId", "authorId", body, "createdAt", "updatedAt")
select 'load_c_' || g, 'load_p_' || (1 + floor(random() * :posts)::int), 'load_u_' || (1 + floor(random() * :users)::int),
       'Comment ' || g || ' — no chance, see you at the derby.', now(), now()
from generate_series(1, :comments) g;

update posts p set "reactionCount" = c.n from (select "postId", count(*) n from reactions group by 1) c where c."postId" = p.id;
update posts p set "commentCount" = c.n from (select "postId", count(*) n from comments group by 1) c where c."postId" = p.id;

-- Give the demo accounts a realistic social graph.
insert into follows ("followerId", "followingId", "createdAt")
select d.id, 'load_u_' || g, now() from users d cross join generate_series(1, 40) g
where d.email like '%@sceneai.local' on conflict do nothing;

-- Load fans have their own social graph too, so each one's feed sources do real work:
-- 30 follows each, one or two communities, and a rival club.
insert into follows ("followerId", "followingId", "createdAt")
select 'load_u_' || u, 'load_u_' || (1 + (u * 31 + k * 97) % :users), now()
from generate_series(1, :users) u cross join generate_series(1, 30) k
where (1 + (u * 31 + k * 97) % :users) <> u
on conflict do nothing;

insert into community_members ("communityId", "userId")
select c.id, u.id from users u
join lateral (select id from communities order by md5(u.id || 'm') limit (1 + abs(hashtext(u.id)) % 2)) c on true
where u.id like 'load_u_%'
on conflict do nothing;

insert into user_rival_clubs ("userId", "clubId")
select u.id, (select id from clubs where id <> up."favoriteClubId" order by md5(u.id || 'r') limit 1)
from users u join user_preferences up on up."userId" = u.id
where u.id like 'load_u_%'
on conflict do nothing;

commit;
analyze;
select (select count(*) from users) users, (select count(*) from posts) posts, (select count(*) from reactions) reactions, (select count(*) from comments) comments;
