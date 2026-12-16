-- Djekkoi Farm. Apply once on a new Supabase Free project.
begin;
create extension if not exists pg_net;
create extension if not exists pg_cron;
create schema farm_chat;
revoke all on schema farm_chat from public, anon, authenticated;
set local search_path = farm_chat, public;

create table farm_chat.rooms (
  id uuid primary key default gen_random_uuid(),
  buyer text not null,
  seller text not null check (seller <> buyer),
  names jsonb not null,
  product text not null,
  variety text not null,
  created_at timestamptz not null default now(),
  last_at timestamptz,
  last_body text,
  last_sender text
);
create unique index one_pair on farm_chat.rooms (least(buyer,seller), greatest(buyer,seller));
create index by_buyer on farm_chat.rooms(buyer,last_at desc);
create index by_seller on farm_chat.rooms(seller,last_at desc);

create table farm_chat.messages (
  id bigint generated always as identity primary key,
  room uuid not null references farm_chat.rooms,
  sender text not null,
  body text not null check (length(body) between 1 and 1000 and body ~ '[^[:space:]]'),
  sent_at timestamptz not null default clock_timestamp()
);
create index by_room on farm_chat.messages(room,id);
create table farm_chat.devices (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$'),
  owner text not null,
  updated timestamptz not null default now()
);
create index by_owner on farm_chat.devices(owner);
create table farm_chat.feeds (owner text primary key, topic uuid not null default gen_random_uuid());

-- Only the function owner can touch these tables, even if exposed by mistake.
alter table farm_chat.rooms enable row level security;
alter table farm_chat.messages enable row level security;
alter table farm_chat.devices enable row level security;
alter table farm_chat.feeds enable row level security;

-- Firebase JWTs without custom claims run as anon. The gateway verifies the
-- signature; require the exact Firebase issuer + audience + nonempty subject.
create function public.farm_identity() returns text
language plpgsql stable security definer set search_path = '' as $$
declare j jsonb := auth.jwt();
begin
  if j->>'iss' is distinct from 'https://securetoken.google.com/djekkoi-farm'
     or j->>'aud' is distinct from 'djekkoi-farm'
     or j->>'email_verified' is distinct from 'true'
     or nullif(j->>'sub','') is null or length(j->>'sub') > 128 then
    raise insufficient_privilege;
  end if;
  return j->>'sub';
end $$;

create function public.farm_feed() returns uuid
language plpgsql security definer set search_path = '' as $$
declare me text := public.farm_identity();
begin
  insert into farm_chat.feeds(owner) values(me) on conflict do nothing;
  return (select topic from farm_chat.feeds where owner = me);
end $$;

create function public.farm_device(p_token text, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare me text := public.farm_identity();
begin
  if p_remove then
    delete from farm_chat.devices where token = p_token and owner = me;
  else
    insert into farm_chat.devices(token,owner) values(p_token,me)
    on conflict(token) do update set owner = me, updated = now();
    delete from farm_chat.devices where owner = me and token in
      (select token from farm_chat.devices where owner = me order by updated desc offset 10);
  end if;
end $$;

create function farm_chat.summary(r farm_chat.rooms) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'participants', array[r.buyer,r.seller], 'participantNames', r.names,
    'productId', r.product, 'productName', r.variety, 'createdAt', r.created_at,
    'lastMessage', r.last_body, 'lastMessageAt', r.last_at, 'lastSenderId', r.last_sender))
$$;

