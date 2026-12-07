/* 小说工坊服务端 schema。通用实体表，加表不改 DDL。 */
/* 账号：只用用户名 + 密码，不收集邮箱（也就不需要 SMTP） */
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);
/* 用户名不区分大小写地唯一：Alice 和 alice 算一个人 */
create unique index if not exists users_username_lower on users (lower(username));

create table if not exists projects (
  gid uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id),
  title text not null,
  rev bigint not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists members (
  project_gid uuid not null references projects(gid) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner','editor','reader')),
  created_at timestamptz not null default now(),
  primary key (project_gid, user_id)
);

create table if not exists invites (
  code text primary key,
  project_gid uuid not null references projects(gid) on delete cascade,
  role text not null check (role in ('editor','reader')),
  expires_at timestamptz not null,
  used_by uuid,
  used_at timestamptz
);

/* 21 张小表都进 entities：payload 是行 JSON（不含本地数字 id） */
create table if not exists entities (
  project_gid uuid not null references projects(gid) on delete cascade,
  tbl text not null,
  gid uuid not null,
  rev bigint not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  primary key (project_gid, tbl, gid)
);
create index if not exists entities_rev_idx on entities (project_gid, rev);

/* 正文单独存，避免列表同步带全文 */
create table if not exists bodies (
  project_gid uuid not null references projects(gid) on delete cascade,
  chapter_gid uuid not null,
  rev bigint not null,
  content text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (project_gid, chapter_gid)
);

create table if not exists audit (
  id bigserial primary key,
  project_gid uuid not null,
  at timestamptz not null default now(),
  user_id uuid,
  action text not null,
  detail jsonb
);
create index if not exists audit_project_idx on audit (project_gid, at desc);

/* 幂等：同一个 opId 只应用一次 */
create table if not exists applied_ops (
  op_id text not null,
  project_gid uuid not null,
  rev bigint not null,
  at timestamptz not null default now(),
  primary key (op_id, project_gid)
);
/* 删除墓碑：删掉的行留一条，挡住「离线太久、手里还是旧稿」的设备把它推回来复活 */
create table if not exists tombstones (
  project_gid uuid not null references projects(gid) on delete cascade,
  tbl text not null,
  gid uuid not null,
  at bigint not null,
  primary key (project_gid, tbl, gid)
);
