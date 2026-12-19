/* 云上那套 grant 是给 anon 角色的；自托管 PGlite 里没有这个角色，先补一个占位的 */
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
end $$;
/* 云开发直连版 schema（PostgREST + RPC）。对象加 nf_ 前缀，避免和墨稿的 user_data 抢名字。 */
create table if not exists nf_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists nf_users_lower on nf_users (lower(username));

create table if not exists nf_tokens (
  token text primary key,
  user_id uuid not null references nf_users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists nf_projects (
  gid uuid primary key default gen_random_uuid(),
  owner_id uuid not null references nf_users(id) on delete cascade,
  title text not null,
  rev bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists nf_members (
  project_gid uuid not null references nf_projects(gid) on delete cascade,
  user_id uuid not null references nf_users(id) on delete cascade,
  role text not null check (role in ('owner','editor','reader')),
  created_at timestamptz not null default now(),
  primary key (project_gid, user_id)
);

create table if not exists nf_invites (
  code text primary key,
  project_gid uuid not null references nf_projects(gid) on delete cascade,
  role text not null check (role in ('editor','reader')),
  expires_at timestamptz not null,
  used_by uuid,
  used_at timestamptz
);

create table if not exists nf_entities (
  project_gid uuid not null references nf_projects(gid) on delete cascade,
  tbl text not null,
  gid uuid not null,
  rev bigint not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  primary key (project_gid, tbl, gid)
);
create index if not exists nf_entities_rev on nf_entities (project_gid, rev);

create table if not exists nf_bodies (
  project_gid uuid not null references nf_projects(gid) on delete cascade,
  chapter_gid uuid not null,
  rev bigint not null,
  content text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (project_gid, chapter_gid)
);

create table if not exists nf_audit (
  id bigserial primary key,
  project_gid uuid not null,
  at timestamptz not null default now(),
  user_id uuid,
  action text not null,
  detail jsonb
);

create table if not exists nf_applied_ops (
  op_id text not null,
  project_gid uuid not null,
  rev bigint not null,
  at timestamptz not null default now(),
  primary key (op_id, project_gid)
);

create table if not exists nf_tombstones (
  project_gid uuid not null references nf_projects(gid) on delete cascade,
  tbl text not null,
  gid uuid not null,
  at bigint not null,
  primary key (project_gid, tbl, gid)
);

/* 授权码：码本身是随机串，不是可本地推算的校验和。验签 = 服务端查这张表。
   码规范化后（去空格、转大写）作主键，库里没有的码一律无效；
   bound_to 让一个码只能绑一个账号，换设备登录同账号仍认；撤销/过期即时生效。 */
create table if not exists nf_licenses (
  code text primary key,
  plan text not null check (plan in ('free','pro','studio')),
  seats int not null default 1,
  bound_to uuid references nf_users(id) on delete set null,
  note text,
  issued_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
create index if not exists nf_licenses_bound on nf_licenses(bound_to);

/* 只读分享（阶段 D 23）：快照上云，链接才能跨设备发给编辑。
   token 是 16 位能力凭证（新建时本机随机生成），拿到 token 就能读——和本机版一致，
   所以读接口刻意不查登录：编辑没有墨稿账号也该能打开。
   写 / 作废要登录，且只有 owner 能作废自己的链接，别人塞不进来也撤不掉。 */
create table if not exists nf_shares (
  token text primary key,
  owner_id uuid not null references nf_users(id) on delete cascade,
  project_title text not null,
  by_who text not null,
  doc jsonb not null,
  doc_version int not null,
  views int not null default 0,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create or replace function nf_hdr() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb)
$$;

create or replace function nf_tok() returns text
language sql stable as $$
  select nullif(nf_hdr()->>'x-nf-token', '')
$$;

create or replace function nf_uid() returns uuid
language plpgsql security definer set search_path = public as $$
declare v text; u uuid;
begin
  v := nf_tok();
  if v is null then return null; end if;
  select user_id into u from nf_tokens where token = v;
  return u;
end $$;

create or replace function nf_need_uid() returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  u := nf_uid();
  if u is null then raise exception 'not signed in' using errcode = '28000'; end if;
  return u;
end $$;

create or replace function nf_new_token(p_uid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into nf_tokens(token, user_id) values (t, p_uid);
  return t;
end $$;

/* 服务端密封层：库里只存 sha256(pepper || 客户端hash)，泄露库也拿不到可用于登录的凭据。
   PGlite 与 Postgres 都有 sha256/convert_to，不依赖 pgcrypto。
   老库里存的是裸 hash：没有 :seal: 前缀就按老方式逐字节比较，登录成功时顺手升级。 */
create or replace function nf_seal(p_hash text) returns text
language sql immutable as $$
  select ':seal:' || encode(sha256(convert_to('nf:v1|' || coalesce(p_hash, ''), 'UTF8')), 'hex')
$$;

create or replace function nf_hash_matches(p_hash text, p_stored text) returns boolean
language plpgsql immutable as $$
begin
  if p_stored is null then return false; end if;
  if left(p_stored, 6) = ':seal:' then
    return p_stored = nf_seal(p_hash);
  end if;
  -- 老库里的裸 hash：仅用于迁移期兼容，新注册/改密一律写 seal 格式
  return p_stored = coalesce(p_hash, '');
end $$;

create or replace function nf_merge(p_local jsonb, p_remote jsonb, p_lat bigint, p_rat bigint)
returns jsonb language plpgsql immutable as $$
declare
  lat jsonb; rat jsonb; out jsonb := '{}'::jsonb; at jsonb := '{}'::jsonb;
  sections jsonb := '[]'::jsonb; k text; has_l boolean; has_r boolean;
  la bigint; ra bigint; remote_wins boolean; lv jsonb; rv jsonb;
begin
  if p_local is null or jsonb_typeof(p_local) <> 'object' then
    return jsonb_build_object('payload', '{}'::jsonb, 'sections', '[]'::jsonb);
  end if;
  if p_remote is null or jsonb_typeof(p_remote) <> 'object' then
    return jsonb_build_object('payload', p_local, 'sections', '[]'::jsonb);
  end if;
  lat := case when jsonb_typeof(p_local->'__at') = 'object' then p_local->'__at' else '{}'::jsonb end;
  rat := case when jsonb_typeof(p_remote->'__at') = 'object' then p_remote->'__at' else '{}'::jsonb end;
  for k in select jsonb_object_keys(p_local || p_remote) loop
    if k in ('__at', '__updatedAt') then continue; end if;
    has_l := p_local ? k;
    has_r := p_remote ? k;
    la := coalesce((lat->>k)::bigint, 0);
    ra := coalesce((rat->>k)::bigint, 0);
    if has_l and not has_r then remote_wins := false;
    elsif (not has_l) and has_r then remote_wins := true;
    elsif la > 0 and ra > 0 then remote_wins := ra > la;
    elsif la > 0 then remote_wins := false;
    elsif ra > 0 then remote_wins := true;
    else remote_wins := p_rat > p_lat;
    end if;
    lv := p_local->k;
    rv := p_remote->k;
    out := out || jsonb_build_object(k, case when remote_wins then rv else lv end);
    if la > 0 or ra > 0 then
      at := at || jsonb_build_object(k, greatest(la, ra));
    elsif has_l <> has_r then
      at := at || jsonb_build_object(k, case when remote_wins then p_rat else p_lat end);
    end if;
    if remote_wins and has_l and lv is distinct from rv
       and k not in ('id','gid','projectId','updatedAt','createdAt') then
      sections := sections || to_jsonb(k);
    end if;
  end loop;
  return jsonb_build_object('payload', out || jsonb_build_object('__at', at), 'sections', sections);
end $$;

create or replace function nf_register(p_username text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if p_username is null or length(btrim(p_username)) < 2 or length(btrim(p_username)) > 20 then
    raise exception 'bad username' using errcode = '22023';
  end if;
  if p_hash is null or length(p_hash) < 20 then
    raise exception 'bad password hash' using errcode = '22023';
  end if;
  if exists (select 1 from nf_users where lower(username) = lower(btrim(p_username))) then
    raise unique_violation using message = 'taken';
  end if;
  insert into nf_users(username, password_hash) values (btrim(p_username), nf_seal(p_hash)) returning id into u;
  return jsonb_build_object('token', nf_new_token(u), 'user', jsonb_build_object('id', u, 'username', btrim(p_username)));
end $$;

create or replace function nf_signin(p_username text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; un text; ph text;
begin
  select id, username, password_hash into u, un, ph from nf_users
   where lower(username) = lower(btrim(coalesce(p_username, '')));
  if u is null or not nf_hash_matches(p_hash, ph) then raise exception 'wrong password' using errcode = '28P01'; end if;
  if left(ph, 6) <> ':seal:' then
    update nf_users set password_hash = nf_seal(p_hash) where id = u;
  end if;
  return jsonb_build_object('token', nf_new_token(u), 'user', jsonb_build_object('id', u, 'username', un));
end $$;

create or replace function nf_signout() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  delete from nf_tokens where token = nf_tok();
  return jsonb_build_object('ok', true);
end $$;

create or replace function nf_projects() returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; r jsonb;
begin
  u := nf_need_uid();
  select coalesce(jsonb_agg(jsonb_build_object(
           'gid', p.gid, 'title', p.title, 'rev', p.rev,
           'role', m.role, 'created_at', p.created_at) order by p.created_at desc), '[]'::jsonb)
    into r
    from nf_projects p join nf_members m on m.project_gid = p.gid and m.user_id = u;
  return jsonb_build_object('projects', r);
end $$;

create or replace function nf_project_create(p_title text, p_gid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; g uuid; t text;
begin
  u := nf_need_uid();
  g := coalesce(p_gid, gen_random_uuid());
  t := coalesce(nullif(btrim(p_title), ''), '未命名作品');
  if exists (select 1 from nf_projects where gid = g) then
    raise unique_violation using message = 'taken';
  end if;
  insert into nf_projects(gid, owner_id, title) values (g, u, t);
  insert into nf_members(project_gid, user_id, role) values (g, u, 'owner');
  return jsonb_build_object('gid', g, 'title', t);
end $$;

create or replace function nf_invite(p_gid uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; c text; r text;
begin
  u := nf_need_uid();
  r := case when p_role = 'reader' then 'reader' else 'editor' end;
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u and role = 'owner') then
    raise exception 'not owner' using errcode = '42501';
  end if;
  c := upper(substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 16));
  insert into nf_invites(code, project_gid, role, expires_at) values (c, p_gid, r, now() + interval '7 days');
  return jsonb_build_object('code', c, 'role', r);
end $$;

create or replace function nf_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; i nf_invites; t text;
begin
  u := nf_need_uid();
  select * into i from nf_invites
   where code = upper(btrim(coalesce(p_code, ''))) and expires_at > now() and used_by is null;
  if i.code is null then raise exception '邀请码无效或已过期' using errcode = '22023'; end if;
  insert into nf_members(project_gid, user_id, role) values (i.project_gid, u, i.role)
    on conflict (project_gid, user_id) do nothing;
  update nf_invites set used_by = u, used_at = now() where code = i.code and used_by is null;
  select title into t from nf_projects where gid = i.project_gid;
  return jsonb_build_object('gid', i.project_gid, 'title', t, 'role', i.role);
end $$;

create or replace function nf_push(p_gid uuid, p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u uuid; op jsonb; n int := 0; last_rev bigint := 0;
  applied jsonb := '[]'::jsonb; merges jsonb := '[]'::jsonb; blocked jsonb := '[]'::jsonb;
  cur nf_entities; tb bigint; payload jsonb; merged jsonb; remote_at bigint;
begin
  u := nf_need_uid();
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u and role in ('owner','editor')) then
    raise exception 'no write permission' using errcode = '42501';
  end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then
    raise exception 'ops must be array' using errcode = '22023';
  end if;

  for op in select value from jsonb_array_elements(p_ops) loop
    n := n + 1;
    if n > 200 then exit; end if;
    remote_at := coalesce((op->'payload'->>'__updatedAt')::bigint, 0);

    if exists (select 1 from nf_applied_ops where op_id = op->>'opId' and project_gid = p_gid) then
      applied := applied || to_jsonb(op->>'opId');
      continue;
    end if;

    if (op->>'op') = 'delete' then
      select at into tb from nf_tombstones
       where project_gid = p_gid and tbl = op->>'tbl' and gid = (op->>'gid')::uuid;
      if tb is not null then
        insert into nf_applied_ops(op_id, project_gid, rev) values (op->>'opId', p_gid, 0);
        applied := applied || to_jsonb(op->>'opId');
        blocked := blocked || jsonb_build_object('opId', op->>'opId', 'at', tb);
        continue;
      end if;
      if remote_at = 0 then remote_at := (extract(epoch from now()) * 1000)::bigint; end if;
      insert into nf_tombstones(project_gid, tbl, gid, at)
        values (p_gid, op->>'tbl', (op->>'gid')::uuid, remote_at)
        on conflict (project_gid, tbl, gid) do update set at = greatest(nf_tombstones.at, excluded.at);
      update nf_projects set rev = rev + 1 where gid = p_gid;
      select rev into last_rev from nf_projects where gid = p_gid;
      update nf_entities set deleted_at = now(), rev = last_rev
       where project_gid = p_gid and tbl = op->>'tbl' and gid = (op->>'gid')::uuid;
    else
      payload := coalesce(op->'payload', '{}'::jsonb);
      select * into cur from nf_entities
       where project_gid = p_gid and tbl = op->>'tbl' and gid = (op->>'gid')::uuid;

      select at into tb from nf_tombstones
       where project_gid = p_gid and tbl = op->>'tbl' and gid = (op->>'gid')::uuid;
      if tb is not null and tb >= remote_at then
        insert into nf_applied_ops(op_id, project_gid, rev) values (op->>'opId', p_gid, 0);
        applied := applied || to_jsonb(op->>'opId');
        blocked := blocked || jsonb_build_object('opId', op->>'opId', 'at', tb);
        continue;
      end if;
      if cur.gid is not null and cur.deleted_at is null then
        merged := nf_merge(cur.payload, payload,
                  coalesce((cur.payload->>'__updatedAt')::bigint, 0), coalesce(remote_at, 0));
        if jsonb_array_length(merged->'sections') > 0 then
          merges := merges || jsonb_build_object('opId', op->>'opId', 'sections', merged->'sections');
        end if;
        payload := merged->'payload';
      end if;

      update nf_projects set rev = rev + 1 where gid = p_gid;
      select rev into last_rev from nf_projects where gid = p_gid;
      insert into nf_entities(project_gid, tbl, gid, rev, payload, updated_by)
        values (p_gid, op->>'tbl', (op->>'gid')::uuid, last_rev, payload, u)
        on conflict (project_gid, tbl, gid) do update
          set rev = excluded.rev, payload = excluded.payload, updated_at = now(),
              updated_by = excluded.updated_by, deleted_at = null;
    end if;

    insert into nf_applied_ops(op_id, project_gid, rev) values (op->>'opId', p_gid, last_rev);
    applied := applied || to_jsonb(op->>'opId');
  end loop;

  select rev into last_rev from nf_projects where gid = p_gid;
  insert into nf_audit(project_gid, user_id, action, detail)
    values (p_gid, u, 'push', jsonb_build_object('ops', n, 'applied', jsonb_array_length(applied), 'blocked', jsonb_array_length(blocked)));
  return jsonb_build_object('rev', coalesce(last_rev, 0), 'applied', applied, 'merges', merges, 'blocked', blocked);
end $$;

create or replace function nf_pull(p_gid uuid, p_since bigint, p_lim int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; rows jsonb; tombs jsonb; top bigint; more boolean; lim int;
begin
  u := nf_need_uid();
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u) then
    raise exception 'not a member' using errcode = '42501';
  end if;
  lim := coalesce(p_lim, 500);
  select jsonb_agg(jsonb_build_object('tbl', tbl, 'gid', gid, 'payload', payload, 'rev', rev,
           'deleted', (deleted_at is not null)) order by rev)
    into rows
    from (select * from nf_entities where project_gid = p_gid and rev > coalesce(p_since, 0)
          order by rev limit lim) e;
  -- 墓碑与 rev 分页无关，却每页都全量下发；项目用久后会越来越浪费带宽。
  -- 按时间倒序取最近 N 条：最新的删除一定在，老到超出窗口的极少见（且对应实体早被同步过一次）。
  select coalesce(jsonb_agg(jsonb_build_object('tbl', tbl, 'gid', gid, 'at', at)), '[]'::jsonb)
    into tombs from (
      select tbl, gid, at from nf_tombstones where project_gid = p_gid
       order by at desc limit 5000
    ) t;
  select rev into top from nf_projects where gid = p_gid;
  -- 有没有下一页，看本页最后一条 rev 之后是否还有行；rev 因正文写入而跳号，不能用 since+lim 推
  select exists (
    select 1 from nf_entities e
     where e.project_gid = p_gid and e.rev > coalesce(p_since, 0)
       and e.rev > coalesce((select max(x.rev) from (
             select rev from nf_entities where project_gid = p_gid and rev > coalesce(p_since, 0)
              order by rev limit lim) x), 0)
  ) into more;
  return jsonb_build_object('rev', coalesce(top, 0), 'rows', coalesce(rows, '[]'::jsonb),
                            'hasMore', more, 'tombs', tombs);
end $$;

create or replace function nf_body_put(p_gid uuid, p_chapter uuid, p_base bigint, p_content text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; cur nf_bodies; v_rev bigint;
begin
  u := nf_need_uid();
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u and role in ('owner','editor')) then
    raise exception 'no write permission' using errcode = '42501';
  end if;
  select * into cur from nf_bodies where project_gid = p_gid and chapter_gid = p_chapter;
  if cur.chapter_gid is not null and cur.rev <> coalesce(p_base, 0) then
    raise exception 'conflict' using errcode = '40001';
  end if;
  update nf_projects set rev = nf_projects.rev + 1 where gid = p_gid returning nf_projects.rev into v_rev;
  insert into nf_bodies(project_gid, chapter_gid, rev, content, updated_by)
    values (p_gid, p_chapter, v_rev, p_content, u)
    on conflict (project_gid, chapter_gid) do update
      set rev = excluded.rev, content = excluded.content, updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('rev', v_rev);
end $$;

create or replace function nf_body_get(p_gid uuid, p_chapter uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; b nf_bodies;
begin
  u := nf_need_uid();
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u) then
    raise exception 'not a member' using errcode = '42501';
  end if;
  select * into b from nf_bodies where project_gid = p_gid and chapter_gid = p_chapter;
  if b.chapter_gid is null then return jsonb_build_object('rev', 0, 'content', ''); end if;
  return jsonb_build_object('rev', b.rev, 'content', b.content);
end $$;

create or replace function nf_audit_list(p_gid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; r jsonb;
begin
  u := nf_need_uid();
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u) then
    raise exception 'not a member' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('action', action, 'detail', detail, 'at', at) order by at desc), '[]'::jsonb)
    into r from (select * from nf_audit where project_gid = p_gid order by at desc limit 50) a;
  return jsonb_build_object('entries', r);
end $$;

grant execute on function nf_register(text, text) to anon;
grant execute on function nf_signin(text, text) to anon;
grant execute on function nf_signout() to anon;
grant execute on function nf_projects() to anon;
grant execute on function nf_project_create(text, uuid) to anon;
grant execute on function nf_invite(uuid, text) to anon;
grant execute on function nf_join(text) to anon;
grant execute on function nf_push(uuid, jsonb) to anon;
grant execute on function nf_pull(uuid, bigint, int) to anon;
grant execute on function nf_body_put(uuid, uuid, bigint, text) to anon;
grant execute on function nf_body_get(uuid, uuid) to anon;
grant execute on function nf_audit_list(uuid) to anon;




-- 注销账号：旧的「一句话硬删」已废弃，见文件末尾的 nf_delete_account(text, text)（带用户名 + 密码校验 + 7 天冷静期）。

-- 整本删除：前端同步层会调 nf_project_delete(p_gid)。只有所有者能删，
-- 级联由外键收走成员/实体/正文/墓碑/审计/邀请。
create or replace function nf_project_delete(p_gid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  u := nf_need_uid();
  if not exists (select 1 from nf_members where project_gid = p_gid and user_id = u and role = 'owner') then
    raise exception 'not owner' using errcode = '42501';
  end if;
  delete from nf_projects where gid = p_gid;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function nf_project_delete(uuid) to anon;

/* ==================================================================
   账号安全补丁：改密 / 绑邮箱 / 找回密码 / 注销冷静期
   ------------------------------------------------------------------
   为什么必须落在服务端：密码哈希虽在前端算，但「谁能改」「改完别的设备
   还算不算登录」是权限问题，放前端等于没做。
   ================================================================== */

alter table nf_users add column if not exists email text;
alter table nf_users add column if not exists deleted_at timestamptz;
alter table nf_users add column if not exists reset_code text;
alter table nf_users add column if not exists reset_exp timestamptz;
alter table nf_users add column if not exists reset_at timestamptz;
alter table nf_users add column if not exists reset_tries int not null default 0;
alter table nf_users add column if not exists pwd_changed_at timestamptz;

/* 一个邮箱只能绑一个账号。老库里若已有重复（当初没约束），建索引会失败——
   这里吞掉异常，不因为一条脏数据让整个服务起不来。 */
do $$ begin
  begin
    create unique index if not exists nf_users_email_uq on nf_users (lower(email)) where email is not null;
  exception when others then null;
  end;
end $$;

create or replace function nf_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; r jsonb;
begin
  u := nf_need_uid();
  select jsonb_build_object(
           'username', username,
           'email', email,
           'createdAt', created_at,
           'deletedAt', deleted_at,
           'pwdChangedAt', pwd_changed_at)
    into r from nf_users where id = u;
  return coalesce(r, '{}'::jsonb);
end $$;

/** 绑定 / 换绑邮箱。没有邮箱就没法找回密码，所以这一步必须能自助完成。 */
create or replace function nf_set_email(p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; e text;
begin
  u := nf_need_uid();
  e := lower(btrim(coalesce(p_email, '')));
  if e = '' then
    update nf_users set email = null where id = u;
    return jsonb_build_object('email', null);
  end if;
  if e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(e) > 120 then
    raise exception 'email format' using errcode = '22023';
  end if;
  if exists (select 1 from nf_users where lower(email) = e and id <> u) then
    raise unique_violation using message = 'email taken';
  end if;
  update nf_users set email = e where id = u;
  return jsonb_build_object('email', e);
end $$;

/**
 * 改密码：先验原密码，再把「除当前这台」的令牌全部作废。
 * 别的设备下次请求就是 401，界面会要求重新登录 —— 这正是用户想要的效果。
 */
create or replace function nf_change_password(p_old text, p_new text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; keep text; n int := 0; ph text;
begin
  u := nf_need_uid();
  keep := nf_tok();
  select password_hash into ph from nf_users where id = u;
  if ph is null or not nf_hash_matches(p_old, ph) then
    raise exception 'wrong old password' using errcode = '28P01';
  end if;
  if p_new is null or length(p_new) < 20 then
    raise exception 'bad password hash' using errcode = '22023';
  end if;
  update nf_users set password_hash = nf_seal(p_new), pwd_changed_at = now() where id = u;
  delete from nf_tokens where user_id = u and token is distinct from keep;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'revoked', n);
end $$;

/**
 * 发找回码（内部函数，不 grant 给 anon）。
 * 返回 code 与 email 只给服务端进程看：由 src/rpc.ts 决定发不发信、要不要把码说出去。
 * 60 秒内重复请求直接返回空码，挡住拿接口刷短信 / 刷邮件。
 */
create or replace function nf_reset_issue(p_username text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; em text; un text; c text;
begin
  select id, email, username into u, em, un from nf_users
   where lower(username) = lower(btrim(coalesce(p_username, '')))
   limit 1;
  if u is null then return jsonb_build_object('code', null); end if;
  if exists (select 1 from nf_users where id = u and reset_at is not null and reset_at > now() - interval '60 seconds') then
    return jsonb_build_object('code', null, 'throttled', true);
  end if;
  -- 用 uuid 的随机字节派生 6 位码，代替可被预测的 random()
  c := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::int % 1000000)::text, 6, '0');
  update nf_users
     set reset_code = c, reset_exp = now() + interval '15 minutes', reset_at = now(), reset_tries = 0
   where id = u;
  return jsonb_build_object('code', c, 'email', em, 'username', un);
end $$;

/** 用找回码换新密码：一次性、15 分钟、错 5 次作废，成功后踢掉所有旧令牌 */
create or replace function nf_reset_confirm(p_username text, p_code text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; c text; exp timestamptz; tries int;
begin
  if p_hash is null or length(p_hash) < 20 then
    raise exception 'bad password hash' using errcode = '22023';
  end if;
  select id, reset_code, reset_exp, reset_tries into u, c, exp, tries from nf_users
   where lower(username) = lower(btrim(coalesce(p_username, '')))
   limit 1;
  if u is null or c is null or exp is null or exp < now() or tries >= 5 then
    raise exception 'code expired' using errcode = '22023';
  end if;
  if c <> btrim(coalesce(p_code, '')) then
    update nf_users set reset_tries = reset_tries + 1 where id = u;
    raise exception 'bad code' using errcode = '22023';
  end if;
  update nf_users
     set password_hash = nf_seal(p_hash),
         reset_code = null, reset_exp = null, reset_tries = 0,
         pwd_changed_at = now(), deleted_at = null
   where id = u;
  delete from nf_tokens where user_id = u;
  return jsonb_build_object('ok', true);
end $$;

/**
 * 注销 = 打一个删除时间戳，不是立刻删行。
 * 7 天内用原密码登录会自动撤销（见下面的 nf_signin），过期后由 nf_purge_deleted 真删。
 * 顺手把所有令牌清掉：注销之后别的设备不该继续用这个账号。
 */
drop function if exists nf_delete_account();
create or replace function nf_delete_account(p_username text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; ph text;
begin
  u := nf_need_uid();
  select password_hash into ph from nf_users
   where id = u and lower(username) = lower(btrim(coalesce(p_username, '')));
  if ph is null or not nf_hash_matches(p_hash, ph) then
    raise exception 'wrong username or password' using errcode = '28P01';
  end if;
  update nf_users set deleted_at = now() where id = u;
  delete from nf_tokens where user_id = u;
  return jsonb_build_object('ok', true, 'purgeAfter', now() + interval '7 days');
end $$;

/**
 * 冷静期过后的真删。由 server/src/purge.ts 定时调，不开放给前端。
 *
 * 「真删」要连痕迹一起清：nf_audit / nf_applied_ops 故意没有外键（审计要留全量），
 * 所以删账号不会自动带走它们。这里顺手把指向已不存在书库的行删掉，
 * 否则账号删了、审计里还留着 user_id 和书名，对用户就是一句假话。
 */
create or replace function nf_purge_deleted() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int := 0; a int := 0; o int := 0;
begin
  delete from nf_users where deleted_at is not null and deleted_at < now() - interval '7 days';
  get diagnostics n = row_count;
  delete from nf_audit x where not exists (select 1 from nf_projects p where p.gid = x.project_gid);
  get diagnostics a = row_count;
  delete from nf_applied_ops x where not exists (select 1 from nf_projects p where p.gid = x.project_gid);
  get diagnostics o = row_count;
  return jsonb_build_object('purged', n, 'audit', a, 'ops', o);
end $$;

/**
 * 登录（覆盖旧版）：带冷静期撤销。
 * deleted_at 在 7 天内 → 视为「反悔」，清掉时间戳正常登录，并告诉前端 restored=true；
 * 超过 7 天还没被清理脚本删掉（脚本没跑）→ 直接按已注销处理，不让登进来。
 */
create or replace function nf_signin(p_username text, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; un text; del timestamptz; ph text; restored boolean := false;
begin
  select id, username, deleted_at, password_hash into u, un, del, ph from nf_users
   where lower(username) = lower(btrim(coalesce(p_username, '')));
  if u is null or not nf_hash_matches(p_hash, ph) then raise exception 'wrong password' using errcode = '28P01'; end if;
  if left(ph, 6) <> ':seal:' then
    update nf_users set password_hash = nf_seal(p_hash) where id = u;
  end if;
  if del is not null then
    if del < now() - interval '7 days' then
      raise exception 'account deleted' using errcode = '42501';
    end if;
    update nf_users set deleted_at = null where id = u;
    restored := true;
  end if;
  return jsonb_build_object(
    'token', nf_new_token(u),
    'restored', restored,
    'user', jsonb_build_object('id', u, 'username', un));
end $$;

/* ============ 授权码：服务端验签 ============
   码格式 MOGAO-XXXX-XXXX-XXXX，规范化 = 去空格 + 转大写。
   验签只做三件事：码在库里、未被撤销、未过期；然后把它绑到当前账号。
   绑定是「首次占用」语义：一个码只能归一个账号，换设备登录同号仍有效，
   别的账号拿同一个码会被拒。这里只验真伪，不做功能门控（内测全功能开放）。 */

/**
 * 规范化授权码：剔掉所有非字母数字、转大写，再按 MOGAO-4-4-4 重新拼。
 * 人工抄码常漏连字符或多打空格，这样都能过；只有 16 位且以 MOGAO 开头才算数。
 */
create or replace function nf_license_norm(p_code text) returns text
language sql immutable as $$
  select case
    when length(v) = 17 and left(v, 5) = 'MOGAO'
      then 'MOGAO-' || substr(v, 6, 4) || '-' || substr(v, 10, 4) || '-' || substr(v, 14, 4)
    else null
  end
  from (
    select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) as v
  ) t
$$;

/**
 * 兑换 / 验签：把授权码绑到当前账号，返回该码的套餐信息。
 * 未登录、码不存在、已撤销、已过期、已被别的账号占用都会拒绝。
 * 同一账号重复兑换同一个码是幂等的，返回同样的结果。
 */
create or replace function nf_license_redeem(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; c text; l nf_licenses%rowtype;
begin
  u := nf_need_uid();
  c := nf_license_norm(p_code);
  if c is null or c !~ '^MOGAO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$' then
    raise exception '授权码格式不对' using errcode = '22023';
  end if;
  select * into l from nf_licenses where code = c;
  if not found then raise exception '授权码不存在' using errcode = '22023'; end if;
  if l.revoked_at is not null then raise exception '授权码已撤销' using errcode = '42501'; end if;
  if l.expires_at is not null and l.expires_at < now() then
    raise exception '授权码已过期' using errcode = '42501';
  end if;
  if l.bound_to is not null and l.bound_to <> u then
    raise exception '授权码已被其他账号使用' using errcode = '42501';
  end if;
  if l.bound_to is null then
    update nf_licenses set bound_to = u where code = c;
  end if;
  return jsonb_build_object(
    'ok', true,
    'code', c,
    'plan', l.plan,
    'seats', l.seats,
    'expiresAt', l.expires_at,
    'note', l.note);
end $$;

/**
 * 查当前账号的有效授权：换设备登录后用它恢复套餐显示。
 * 未登录返回 {valid:false}；已登录但没码，也是 {valid:false}；都不报错。
 * 只有当码已撤销或过期时才标 valid:false，让前端有依据提示。
 */
create or replace function nf_license_status() returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; l nf_licenses%rowtype;
begin
  u := nf_uid();
  if u is null then return jsonb_build_object('valid', false, 'reason', 'signed_out'); end if;
  select * into l from nf_licenses where bound_to = u
   and revoked_at is null and (expires_at is null or expires_at >= now())
   order by issued_at desc limit 1;
  if not found then return jsonb_build_object('valid', false, 'reason', 'none'); end if;
  return jsonb_build_object(
    'valid', true, 'code', l.code, 'plan', l.plan, 'seats', l.seats,
    'expiresAt', l.expires_at, 'note', l.note);
end $$;

/* ---- 只读分享上云（阶段 D 23）：token 即能力凭证，读匿名、写 / 作废要登录 ---- */
create or replace function nf_share_put(
  p_token text, p_project_title text, p_by text, p_doc jsonb, p_doc_version int
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; owner uuid; payload text;
begin
  u := nf_need_uid();
  if p_token is null or p_token !~ '^[2-9a-hj-km-np-z]{16}$' then
    raise exception '链接码格式不对' using errcode = '22023';
  end if;
  if p_doc is null or p_doc = '{}'::jsonb then
    raise exception '分享内容是空的' using errcode = '22023';
  end if;
  payload := p_doc::text;
  if octet_length(payload) > 524288 then
    raise exception '这份设定集太大，分享不了（上限 512 KB）' using errcode = '22023';
  end if;
  select owner_id into owner from nf_shares where token = p_token;
  -- token 撞了只能是极小的概率，但撞到别人的链接绝不能覆盖
  if owner is not null and owner <> u then
    raise exception '这条链接已存在' using errcode = '23505';
  end if;
  insert into nf_shares(token, owner_id, project_title, by_who, doc, doc_version, revoked_at)
  values (p_token, u, coalesce(p_project_title, '未命名作品'), coalesce(nullif(btrim(p_by), ''), '作者'),
          p_doc, coalesce(p_doc_version, 1), null)
  on conflict (token) do update set
    project_title = excluded.project_title, by_who = excluded.by_who, doc = excluded.doc,
    doc_version = excluded.doc_version, revoked_at = null, created_at = now();
  return jsonb_build_object('ok', true, 'token', p_token);
end $$;

create or replace function nf_share_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s nf_shares%rowtype;
begin
  if p_token is null or p_token !~ '^[2-9a-hj-km-np-z]{16}$' then
    return jsonb_build_object('ok', false, 'reason', 'missing');
  end if;
  select * into s from nf_shares where token = p_token;
  if s.token is null then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  if s.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if s.doc_version <> 1 then return jsonb_build_object('ok', false, 'reason', 'bad-version'); end if;
  if jsonb_typeof(s.doc) <> 'object' or not (s.doc ? 'sections') then
    return jsonb_build_object('ok', false, 'reason', 'broken');
  end if;
  return jsonb_build_object('ok', true, 'doc', s.doc, 'docVersion', s.doc_version,
    'projectTitle', s.project_title, 'by', s.by_who, 'createdAt', s.created_at, 'views', s.views);
end $$;

create or replace function nf_share_view(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update nf_shares set views = views + 1 where token = p_token and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

create or replace function nf_share_revoke(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; owner uuid;
begin
  u := nf_need_uid();
  select owner_id into owner from nf_shares where token = p_token;
  if owner is null then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  if owner <> u then raise exception '只能作废自己发的链接' using errcode = '42501'; end if;
  update nf_shares set revoked_at = now() where token = p_token and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function nf_license_redeem(text) to anon;
grant execute on function nf_license_status() to anon;
grant execute on function nf_share_put(text, text, text, jsonb, int) to anon;
grant execute on function nf_share_get(text) to anon;
grant execute on function nf_share_view(text) to anon;
grant execute on function nf_share_revoke(text) to anon;
grant execute on function nf_me() to anon;
grant execute on function nf_set_email(text) to anon;
grant execute on function nf_change_password(text, text) to anon;
grant execute on function nf_reset_confirm(text, text, text) to anon;
grant execute on function nf_delete_account(text, text) to anon;