-- Called only by the Edge Function after checking the Firestore listing.
create function public.farm_open(p_buyer text, p_seller text, p_buyer_name text,
  p_seller_name text, p_product text, p_variety text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r farm_chat.rooms;
begin
  insert into farm_chat.rooms(buyer,seller,names,product,variety)
  values(p_buyer,p_seller,jsonb_build_object(p_buyer,left(p_buyer_name,100),
    p_seller,left(p_seller_name,100)),p_product,left(p_variety,150))
  on conflict do nothing;
  select * into strict r from farm_chat.rooms
  where (buyer=p_buyer and seller=p_seller) or (buyer=p_seller and seller=p_buyer);
  return farm_chat.summary(r);
end $$;

create function public.farm_rooms(p_room uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text := public.farm_identity();
begin
  return (select coalesce(jsonb_agg(farm_chat.summary(r) order by r.last_at desc),'[]')
    from farm_chat.rooms r where me in (r.buyer,r.seller)
      and ((p_room is null and r.last_at is not null) or r.id=p_room));
end $$;

create function farm_chat.message_json(m farm_chat.messages) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',m.id::text,'senderId',m.sender,'text',m.body,'createdAt',m.sent_at)
$$;
create function public.farm_messages(p_room uuid, p_after bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text := public.farm_identity();
begin
  if not exists(select from farm_chat.rooms where id=p_room and me in (buyer,seller)) then
    raise insufficient_privilege;
  end if;
  return (select coalesce(jsonb_agg(farm_chat.message_json(m) order by m.id),'[]')
    from (select * from farm_chat.messages where room=p_room and id>p_after order by id limit 200) m);
end $$;

create function public.farm_send(p_room uuid,p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text := public.farm_identity(); m farm_chat.messages;
begin
  -- Serialize writers before allocating IDs so incremental reads never skip a commit.
  perform 1 from farm_chat.rooms where id=p_room and me in (buyer,seller) for update;
  if not found then raise insufficient_privilege; end if;
  insert into farm_chat.messages(room,sender,body) values(p_room,me,btrim(p_text)) returning * into m;
  update farm_chat.rooms set last_at=m.sent_at, last_body=m.body, last_sender=me where id=p_room;
  return farm_chat.message_json(m);
end $$;

-- Durable Expo delivery queue. No token or message text goes in the webhook.
create table farm_chat.jobs (
  id bigint generated always as identity primary key,
  message_id bigint not null references farm_chat.messages,
  token text not null references farm_chat.devices on delete cascade,
  recipient text not null,
  due timestamptz not null default now(),
  attempts int not null default 0,
  ticket text,
  unique(message_id,token)
);
alter table farm_chat.jobs enable row level security;
create index jobs_due on farm_chat.jobs(due);

create function farm_chat.wake() returns void
language plpgsql security definer set search_path = '' as $$
declare endpoint text; secret text;
begin
  if not exists(select from farm_chat.jobs where due<=now()) then return; end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name='farm_chat_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name='farm_chat_hook';
  if endpoint is null or length(coalesce(secret,''))<32 then
    raise warning 'Configure farm_chat_url and farm_chat_hook in Vault';
    return;
  end if;
  if endpoint !~ '^https://[a-z0-9-]+\.supabase\.co/functions/v1/chat$' then
    raise warning 'Invalid farm_chat_url';
    return;
  end if;
  perform net.http_post(url:=endpoint, headers:=jsonb_build_object(
    'Content-Type','application/json','x-chat-hook',secret),
    body:='{"action":"deliver"}'::jsonb, timeout_milliseconds:=30000);
exception when others then
  raise warning 'Push dispatch deferred (%)',sqlstate;
end $$;

create function farm_chat.after_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target text; feed uuid;
begin
  select case when new.sender=buyer then seller else buyer end into strict target
  from farm_chat.rooms where id=new.room;
  -- Empty invalidation signals only. Clients always reload via authenticated RPC.
  for feed in select topic from farm_chat.feeds where owner in (new.sender,target) loop
    begin
      perform realtime.send('{}'::jsonb,'refresh','farm:'||feed::text,false);
    exception when others then
      raise warning 'Broadcast unavailable (%)',sqlstate;
    end;
  end loop;
  insert into farm_chat.jobs(message_id,token,recipient)
    select new.id,token,target from farm_chat.devices where owner=target;
  if found then perform farm_chat.wake(); end if;
  return new;
end $$;
create trigger new_chat_message after insert on farm_chat.messages
for each row execute function farm_chat.after_message();

create function public.farm_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  delete from farm_chat.jobs j where (j.attempts>=5 and j.due<=now())
    or not exists(select from farm_chat.devices d where d.token=j.token and d.owner=j.recipient);
  with batch as (
    select id from farm_chat.jobs where due<=now() order by due limit 100 for update skip locked
  ), leased as (
    update farm_chat.jobs j set attempts=attempts+1,
      due=now()+interval '2 minutes' * (attempts+1)
    from batch where j.id=batch.id returning j.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id::text,'token',l.token,
    'ticket',l.ticket,'room',m.room,'title',r.names->>m.sender,'body',left(m.body,150))),'[]')
  into result from leased l join farm_chat.messages m on m.id=l.message_id
    join farm_chat.rooms r on r.id=m.room;
  return result;
end $$;

create function public.farm_finish(p_results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare result jsonb; job farm_chat.jobs;
begin
  for result in select value from jsonb_array_elements(p_results) loop
    select * into job from farm_chat.jobs where id=(result->>'id')::bigint for update;
    if not found then continue; end if;
    if result->>'status'='DeviceNotRegistered' then
      delete from farm_chat.devices where token=job.token and owner=job.recipient;
    elsif result->>'ticket' is not null then
      update farm_chat.jobs set ticket=result->>'ticket', attempts=0, due=now()+interval '15 minutes'
        where id=job.id;
    else
      delete from farm_chat.jobs where id=job.id;
    end if;
  end loop;
end $$;

-- No Edge invocation on idle ticks. Keep the queue retryable after a network outage.
select cron.schedule('farm-chat-delivery','*/2 * * * *','select farm_chat.wake()');

revoke execute on all functions in schema farm_chat from public, anon, authenticated;
revoke all on function public.farm_identity() from public, anon, authenticated;
grant execute on function public.farm_identity() to anon, authenticated;
revoke all on function public.farm_feed() from public, anon, authenticated;
grant execute on function public.farm_feed() to anon, authenticated;
revoke all on function public.farm_device(text,boolean) from public, anon, authenticated;
grant execute on function public.farm_device(text,boolean) to anon, authenticated;
revoke all on function public.farm_rooms(uuid) from public, anon, authenticated;
grant execute on function public.farm_rooms(uuid) to anon, authenticated;
revoke all on function public.farm_messages(uuid,bigint) from public, anon, authenticated;
grant execute on function public.farm_messages(uuid,bigint) to anon, authenticated;
revoke all on function public.farm_send(uuid,text) from public, anon, authenticated;
grant execute on function public.farm_send(uuid,text) to anon, authenticated;
revoke all on function public.farm_open(text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.farm_open(text,text,text,text,text,text) to service_role;
revoke all on function public.farm_claim() from public, anon, authenticated;
grant execute on function public.farm_claim() to service_role;
revoke all on function public.farm_finish(jsonb) from public, anon, authenticated;
grant execute on function public.farm_finish(jsonb) to service_role;
commit;
