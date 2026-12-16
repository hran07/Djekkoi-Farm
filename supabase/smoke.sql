-- Run from SQL Editor as postgres. No real users or outbound requests.
begin;
set local role anon;
do $$
begin
  perform set_config('request.jwt.claims','{}',true);
  begin
    perform public.farm_rooms();
    raise exception 'Unsigned caller was allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.farm_claim();
    raise exception 'Client could read the delivery queue';
  exception when insufficient_privilege then null; end;
  begin
    perform public.farm_open('a','b','A','B','x','Fish');
    raise exception 'Client could create arbitrary rooms';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare
  jwt jsonb := '{"email_verified":true,"iss":"https://securetoken.google.com/djekkoi-farm","aud":"djekkoi-farm"}';
  a text:=gen_random_uuid()::text; b text:=gen_random_uuid()::text;
  room uuid; msg jsonb; jobs jsonb; tok text:='ExpoPushToken['||gen_random_uuid()||']';
begin
  perform set_config('request.jwt.claims',(jwt||jsonb_build_object('sub',a))::text,true);
  set local role anon;
  assert public.farm_identity()=a;
  assert public.farm_rooms()='[]'::jsonb;
  reset role;
  room := (public.farm_open(a,b,'A','B','one','Kohaku')->>'id')::uuid;
  assert room=(public.farm_open(b,a,'B','A','two','Showa')->>'id')::uuid;
  assert public.farm_rooms()='[]'::jsonb;
  assert public.farm_feed()=public.farm_feed();
  perform public.farm_device(tok);
  perform set_config('request.jwt.claims',(jwt||jsonb_build_object('sub',b))::text,true);
  perform public.farm_device(tok,true);
  perform public.farm_device('ExponentPushToken['||gen_random_uuid()||']');
  msg:=public.farm_send(room,' Halo ');
  assert msg->>'senderId'=b and msg->>'text'='Halo';
  assert public.farm_messages(room)->0=msg;
  assert public.farm_messages(room,(msg->>'id')::bigint)='[]'::jsonb;
  assert public.farm_rooms()->0->>'lastMessage'='Halo';
  begin
    perform public.farm_send(room,repeat('x',1001));
    raise exception 'Length check failed';
  exception when check_violation then null; end;
  perform set_config('request.jwt.claims',(jwt||jsonb_build_object('sub','other'))::text,true);
  assert public.farm_rooms(room)='[]'::jsonb;
  begin
    perform public.farm_send(room,'forbidden');
    raise exception 'Unauthorized message';
  exception when insufficient_privilege then null; end;
  begin
    perform public.farm_messages(room);
    raise exception 'Unauthorized read';
  exception when insufficient_privilege then null; end;
  assert (select count(*)=1 from farm_chat.jobs where message_id=(msg->>'id')::bigint and token=tok);
  -- Isolate the test batch inside this rolled-back transaction.
  update farm_chat.jobs set due=now()+interval '1 day' where token<>tok;
  jobs:=public.farm_claim();
  assert jsonb_array_length(jobs)=1 and jobs->0->>'token'=tok;
  assert public.farm_claim()='[]'::jsonb;
  perform public.farm_finish(jsonb_build_array(jsonb_build_object('id',jobs->0->>'id','ticket','demo')));
  update farm_chat.jobs set due=now() where token=tok;
  jobs:=public.farm_claim();
  assert jobs->0->>'ticket'='demo';
  perform public.farm_finish(jsonb_build_array(jsonb_build_object('id',jobs->0->>'id','status','DeviceNotRegistered')));
  assert not exists(select from farm_chat.devices where token=tok);
end $$;
rollback;