-- Tenant isolation + permission check. Run: npm run db:test
-- One DO block that always ends by raising, so every change is rolled back (safe on any DB).
-- Success = the error message 'isolation: all checks passed'. Anything else is a failed check.
-- Extend this file whenever a new org-scoped table is added.

do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); -- member of org A with the plain "Member" role
  d uuid := gen_random_uuid(); -- platform admin, member of nothing
  org_a uuid;
  org_b uuid;
  n int;
  v_text text;
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'a@isolation.test', 'authenticated', 'authenticated'),
    (b, 'b@isolation.test', 'authenticated', 'authenticated'),
    (c, 'c@isolation.test', 'authenticated', 'authenticated'),
    (d, 'd@isolation.test', 'authenticated', 'authenticated');
  insert into public.platform_admins (user_id) values (d);

  -- as A: create org A
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  org_a := public.create_org('Org A', 'iso-org-a');
  reset role;

  -- as B: create org B
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  org_b := public.create_org('Org B', 'iso-org-b');
  reset role;
  -- New orgs get every module by default; this test switches them on one by one, so start from none.
  select count(*) into n from public.org_modules where org_id = org_a;       assert n > 5, 'new org gets the default modules';
  delete from public.org_modules where org_id in (org_a, org_b);
  -- Roles are per org: a new org got copies of the templates (owner + admin); add a plain member role to each
  select count(*) into n from public.roles where org_id = org_a;            assert n = 2, 'a new org gets the template roles';
  insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Mitglied", "en": "Member"}', '{}'), (org_b, '{"de": "Mitglied", "en": "Member"}', '{}');
  insert into public.org_modules (org_id, module_key) values (org_a, 'events');

  -- A subscribes to member.joined (as postgres here; the app does it via RLS as the owner)
  insert into public.event_subscriptions (org_id, name, channel, event_types, config)
  values (org_a, 'Hook', 'webhook', '{member.joined}', '{"url": "https://example.com/hook"}');

  -- C joins A as Member (bypassing invites, as postgres)
  insert into public.org_members (org_id, user_id, role_id)
  select org_a, c, id from public.roles where org_id = org_a and name ->> 'en' = 'Member';

  -- payments: one paid order in A (written server-side, as the service role would)
  insert into public.org_modules (org_id, module_key) values (org_a, 'payments');
  insert into public.pay_orders (org_id, amount_total, source_module, status) values (org_a, 1000, 'test', 'paid');

  select count(*) into n from public.event_deliveries d join public.hub_events e on e.id = d.event_id
    where e.org_id = org_a and e.type = 'member.joined';                     assert n >= 1, 'member.joined should fan out to the subscription';

  -- in-app notifications: one for A about A's org (as the worker would write it)
  insert into public.notifications (user_id, org_id, event_id)
  select a, org_a, id from public.hub_events where org_id = org_a order by id limit 1;

  -- B must not see anything of A
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.orgs;                                   assert n = 1, 'B sees other orgs';
  select count(*) into n from public.org_members where org_id = org_a;       assert n = 0, 'B sees members of A';
  select count(*) into n from public.org_modules where org_id = org_a;       assert n = 0, 'B sees modules of A';
  select count(*) into n from public.audit_log where org_id = org_a;         assert n = 0, 'B sees activity of A';
  select count(*) into n from public.profiles where id = a;                  assert n = 0, 'B sees profile of A';
  select count(*) into n from public.pay_orders where org_id = org_a;        assert n = 0, 'B sees orders of A';
  select count(*) into n from public.hub_events where org_id = org_a;            assert n = 0, 'B sees events of A';
  select count(*) into n from public.notifications;                          assert n = 0, 'B sees notifications of A';
  update public.notifications set read_at = now();
  get diagnostics n = row_count;                                             assert n = 0, 'B marked A''s notification read';
  select count(*) into n from public.event_subscriptions where org_id = org_a; assert n = 0, 'B sees subscriptions of A';
  begin
    perform public.claim_event_deliveries(10);
    assert false, 'a user claimed deliveries';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.emit_event(org_a, 'order.paid', '{}');
    assert false, 'a user forged an event';
  exception when insufficient_privilege then null;
  end;
  update public.orgs set name = 'hacked' where id = org_a;
  get diagnostics n = row_count;                                             assert n = 0, 'B renamed org A';
  begin
    insert into public.org_modules (org_id, module_key) values (org_a, 'crm');
    assert false, 'B enabled a module in A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.org_modules (org_id, module_key) values (org_b, 'crm');
    assert false, 'an owner enabled a module (platform admins only)';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.roles (name, permissions) values ('{"de": "Böse"}', '{*}');
    assert false, 'non-admin created a role';
  exception when insufficient_privilege then null;
  end;
  update public.roles set permissions = '{payments.view}' where org_id is null and name ->> 'en' = 'Admin';
  get diagnostics n = row_count;                                             assert n = 0, 'non-admin edited a template role';
  update public.roles set permissions = '{*}' where org_id = org_a;
  get diagnostics n = row_count;                                             assert n = 0, 'B edited roles of A';
  assert not public.has_perm(org_a, 'events.view'), 'B has a permission in A';
  reset role;

  -- Org roles: A's owner edits A's roles, the owner role is fixed, a role never gets more than its editor has
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Kasse", "en": "Box office"}', '{tickets.scan}');
  update public.roles set permissions = '{tickets.scan,events.view}' where org_id = org_a and name ->> 'en' = 'Box office';
  get diagnostics n = row_count;                                             assert n = 1, 'the owner edits an org role';
  update public.roles set permissions = '{events.view}' where org_id = org_a and is_owner;
  get diagnostics n = row_count;                                             assert n = 0, 'the owner role is fixed';
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Teamleitung", "en": "Team lead"}', '{org.members.manage}');
  update public.org_members set role_id = (select id from public.roles where org_id = org_a and name ->> 'en' = 'Team lead') where org_id = org_a and user_id = c;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Alles"}', '{*}');
    assert false, 'a role got more than its editor has';
  exception when raise_exception then null; end;
  insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Team 2"}', '{org.members.manage}');
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  update public.org_members set role_id = (select id from public.roles where org_id = org_a and name ->> 'en' = 'Member') where org_id = org_a and user_id = c;
  delete from public.roles where org_id = org_a and name ->> 'de' in ('Kasse', 'Teamleitung', 'Team 2');

  -- C (plain Member) can see A but not manage it
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.orgs;                                   assert n = 1, 'C should see org A';
  select count(*) into n from public.profiles;                               assert n = 2, 'C should see self + A';
  select count(*) into n from public.audit_log;                              assert n = 0, 'C sees activity without org.audit.view';
  select count(*) into n from public.pay_orders;                             assert n = 0, 'C sees orders without payments.view';
  select count(*) into n from public.event_subscriptions;                    assert n = 0, 'C sees subscriptions without permission';
  begin
    insert into public.pay_orders (org_id, amount_total, source_module) values (org_a, 1, 'test');
    assert false, 'a member wrote an order directly';
  exception when insufficient_privilege then null;
  end;
  update public.orgs set name = 'renamed' where id = org_a;
  get diagnostics n = row_count;                                             assert n = 0, 'C renamed org without permission';
  update public.org_members set role_id = (select id from public.roles where org_id = org_a and name ->> 'en' = 'Admin') where user_id = c;
  get diagnostics n = row_count;                                             assert n = 0, 'C promoted themselves';
  begin
    perform public.save_integration(org_a, 'resend', '{}', 'secret');
    assert false, 'C saved an integration';
  exception when raise_exception then null;
  end;
  begin
    perform public.get_integration_secret(org_a, 'resend');
    assert false, 'C read a secret';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- A (owner): can't remove the last owner; audit trail exists
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.audit_log where org_id = org_a;         assert n = 0, 'only platform admins read the change log';
  select count(*) into n from public.pay_orders;                             assert n = 1, 'owner should see orders';
  select count(*) into n from public.notifications;                          assert n = 1, 'A sees own notification';
  update public.notifications set read_at = now();
  get diagnostics n = row_count;                                             assert n = 1, 'A marks own notification read';
  begin
    insert into public.notifications (user_id, event_id) select b, id from public.hub_events limit 1;
    assert false, 'A wrote a notification for someone else';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.event_subscriptions;                    assert n = 1, 'owner should see subscriptions';
  select count(*) into n from public.event_deliveries;                       assert n >= 1, 'owner should see deliveries';
  begin
    update public.pay_orders set status = 'refunded' where org_id = org_a;
    assert false, 'owner changed an order directly';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.org_members where user_id = a and org_id = org_a;
    assert false, 'last owner could leave';
  exception when raise_exception then null;
  end;
  perform public.save_integration(org_a, 'resend', '{"from":"x@y.z"}', 'secret-1');
  reset role;
  assert public.get_integration_secret(org_a, 'resend') = 'secret-1', 'secret round-trip failed';

  -- worker functions (as the service role would): claim, fail with backoff, succeed
  select count(*) into n from public.claim_event_deliveries(100);            assert n >= 1, 'worker should claim due deliveries';
  select count(*) into n from public.claim_event_deliveries(100);            assert n = 0, 'claimed deliveries are leased';
  perform public.finish_event_delivery(id, false, 'boom') from public.event_deliveries where org_id = org_a;
  select count(*) into n from public.event_deliveries where org_id = org_a and status = 'pending' and next_attempt_at > now();
                                                                             assert n >= 1, 'failed delivery should be retried later';

  -- Non-admins can't use admin powers
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.admin_users();                          assert n = 0, 'non-admin listed users';
  begin
    insert into public.platform_admins (user_id) values (a);
    assert false, 'owner made themselves platform admin';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.orgs set slug = 'iso-renamed' where id = org_a;
    assert false, 'owner changed the org address';
  exception when raise_exception then null;
  end;
  begin
    perform public.admin_delete_user(b);
    assert false, 'non-admin deleted a user';
  exception when raise_exception then null;
  end;
  delete from public.orgs where id = org_b;
  get diagnostics n = row_count;                                             assert n = 0, 'non-admin deleted an org';
  reset role;

  -- Platform admin sees and manages everything
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.orgs where id in (org_a, org_b);        assert n = 2, 'admin should see all orgs';
  select count(*) into n from public.audit_log where org_id = org_a;         assert n >= 3, 'admin should read the change log';
  select count(*) into n from public.admin_users() where id in (a, b, c, d); assert n = 4, 'admin should list users';
  assert public.has_perm(org_b, 'org.members.manage'), 'admin should have every permission';
  update public.orgs set slug = 'iso-org-b2' where id = org_b;
  get diagnostics n = row_count;                                             assert n = 1, 'admin should change the address';
  insert into public.org_members (org_id, user_id, role_id)
  select org_b, c, id from public.roles where org_id = org_b and name ->> 'en' = 'Member';
  insert into public.roles (name, permissions) values ('{"de": "Kassenwart", "en": "Treasurer"}', '{payments.*}');
  update public.roles set permissions = '{payments.view}' where name ->> 'en' = 'Treasurer';
  get diagnostics n = row_count;                                             assert n = 1, 'admin should edit roles';
  delete from public.roles where is_owner;
  get diagnostics n = row_count;                                             assert n = 0, 'owner role must not be deletable';
  begin
    delete from public.platform_admins where user_id = d;
    get diagnostics n = row_count;                                           assert n = 0, 'admin removed themselves';
  end;
  begin
    perform public.admin_delete_user(b);                                     -- b is the only owner of org B
    assert false, 'deleted the last owner of an org';
  exception when raise_exception then null;
  end;
  -- soft delete: admin moves org A to the trash
  assert public.soft_delete('public.orgs', org_a), 'admin should soft-delete an org';
  select count(*) into n from public.orgs where id = org_a;                  assert n = 1, 'admin still sees the deleted org (trash)';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.orgs where id = org_a;                  assert n = 0, 'owner no longer sees a deleted org';
  assert not public.has_perm(org_a, 'org.settings.manage'), 'no rights in a deleted org';
  select count(*) into n from public.org_members where org_id = org_a;       assert n = 0, 'members of a deleted org are hidden';
  begin
    perform public.restore_deleted('public.orgs', org_a);
    assert false, 'owner restored without permission';
  exception when raise_exception then null;
  end;
  begin
    perform public.soft_delete('public.orgs', org_b);
    assert false, 'non-admin soft-deleted an org';
  exception when raise_exception then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert public.restore_deleted('public.orgs', org_a), 'admin should restore';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.orgs where id = org_a;                  assert n = 1, 'restored org is back for its owner';
  reset role;

  -- Events module: A (owner, module on) manages; C (Member, no events.view) and B see nothing; anon sees published only
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.events (org_id, title, slug, starts_at, status) values
    (org_a, 'Draft', 'draft', now() + interval '7 days', 'draft'),
    (org_a, 'Live', 'live', now() + interval '7 days', 'published');
  select count(*) into n from public.events where org_id = org_a;            assert n = 2, 'owner sees own events';
  begin
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'Dup', 'live', now());
    assert false, 'slug must be unique per org';
  exception when unique_violation then null; end;
  perform public.soft_delete('public.events', (select id from public.events where org_id = org_a and slug = 'draft'));
  insert into public.events (org_id, title, slug, starts_at) values (org_a, 'Draft again', 'draft', now()); -- deleted slug reusable
  reset role;
  select count(*) into n from public.hub_events where org_id = org_a and type = 'event.published'; assert n = 1, 'publishing emits event.published';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.events where org_id = org_a;            assert n = 0, 'B sees events of A';
  begin
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'X', 'x', now());
    assert false, 'B must not create events in A';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.events where org_id = org_a;            assert n = 0, 'Member without events.view sees events';
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;
  select count(*) into n from public.events where org_id = org_a;            assert n = 1, 'anon sees only the published event';
  begin
    perform created_by from public.events limit 1;
    assert false, 'anon must not read audit columns';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.orgs where id = org_a;                  assert n = 1, 'anon resolves a live org';
  reset role;
  delete from public.org_modules where org_id = org_a and module_key = 'events';
  set local role anon;
  select count(*) into n from public.events where org_id = org_a;            assert n = 0, 'module off hides public events';
  reset role;

  -- CRM: A (owner) manages contacts + notes; B and C (no crm.view) see nothing; anon nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'crm');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.contacts (org_id, first_name, email, tags) values (org_a, 'Max', 'max@x.de', '{vip}'), (org_a, 'Erika', 'erika@x.de', '{}');
  select count(*) into n from public.contacts where org_id = org_a and tags @> '{vip}'; assert n = 1, 'tag filter';
  begin
    insert into public.contacts (org_id, email) values (org_a, 'max@x.de');
    assert false, 'contact email must be unique per org';
  exception when unique_violation then null; end;
  begin
    insert into public.contacts (org_id, phone) values (org_a, '123');
    assert false, 'contact needs a name, company or email';
  exception when check_violation then null; end;
  insert into public.contact_notes (org_id, contact_id, body) select org_a, id, 'Hallo' from public.contacts where email = 'max@x.de';
  perform public.soft_delete('public.contacts', (select id from public.contacts where email = 'erika@x.de'));
  insert into public.contacts (org_id, email) values (org_a, 'erika@x.de'); -- deleted email reusable
  reset role;
  select count(*) into n from public.hub_events where org_id = org_a and type = 'contact.created'; assert n = 1, 'single insert emits contact.created';
  select count(*) into n from public.hub_events where org_id = org_a and type = 'contacts.imported'; assert n = 1, 'bulk insert emits one contacts.imported';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.contacts where org_id = org_a;          assert n = 0, 'B sees contacts of A';
  select count(*) into n from public.contact_notes where org_id = org_a;     assert n = 0, 'B sees notes of A';
  begin
    insert into public.contacts (org_id, email) values (org_a, 'b@x.de');
    assert false, 'B must not create contacts in A';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.contacts where org_id = org_a;          assert n = 0, 'Member without crm.view sees contacts';
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;
  begin
    perform 1 from public.contacts limit 1;
    assert false, 'anon must not read contacts';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Custom fields: owner defines, members read, B sees nothing, values must be an object
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.custom_fields (org_id, entity, key, label, type) values (org_a, 'contacts', 'member_no', 'Mitgliedsnr.', 'text');
  update public.contacts set custom = '{"member_no": "42"}' where org_id = org_a and email = 'max@x.de';
  begin
    update public.contacts set custom = '[]' where org_id = org_a and email = 'max@x.de';
    assert false, 'custom must be a json object';
  exception when check_violation then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.custom_fields where org_id = org_a;     assert n = 0, 'B sees custom fields of A';
  begin
    insert into public.custom_fields (org_id, entity, key, label, type) values (org_a, 'contacts', 'x', 'X', 'text');
    assert false, 'B must not define fields in A';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Tickets: quota can't be oversold, scan needs tickets.scan, anon sees types of published events only
  insert into public.org_modules (org_id, module_key) values (org_a, 'tickets'), (org_a, 'events');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.ticket_types (org_id, event_id, name, price, quota)
    select org_a, id, 'Normal', 1500, 2 from public.events where org_id = org_a and slug = 'live';
  reset role;
  declare
    v_ev uuid := (select id from public.events where org_id = org_a and slug = 'live');
    v_type uuid := (select id from public.ticket_types where event_id = (select id from public.events where org_id = org_a and slug = 'live'));
    v_order uuid;
    v_code text;
    v_res text;
  begin
    insert into public.pay_orders (org_id, amount_total, source_module) values (org_a, 3000, 'tickets') returning id into v_order;
    set local role service_role;
    perform public.reserve_tickets(v_order, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_type, 'holder_name', 'Max'), jsonb_build_object('type_id', v_type)), 30);
    begin
      perform public.reserve_tickets(v_order, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_type)), 30);
      assert false, 'quota must not be oversold';
    exception when raise_exception then null; end;
    reset role;
    select remaining into n from public.ticket_availability(v_ev) where type_id = v_type; assert n = 0, 'availability counts reservations';
    update public.tickets set status = 'valid' where order_id = v_order;
    select count(*) into n from public.hub_events where org_id = org_a and type = 'tickets.sold'; assert n = 1, 'one tickets.sold per order';
    select code into v_code from public.tickets where order_id = v_order and holder_name = 'Max';
    assert v_code ~ '^[A-HJ-NP-Z2-9]{10}$', 'ticket code format';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.tickets where org_id = org_a;         assert n = 0, 'B sees tickets of A';
    begin
      perform public.check_in_ticket(v_ev, v_code);
      assert false, 'B must not check in tickets of A';
    exception when raise_exception then null; end;
    begin
      update public.tickets set status = 'used' where org_id = org_a;
      assert false, 'tickets are not writable directly';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select result into v_res from public.check_in_ticket(v_ev, lower(v_code)); assert v_res = 'ok', 'owner checks in: ' || v_res;
    select result into v_res from public.check_in_ticket(v_ev, v_code);        assert v_res = 'used', 'second scan says used';
    select result into v_res from public.check_in_ticket(v_ev, 'ZZZZZZZZZZ');  assert v_res = 'invalid', 'unknown code invalid';
    reset role;
    -- a cancelled event lets nobody in (B1): the other ticket of the order is still valid
    declare v_was text;
    begin
      select status into v_was from public.events where id = v_ev;
      update public.events set status = 'cancelled' where id = v_ev;
      select code into v_code from public.tickets where order_id = v_order and status = 'valid';
      set local role authenticated;
      begin
        perform public.check_in_ticket(v_ev, v_code);
        assert false, 'checked in at a cancelled event';
      exception when raise_exception then assert sqlerrm = 'event_cancelled', 'cancelled event: ' || sqlerrm; end;
      reset role;
      update public.events set status = v_was where id = v_ev;
    end;
    -- Tiers: Early (1 left) → Regular; codes: -50 %, max 1 use, unlocks the hidden Crew type
    declare v_vip uuid; v_crew uuid; v_order2 uuid; v_price int; v_tier text;
    begin
      insert into public.ticket_types (org_id, event_id, name, price) values (org_a, v_ev, 'VIP', 9999) returning id into v_vip;
      insert into public.ticket_tiers (org_id, type_id, name, price, quota, position) values
        (org_a, v_vip, 'Early', 2000, 1, 0), (org_a, v_vip, 'Regular', 3000, null, 1);
      insert into public.ticket_types (org_id, event_id, name, price, hidden) values (org_a, v_ev, 'Crew', 0, true) returning id into v_crew;
      insert into public.ticket_codes (org_id, event_id, code, kind, value, max_uses, type_ids) values
        (org_a, v_ev, 'HALF', 'percent', 50, 1, array[v_vip]), (org_a, v_ev, 'CREW', 'none', 0, null, array[v_crew]);
      select tier_name, price into v_tier, v_price from public.ticket_offer(v_ev) where type_id = v_vip;
      assert v_tier = 'Early' and v_price = 2000, 'first tier is current';
      select count(*) into n from public.ticket_offer(v_ev) where type_id = v_crew;   assert n = 0, 'hidden type not offered';
      select count(*) into n from public.ticket_offer(v_ev, 'crew') where type_id = v_crew; assert n = 1, 'code unlocks hidden type';
      select final_price into v_price from public.ticket_offer(v_ev, 'HALF') where type_id = v_vip; assert v_price = 1000, 'code halves the price';
      insert into public.pay_orders (org_id, amount_total, source_module) values (org_a, 1000, 'tickets') returning id into v_order2;
      set local role service_role;
      perform public.reserve_tickets(v_order2, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_vip)), 30, 'HALF');
      begin
        perform public.reserve_tickets(v_order2, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_vip)), 30, 'HALF');
        assert false, 'code use limit';
      exception when raise_exception then null; end;
      reset role;
      select price into v_price from public.tickets where order_id = v_order2;      assert v_price = 1000, 'ticket stores the paid price';
      select tier_name, price into v_tier, v_price from public.ticket_offer(v_ev) where type_id = v_vip;
      assert v_tier = 'Regular' and v_price = 3000, 'next tier after the first sold out';
    end;
    perform set_config('request.jwt.claims', '{}', true);
    set local role anon;
    select count(*) into n from public.ticket_offer(v_ev);                  assert n = 2, 'anon gets the offer (no hidden)';
    begin
      perform 1 from public.ticket_codes limit 1;
      assert false, 'anon must not read codes';
    exception when insufficient_privilege then null; end;
    select count(*) into n from public.ticket_types where event_id = v_ev;   assert n = 2, 'anon sees visible types of a published event';
    begin
      perform 1 from public.tickets limit 1;
      assert false, 'anon must not read tickets';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- API keys: only integration managers of the org see them, the hash isn't readable, auth is server-only
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.api_keys (org_id, name, prefix, key_hash, permissions) values (org_a, 'Sync', 'roots_abcdef', repeat('a', 64), '{crm.view}');
  select count(*) into n from public.api_keys where org_id = org_a;           assert n = 1, 'owner sees own keys';
  begin
    perform key_hash from public.api_keys limit 1;
    assert false, 'key hash must not be readable';
  exception when insufficient_privilege then null; end;
  begin
    perform public.api_key_auth(repeat('a', 64));
    assert false, 'api_key_auth is server-only';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.api_keys where org_id = org_a;           assert n = 0, 'B sees keys of A';
  reset role;
  select count(*) into n from public.api_key_auth(repeat('a', 64));           assert n = 1, 'service resolves a key';

  -- Invoices: number assigned on issue (format, gap-free), issued documents frozen, B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'invoices');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  declare v_doc uuid; v_num text;
  begin
    insert into public.documents (org_id, kind, recipient_name, recipient_address, service_from)
      values (org_a, 'invoice', 'Kunde', 'Str. 1\n12345 Ort', current_date) returning id into v_doc;
    begin
      perform public.issue_document(v_doc);
      assert false, 'issue needs billing data';
    exception when raise_exception then null; end;
    insert into public.org_billing (org_id, legal_name, street, postal_code, city, tax_number) values (org_a, 'Verein A', 'Weg 1', '50667', 'Köln', '214/5678/1234');
    insert into public.number_ranges (org_id, kind, format, next_number) values (org_a, 'invoice', 'R{YY}-{NNN}', 7);
    insert into public.document_items (org_id, document_id, position, title, unit, unit_price, tax_rate) values (org_a, v_doc, 0, 'Leistung', 'hour', 5000, 19);
    begin
      update public.documents set status = 'sent', number = 'X' where id = v_doc;
      assert false, 'only issue_document leaves draft';
    exception when raise_exception or check_violation then null; end;
    v_num := public.issue_document(v_doc);
    assert v_num = 'R' || to_char(current_date, 'YY') || '-007', 'number format: ' || v_num;
    begin
      update public.documents set recipient_name = 'Anders' where id = v_doc;
      assert false, 'issued document is frozen';
    exception when raise_exception then null; end;
    begin
      insert into public.document_items (org_id, document_id, position, title, unit, unit_price) values (org_a, v_doc, 1, 'Nachtrag', 'piece', 1);
      assert false, 'no items on issued documents';
    exception when insufficient_privilege then null; end;
    begin
      delete from public.documents where id = v_doc;
      select count(*) into n from public.documents where id = v_doc; assert n = 1, 'issued documents are never deleted';
    end;
    update public.documents set status = 'paid' where id = v_doc;
    begin
      update public.documents set status = 'cancelled' where id = v_doc;
      assert false, 'cancel only via Stornorechnung';
    exception when raise_exception then null; end;
    select count(*) into n from public.documents where id = v_doc and paid_at is not null; assert n = 1, 'paid sets paid_at';
    select count(*) into n from public.hub_events where org_id = org_a and type in ('invoice.issued', 'invoice.paid'); assert n = 2, 'invoice events';
    perform public.cancel_invoice(v_doc);
    select count(*) into n from public.documents where source_id = v_doc and kind = 'cancellation' and number like 'ST-%'; assert n = 1, 'Stornorechnung with own number, negative';
    select count(*) into n from public.documents where id = v_doc and status = 'cancelled'; assert n = 1, 'invoice cancelled';
  end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.documents where org_id = org_a;          assert n = 0, 'B sees invoices of A';
  select count(*) into n from public.org_billing where org_id = org_a;        assert n = 0, 'B sees billing of A';
  reset role;

  -- Lineup + guest lists
  insert into public.org_modules (org_id, module_key) values (org_a, 'guestlists');
  insert into public.org_modules (org_id, module_key) values (org_a, 'events') on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  declare v_ev uuid := (select id from public.events where org_id = org_a and slug = 'live'); v_art uuid; v_list uuid; v_gt uuid;
  begin
    insert into public.artists (org_id, name) values (org_a, 'DJ Test') returning id into v_art;
    insert into public.event_slots (org_id, event_id, artist_id, stage, starts_at) values (org_a, v_ev, v_art, 'Main', now() + interval '7 days');
    insert into public.guest_lists (org_id, event_id, artist_id, name, quota, per_submission, link_token, link_enabled)
      values (org_a, v_ev, v_art, 'DJ Test +', 2, 2, 'abcdefghijklmnopqrstuvwx', true) returning id into v_list;
    reset role;
    set local role service_role;
    perform public.guest_link_add('abcdefghijklmnopqrstuvwx', 'DJ Test', array['Anna', 'Ben']);
    begin
      perform public.guest_link_add('abcdefghijklmnopqrstuvwx', 'DJ Test', array['Cara']);
      assert false, 'guest list quota';
    exception when raise_exception then null; end;
    reset role;
    select count(*) into n from public.hub_events where org_id = org_a and type = 'guestlist.signed_up'; assert n = 1, 'one sign-up event per submission';
    -- Linked to a ticket type: one live ticket + one paid order per entry, however often it syncs. A live ticket the entry
    -- doesn't point to yet (a concurrent run still writing back) is linked, not issued twice; voided ones are re-issued.
    insert into public.ticket_types (org_id, event_id, name, price) values (org_a, v_ev, 'Gäste', 0) returning id into v_gt;
    update public.guest_lists set ticket_type_id = v_gt where id = v_list;
    set local role service_role;
    n := public.guest_sync_tickets(v_list);                                    assert n = 2, 'sync issues a ticket per entry';
    update public.guest_entries set ticket_id = null, name = 'Anna B' where list_id = v_list and name = 'Anna';
    n := public.guest_sync_tickets(v_list);                                    assert n = 0, 'second sync issues nothing';
    reset role;
    select count(*) into n from public.guest_entries g join public.tickets t on t.id = g.ticket_id
      where g.list_id = v_list and t.guest_entry_id = g.id and t.status = 'valid' and t.holder_name = g.name; assert n = 2, 'entries point to their live, renamed ticket';
    select count(*) into n from public.pay_orders where source_id = v_list::text and status = 'paid'; assert n = 2, 'one paid order per entry';
    begin
      insert into public.tickets (org_id, event_id, type_id, order_id, code, holder_name, status, price, guest_entry_id)
        select org_a, v_ev, v_gt, order_id, 'GUESTDUPXZ', 'x', 'valid', 0, guest_entry_id from public.tickets where type_id = v_gt limit 1;
      assert false, 'second live ticket for a guest entry';
    exception when unique_violation then null; end;
    update public.tickets set status = 'void' where type_id = v_gt and holder_name = 'Ben';
    n := public.guest_sync_tickets(v_list);                                    assert n = 1, 'voided ticket is re-issued';
    select count(*) into n from public.tickets where type_id = v_gt and status = 'valid'; assert n = 2, 'one live ticket each after re-issue';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.guest_entries where org_id = org_a;     assert n = 0, 'B sees guest entries of A';
    select count(*) into n from public.artists where org_id = org_a;           assert n = 0, 'B sees artists of A';
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    set local role anon;
    select count(*) into n from public.event_slots where event_id = v_ev;     assert n = 1, 'anon sees the public timetable';
    select count(*) into n from public.artists where id = v_art;              assert n = 1, 'anon sees lineup artists';
    select remaining into n from public.guest_link_info('abcdefghijklmnopqrstuvwx'); assert n = 0, 'link shows remaining, no names';
    begin
      perform 1 from public.guest_entries limit 1;
      assert false, 'anon must not read guest entries';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- Shifts: a team member applies, can't check in before assignment; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'shifts');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  declare v_staff uuid; v_shift uuid; v_res text;
  begin
    insert into public.staff (org_id, user_id, name) values (org_a, a, 'Owner A') returning id into v_staff;
    insert into public.shifts (org_id, title, starts_at, ends_at) values (org_a, 'Bar', now() + interval '1 hour', now() + interval '5 hours') returning id into v_shift;
    v_res := public.shift_self('apply', v_shift);                               assert v_res = 'applied', 'member applies';
    begin
      perform public.shift_self('check_in', v_shift);
      assert false, 'check-in needs an assignment';
    exception when raise_exception then null; end;
    update public.shift_assignments set status = 'assigned' where shift_id = v_shift;
    v_res := public.shift_self('check_in', v_shift);                            assert v_res = 'checked_in', 'check-in';
    select count(*) into n from public.time_entries where shift_id = v_shift and ended_at is null;  assert n = 1, 'check-in opens a time entry';
    v_res := public.shift_self('check_out', v_shift);                           assert v_res = 'checked_out', 'check-out';
    update public.time_entries set approved_at = now() where shift_id = v_shift;  -- A is owner: may approve
    select count(*) into n from public.time_entries where shift_id = v_shift and approved_by = a;  assert n = 1, 'approval stamps the approver';
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.staff where org_id = org_a;              assert n = 0, 'B sees staff of A';
    select count(*) into n from public.shifts where org_id = org_a;             assert n = 0, 'B sees shifts of A';
    select count(*) into n from public.time_entries where org_id = org_a;       assert n = 0, 'B sees time entries of A';
    begin
      perform public.shift_self('apply', v_shift, null);
      assert false, 'B must not apply in A';
    exception when raise_exception then null; end;
    reset role;
  end;

  -- Members: numbers per org, rejoin keeps the number, mandate ref generated, trash guard, B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'members');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  declare v_type uuid; v_max uuid; v_m uuid; v_num int; v_ref text;
  begin
    insert into public.membership_types (org_id, name, fee_cents) values (org_a, 'Voll', 6000) returning id into v_type;
    select id into v_max from public.contacts where org_id = org_a and email = 'max@x.de';
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on, iban) values (org_a, v_max, v_type, '2020-01-01', '2021-12-31', 'DE02120300000000202051')
      returning id, number, mandate_ref into v_m, v_num, v_ref;
    assert v_num = 1 and v_ref = 'M000001', 'first member gets number 1 and a mandate ref';
    insert into public.memberships (org_id, contact_id, type_id) values (org_a, v_max, v_type) returning number into v_num;
    assert v_num = 1, 'rejoining contact keeps its number';
    begin
      insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_max, v_type, current_date + 30);
      assert false, 'overlapping memberships of one person are rejected';
    exception when raise_exception then null; end;
    insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on) values (org_a, v_m, 'fee', 'Beitrag 2020', 6000, '2020-01-01', '2020-01-15');
    begin
      insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on) values (org_a, v_m, 'fee', 'again', 6000, '2020-01-01', '2020-01-15');
      assert false, 'a period fee exists once';
    exception when unique_violation then null; end;
    begin
      perform public.soft_delete('public.contacts', v_max);
      assert false, 'contact with membership must not go to the trash';
    exception when raise_exception then null; end;
  end;
  reset role;
  select count(*) into n from public.hub_events where org_id = org_a and type = 'membership.started'; assert n = 2, 'memberships emit membership.started';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.memberships where org_id = org_a;       assert n = 0, 'B sees memberships of A';
  select count(*) into n from public.member_dues where org_id = org_a;       assert n = 0, 'B sees dues of A';
  reset role;

  -- Membership type rules: who may assign, term, roles of the same org, self-service in public_form()
  declare v_role uuid; v_role2 uuid; v_role_b uuid; v_t uuid; v_t6 uuid; v_c uuid; v_m uuid; v_m6 uuid; v_end date;
  begin
    select id into v_role from public.roles where org_id = org_a and name ->> 'en' = 'Member';
    select id into v_role_b from public.roles where org_id = org_b and name ->> 'en' = 'Member';
    select id into v_c from public.contacts where org_id = org_a and email = 'erika@x.de';
    insert into public.membership_types (org_id, name, assign_roles) values (org_a, 'Nur Vorstand', array[(select id from public.roles where org_id = org_a and is_owner)]) returning id into v_t;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    begin
      insert into public.memberships (org_id, contact_id, type_id) values (org_a, v_c, v_t);
      assert false, 'a member without the role must not assign the type';
    exception when raise_exception then
      assert sqlerrm = 'type_not_assignable', 'error code type_not_assignable';
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    assert public.can_assign_type(org_a, v_t), 'owner may assign';
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    assert not public.can_assign_type(org_a, v_t), 'plain member may not assign';
    -- the list itself: a role outside it can't change it, the owner can
    begin
      update public.membership_types set assign_roles = array[v_role] where id = v_t;
      assert false, 'a role outside assign_roles must not change the list';
    exception when raise_exception then
      assert sqlerrm = 'type_not_assignable', 'list change: error code type_not_assignable';
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    update public.membership_types set assign_roles = array[v_role] where id = v_t;
    assert (select assign_roles = array[v_role] from public.membership_types where id = v_t), 'the owner changes the list';
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    assert public.can_assign_type(org_a, v_t), 'the listed role may assign';
    insert into public.memberships (org_id, contact_id, type_id) values (org_a, v_c, v_t) returning id into v_m;
    delete from public.memberships where id = v_m;
    -- term: 6 months from 31 Jan -> 30 Jul
    insert into public.membership_types (org_id, name, term_months) values (org_a, 'Halbjahr', 6) returning id into v_t6;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_c, v_t6, '2026-01-31') returning id, ends_on into v_m6, v_end;
    assert v_end = '2026-07-30', 'term_months sets ends_on';
    -- roles of another org are rejected
    begin
      update public.membership_types set assign_roles = array[v_role_b] where id = v_t;
      assert false, 'assign_roles with a role of another org must fail';
    exception when raise_exception then
      assert sqlerrm = 'role_other_org', 'error code role_other_org';
    end;
    -- changing to a restricted type needs the right; re-sending the same type does not
    update public.membership_types set assign_roles = array[(select id from public.roles where org_id = org_a and is_owner)] where id = v_t;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    begin
      update public.memberships set type_id = v_t where id = v_m6;
      assert false, 'a member without the role must not switch a membership to the type';
    exception when raise_exception then
      assert sqlerrm = 'type_not_assignable', 'update: error code type_not_assignable';
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    update public.memberships set type_id = v_t where id = v_m6;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    update public.memberships set type_id = v_t where id = v_m6;  -- same value: allowed
    assert public.can_assign_type(org_a, v_t6), 'null assign_roles: everyone may assign';
    assert not has_function_privilege('anon', 'public.can_assign_type(uuid, uuid)', 'execute'), 'anon must not run can_assign_type';
    assert has_function_privilege('authenticated', 'public.can_assign_type(uuid, uuid)', 'execute'), 'authenticated runs can_assign_type';
    perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
    assert public.can_assign_type(org_a, v_t), 'platform admin may assign';
    perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    perform set_config('request.headers', '{}', true);
    assert public.can_assign_type(org_a, v_t), 'service role without person or key: the server checks';
    update public.membership_types set assign_roles = array[v_role] where id = v_t;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    -- deleting a role removes it from assign_roles (empty = null)
    insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Gast"}', '{}') returning id into v_role2;
    update public.membership_types set assign_roles = array[v_role, v_role2] where id = v_t;
    delete from public.roles where id = v_role2;
    assert (select assign_roles = array[v_role] from public.membership_types where id = v_t), 'deleted role leaves assign_roles';
    insert into public.roles (org_id, name, permissions) values (org_a, '{"de": "Gast2"}', '{}') returning id into v_role2;
    update public.membership_types set assign_roles = array[v_role2] where id = v_t;
    delete from public.roles where id = v_role2;
    assert (select assign_roles is null from public.membership_types where id = v_t), 'an emptied list becomes null';
    -- self_service = false hides the type from the public form
    insert into public.membership_types (org_id, name, self_service) values (org_a, 'Intern', false);
    insert into public.org_modules (org_id, module_key) values (org_a, 'forms') on conflict do nothing;
    insert into public.forms (org_id, title, slug, status, purpose) values (org_a, 'Beitritt', 'beitritt', 'published', 'membership');
    perform set_config('request.jwt.claims', '{}', true);
    assert not exists (select 1 from jsonb_array_elements(public.public_form(org_a, 'beitritt')->'types') e where e->>'name' = 'Intern'), 'public_form hides non-self-service types';
    assert exists (select 1 from jsonb_array_elements(public.public_form(org_a, 'beitritt')->'types') e where e->>'name' = 'Halbjahr'), 'public_form shows self-service types';
    delete from public.forms where slug = 'beitritt' and org_id = org_a;
    delete from public.org_modules where org_id = org_a and module_key = 'forms';
  end;

  -- Additional memberships: may overlap a normal one and pause it (when paying); the sync leaves hand pauses alone
  declare v_full uuid; v_dj uuid; v_trial uuid; v_cf uuid; v_cd uuid; v_m1 uuid; v_m2 uuid; v_dj1 uuid; v_dj2 uuid; v_m record; v_due uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    insert into public.membership_types (org_id, name, fee_cents, interval) values (org_a, 'Voll', 6000, 'quarter') returning id into v_full;
    insert into public.membership_types (org_id, name, fee_cents, interval) values (org_a, 'Probe', 0, 'none') returning id into v_trial;
    insert into public.membership_types (org_id, name, additional, fee_cents, interval) values (org_a, 'DJ', true, 0, 'none') returning id into v_dj;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Pause', 'pause@x.de') returning id into v_cf;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_cf, v_full, '2026-01-01') returning id into v_m1;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cf, v_dj, '2026-03-01', '2026-03-31') returning id into v_dj1;
    select * into v_m from public.memberships where id = v_m1;
    assert v_m.paused_from = '2026-03-01' and v_m.paused_until = '2026-03-31' and v_m.paused_by = v_dj1, 'full is paused by the DJ membership';
    -- two additional at once, two normal at once: overlap
    begin
      insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cf, v_dj, '2026-03-15', '2026-04-15');
      assert false, 'two additional memberships must not overlap';
    exception when raise_exception then assert sqlerrm = 'membership_overlap', 'two additional: ' || sqlerrm; end;
    begin
      insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_cf, v_full, '2026-03-15');
      assert false, 'two normal memberships must not overlap';
    exception when raise_exception then assert sqlerrm = 'membership_overlap', 'two normal: ' || sqlerrm; end;
    -- extending the DJ membership moves the pause end
    update public.memberships set ends_on = '2026-04-30' where id = v_dj1;
    assert (select paused_until from public.memberships where id = v_m1) = '2026-04-30', 'paused_until follows ends_on';
    -- the latest ending additional one wins
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cf, v_dj, '2026-06-01', '2026-06-30') returning id into v_dj2;
    assert (select paused_by from public.memberships where id = v_m1) = v_dj2, 'the latest ending additional membership pauses';
    assert (select paused_from from public.memberships where id = v_m1) = '2026-06-01', 'its start';
    -- soft delete: the pause is empty again
    update public.memberships set deleted_at = now() where id in (v_dj1, v_dj2);
    select * into v_m from public.memberships where id = v_m1;
    assert v_m.paused_from is null and v_m.paused_until is null and v_m.paused_by is null, 'pause is gone with the DJ membership';
    -- trial (no fee): never paused
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Probe', 'probe-pause@x.de') returning id into v_cd;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_cd, v_trial, '2026-01-01') returning id into v_m2;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, '2026-03-01', '2026-03-31');
    assert (select paused_from is null and paused_by is null from public.memberships where id = v_m2), 'a free membership is not paused';
    -- a hand pause overlapping the DJ window stays untouched; a finished one gives way
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Hand', 'hand@x.de') returning id into v_cd;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, paused_from, paused_until, pause_reason)
      values (org_a, v_cd, v_full, '2026-01-01', '2026-03-10', '2026-03-20', 'Reise') returning id into v_m2;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, '2026-03-01', '2026-03-31');
    select * into v_m from public.memberships where id = v_m2;
    assert v_m.paused_from = '2026-03-10' and v_m.paused_until = '2026-03-20' and v_m.paused_by is null and v_m.pause_reason = 'Reise', 'overlapping hand pause unchanged';
    insert into public.contacts (org_id, first_name, email) values (org_a, 'HandFertig', 'handfertig@x.de') returning id into v_cd;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, paused_from, paused_until, pause_reason)
      values (org_a, v_cd, v_full, '2026-01-01', '2026-02-01', '2026-02-15', 'Reise') returning id into v_m2;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, '2026-03-01', '2026-03-31') returning id into v_dj1;
    select * into v_m from public.memberships where id = v_m2;
    assert v_m.paused_from = '2026-03-01' and v_m.paused_by = v_dj1 and v_m.pause_reason is null, 'a finished hand pause gives way';
    -- the running additional membership pauses, not a later booked one
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Laeuft', 'laeuft@x.de') returning id into v_cd;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_cd, v_full, '2026-01-01') returning id into v_m2;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, current_date - 5, current_date + 5) returning id into v_dj1;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, current_date + 30, current_date + 40);
    assert (select paused_by from public.memberships where id = v_m2) = v_dj1, 'the running additional membership pauses';
    -- a free membership becoming paying while the DJ one runs gets paused
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Gratis', 'gratis@x.de') returning id into v_cd;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, fee_cents) values (org_a, v_cd, v_full, '2026-01-01', 0) returning id into v_m2;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, current_date - 5, current_date + 5);
    assert (select paused_by is null from public.memberships where id = v_m2), 'free: not paused';
    update public.memberships set fee_cents = 6000 where id = v_m2;
    assert (select paused_by is not null from public.memberships where id = v_m2), 'paying now: paused';
    -- paused_by is readable for authenticated
    set local role authenticated;
    perform paused_by from public.memberships limit 1;
    reset role;
    -- a full membership created while the DJ one runs starts paused
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Spaeter', 'spaeter@x.de') returning id into v_cd;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_cd, v_dj, '2026-03-01', '2026-03-31');
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_cd, v_full, '2026-03-10') returning id into v_m2;
    select * into v_m from public.memberships where id = v_m2;
    assert v_m.paused_from = '2026-03-10' and v_m.paused_until = '2026-03-31', 'a later full membership starts paused';
    -- a cancelled fee no longer blocks a new fee for the same period
    insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on) values (org_a, v_m1, 'fee', 'Q1', 6000, '2026-01-01', '2026-01-15') returning id into v_due;
    update public.member_dues set status = 'cancelled' where id = v_due;
    insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on) values (org_a, v_m1, 'fee', 'Q1 neu', 6000, '2026-01-01', '2026-01-15');
    assert (select count(*) from public.member_dues where membership_id = v_m1 and period_start = '2026-01-01') = 2, 'fee again after cancelling';
    begin
      insert into public.member_dues (org_id, membership_id, kind, description, amount_cents, period_start, due_on) values (org_a, v_m1, 'fee', 'Q1 doppelt', 6000, '2026-01-01', '2026-01-15');
      assert false, 'a second live fee for the period must fail';
    exception when unique_violation then null; end;
  end;

  -- Door: a running additional membership counts first (its type, no trial limit); its days use no trial visits
  declare v_tr uuid; v_dj uuid; v_c uuid; v_ea uuid; v_eb uuid; v_djm uuid; v_r jsonb;
  begin
    insert into public.membership_types (org_id, name, visit_limit, fee_cents, interval) values (org_a, 'Trial4', 4, 0, 'none') returning id into v_tr;
    insert into public.membership_types (org_id, name, additional, fee_cents, interval) values (org_a, 'DJ4', true, 0, 'none') returning id into v_dj;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'DjTrial', 'djtrial@x.de') returning id into v_c;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_c, v_tr, current_date - 60);
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_c, v_dj, current_date - 10, current_date + 10) returning id into v_djm;
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'DA', 'dj-a', now()), (org_a, 'DB', 'dj-b', now());
    select id into v_ea from public.events where org_id = org_a and slug = 'dj-a'; select id into v_eb from public.events where org_id = org_a and slug = 'dj-b';
    select r into v_r from public.member_door_rows(org_a, v_ea, v_c) r;
    assert v_r->>'type' = 'DJ4' and v_r->'visit_limit' = 'null'::jsonb, 'a running additional membership counts first: ' || v_r::text;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.member_door(v_ea, '', v_c, true);
    perform public.member_door(v_eb, '', v_c, true);
    reset role;
    update public.tickets set checked_in_at = now() - interval '7 days' where event_id = v_ea and contact_id = v_c; -- a DJ day
    update public.tickets set checked_in_at = now() - interval '20 days' where event_id = v_eb and contact_id = v_c; -- before the DJ membership
    update public.memberships set ends_on = current_date - 5 where id = v_djm;
    select r into v_r from public.member_door_rows(org_a, v_ea, v_c) r;
    assert v_r->>'type' = 'Trial4' and (v_r->>'visit_limit')::int = 4, 'after the DJ ended the trial counts again';
    assert (v_r->>'visits')::int = 1, 'the DJ day uses no trial visit: ' || v_r::text;
  end;

  -- Forms: anon gets only published forms via public_form(); B sees nothing of A
  insert into public.org_modules (org_id, module_key) values (org_a, 'forms');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.forms (org_id, title, slug, status) values (org_a, 'Antrag', 'antrag', 'draft'), (org_a, 'Kontakt', 'kontakt', 'published');
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;
  assert public.public_form(org_a, 'antrag') is null, 'draft form must not be public';
  assert public.public_form(org_a, 'kontakt')->>'title' = 'Kontakt', 'published form is public';
  begin
    perform 1 from public.forms limit 1;
    assert false, 'anon must not read forms directly';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.forms where org_id = org_a;             assert n = 0, 'B sees forms of A';
  reset role;
  declare v_form uuid := (select id from public.forms where org_id = org_a and slug = 'antrag');
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      insert into public.form_links (org_id, form_id) values (org_a, v_form);
      assert false, 'B must not make links to forms of A';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.form_links (org_id, form_id, email) values (org_a, v_form, 'x@example.org');
    select count(*) into n from public.form_links where org_id = org_a;    assert n = 1, 'A makes links to own form';
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.form_links where org_id = org_a;    assert n = 0, 'B sees form links of A';
    reset role;
  end;

  -- Promoter access: only A's event managers grant it, for A's own event/contact/list; B and anon see nothing
  declare v_ev uuid; v_c uuid; v_eb uuid;
  begin
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'Promo', 'promo-a', now() + interval '3 days') returning id into v_ev;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Pia', 'pia@promo.test') returning id into v_c;
    insert into public.events (org_id, title, slug, starts_at) values (org_b, 'Promo B', 'promo-b', now() + interval '3 days') returning id into v_eb;
    begin
      insert into public.event_access (org_id, event_id, contact_id) values (org_a, v_eb, v_c);
      assert false, 'access to another org''s event';
    exception when raise_exception then null; end;
    insert into public.event_access (org_id, event_id, contact_id) values (org_a, v_ev, v_c);
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.event_access where org_id = org_a;    assert n = 0, 'B sees promoter access of A';
    begin
      insert into public.event_access (org_id, event_id, contact_id) values (org_a, v_ev, v_c);
      assert false, 'B granted access in A';
    exception when insufficient_privilege or unique_violation then null; end;
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    set local role anon;
    begin
      perform 1 from public.event_access limit 1;
      assert false, 'anon reads event access';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- Plans + subscriptions + usage: only platform admins write plans/subscriptions; orgs read only their own
  declare v_plan uuid;
  begin
    insert into public.plans (key, name) values ('iso-plan', '{"de": "Test"}') returning id into v_plan;
    insert into public.org_subscriptions (org_id, plan_id, status) values (org_a, v_plan, 'active');
    insert into public.usage_records (org_id, meter, quantity) values (org_a, 'ai_tokens', 100);
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.org_subscriptions where org_id = org_a; assert n = 0, 'B sees subscriptions of A';
    select count(*) into n from public.usage_records where org_id = org_a;     assert n = 0, 'B sees usage of A';
    select count(*) into n from public.plans where key = 'iso-plan';           assert n = 1, 'signed-in people see plans';
    begin
      insert into public.plans (key, name) values ('iso-hack', '{"de": "X"}');
      assert false, 'a non-admin created a plan';
    exception when insufficient_privilege then null; end;
    begin
      insert into public.org_subscriptions (org_id, plan_id, status) values (org_b, v_plan, 'active');
      assert false, 'an org subscribed itself without paying';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.org_subscriptions where org_id = org_a; assert n = 1, 'A (owner) sees its subscription';
    begin
      update public.orgs set stripe_customer_id = 'cus_hack' where id = org_a;
      assert false, 'an owner set the Stripe customer';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
  end;

  -- Org AI keys: only integration managers of the org save them; B can't, nobody but the service role reads the key
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.save_org_ai_key(org_a, 'anthropic', 'sk-ant-x', '…x', '[]');
    assert false, 'B saved an AI key for A';
  exception when raise_exception then null; end;
  begin
    perform public.get_org_ai_key(org_a, 'anthropic');
    assert false, 'a person read an org AI key';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  -- Event capacity + waiting list: capacity caps all types, a freed seat is offered (held) to the next in line,
  -- only the claim token can take it; B / anon see nothing
  declare v_ev uuid; v_type uuid; v_o1 uuid; v_o2 uuid; v_tok text;
  begin
    insert into public.events (org_id, title, slug, starts_at, status, capacity) values (org_a, 'Voll', 'voll', now() + interval '7 days', 'published', 1) returning id into v_ev;
    insert into public.ticket_types (org_id, event_id, name, price) values (org_a, v_ev, 'Frei', 0) returning id into v_type;
    select remaining into n from public.ticket_availability(v_ev) where type_id = v_type;    assert n = 1, 'a type without quota is capped only by the event capacity';
    insert into public.pay_orders (org_id, amount_total, source_module) values (org_a, 0, 'tickets') returning id into v_o1;
    insert into public.pay_orders (org_id, amount_total, source_module) values (org_a, 0, 'tickets') returning id into v_o2;
    set local role service_role;
    perform public.reserve_tickets(v_o1, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_type)), 30);
    begin
      perform public.reserve_tickets(v_o2, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_type)), 30);
      assert false, 'event capacity must cap unlimited types';
    exception when raise_exception then null; end;
    reset role;
    select remaining into n from public.ticket_offer(v_ev) where type_id = v_type;        assert n = 0, 'offer shows the event as full';
    insert into public.event_waitlist (org_id, event_id, name, email) values (org_a, v_ev, 'Wartend', 'w@x.de');
    select count(*) into n from public.offer_waitlist() where event_id = v_ev;            assert n = 0, 'no offer while full';
    update public.tickets set status = 'void' where order_id = v_o1;
    select count(*) into n from public.offer_waitlist() where event_id = v_ev;            assert n = 1, 'freed seat is offered';
    select token into v_tok from public.event_waitlist where event_id = v_ev and status = 'offered';
    select remaining into n from public.ticket_offer(v_ev) where type_id = v_type;        assert n = 0, 'offered seat is held for others';
    select remaining into n from public.ticket_offer(v_ev, null, v_tok) where type_id = v_type; assert n = 1, 'claim token sees its seat';
    set local role service_role;
    perform public.reserve_tickets(v_o2, v_ev, jsonb_build_array(jsonb_build_object('type_id', v_type)), 30, null, v_tok);
    reset role;
    select count(*) into n from public.event_waitlist where event_id = v_ev and status = 'claimed'; assert n = 1, 'claim marks the entry';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.event_waitlist where org_id = org_a;    assert n = 0, 'B sees waiting list of A';
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    set local role anon;
    begin
      perform 1 from public.event_waitlist limit 1;
      assert false, 'anon must not read the waiting list';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- Letter templates: own ones are org-private, roots defaults (org_id null) visible to all and read-only
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.letter_templates (org_id, name) values (org_a, 'Eigene Vorlage');
  update public.letter_templates set name = 'gekapert' where org_id is null;
  begin
    insert into public.letter_templates (org_id, name) values (null, 'Fake-Standard');
    assert false, 'members must not add default templates';
  exception when insufficient_privilege then null; end;
  reset role;
  select count(*) into n from public.letter_templates where org_id is null and name = 'gekapert';        assert n = 0, 'defaults are read-only';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.letter_templates where org_id = org_a;    assert n = 0, 'B sees templates of A';
  select count(*) into n from public.letter_templates where org_id is null;    assert n >= 4, 'everyone sees the default templates';
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;
  begin
    perform 1 from public.letter_templates limit 1;
    assert false, 'anon must not read templates';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Email: an active automation on contact.created queues one send; unsubscribed contacts get none; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'email');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.email_automations (org_id, name, event_type, subject, body, active) values (org_a, 'Willkommen', 'contact.created', 'Hallo', 'Hallo {first_name}', true);
  insert into public.contacts (org_id, first_name, email) values (org_a, 'Neu', 'neu-auto@x.de');
  insert into public.contacts (org_id, first_name, email, unsubscribed_at) values (org_a, 'Weg', 'weg-auto@x.de', now());
  insert into public.email_campaigns (org_id, name) values (org_a, 'News');
  reset role;
  select count(*) into n from public.email_sends where org_id = org_a and to_email = 'neu-auto@x.de';   assert n = 1, 'automation queues one send';
  select count(*) into n from public.email_sends where org_id = org_a and to_email = 'weg-auto@x.de';   assert n = 0, 'unsubscribed contact gets no automation';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.email_campaigns where org_id = org_a;    assert n = 0, 'B sees campaigns of A';
  select count(*) into n from public.email_sends where org_id = org_a;       assert n = 0, 'B sees sends of A';
  reset role;
  insert into public.email_log (org_id, to_email, subject, kind, status) values (org_a, 'k@x.de', 'Bestellung', 'shop.confirmation', 'sent');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.email_history where org_id = org_a and to_email = 'k@x.de';  assert n = 1, 'A sees its mail log';
  begin
    insert into public.email_log (org_id, to_email, kind, status) values (org_a, 'x@x.de', 'test', 'sent');
    assert false, 'members can write the mail log';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.email_history where org_id = org_a;     assert n = 0, 'B sees mail history of A';
  reset role;

  -- Website: the org edits its own; others don't see it; anonymous visitors only through public_site()
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.org_sites (org_id, tagline, blocks) values (org_a, 'Hallo', '[{"type":"text","text":"Hi"}]');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.org_sites where org_id = org_a;           assert n = 0, 'B sees the website of A';
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;
  begin
    perform 1 from public.org_sites limit 1;
    assert false, 'anon must not read org_sites directly';
  exception when insufficient_privilege then null; end;
  assert (public.public_site(org_a) ->> 'tagline') = 'Hallo', 'public_site shows the tagline';
  reset role;

  -- Billing usage: platform admins only (an org owner can't read every org's numbers)
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.billing_usage(current_date, current_date + 1);
    assert false, 'billing usage is for platform admins only';
  exception when raise_exception then null; end;
  reset role;

  -- Own domains: written by the server only, seen by settings managers of the org; the host lookup knows only live ones
  insert into public.org_domains (org_id, domain) values (org_a, 'tickets.a-verein.de');
  select public.site_for_host('tickets.a-verein.de') into v_text;                assert v_text is null, 'pending domain must not resolve';
  update public.org_domains set status = 'active' where domain = 'tickets.a-verein.de';
  select public.site_for_host('Tickets.A-Verein.de') into v_text;                assert v_text = (select slug from public.orgs where id = org_a), 'active domain resolves to its org';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.org_domains;                               assert n = 0, 'B sees the domain of A';
  begin
    insert into public.org_domains (org_id, domain) values (org_b, 'evil.de');
    assert false, 'domains are written by the server only';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Email templates: one default per org, events can only use their own org's template, B sees nothing
  declare v_tpl uuid; v_ev uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.email_templates (org_id, name, subject, body, is_default) values (org_a, 'Look', '{title}', '<p>{message}</p>', true) returning id into v_tpl;
    begin
      insert into public.email_templates (org_id, name, subject, body, is_default) values (org_a, 'Zweite', 'x', 'x', true);
      assert false, 'only one default template per org';
    exception when unique_violation then null; end;
    reset role;
    insert into public.events (org_id, title, slug, starts_at) values (org_b, 'B-Fest', 'b-fest', now()) returning id into v_ev;
    begin
      update public.events set email_template_id = v_tpl where id = v_ev;
      assert false, 'an event must not use another org''s template';
    exception when foreign_key_violation then null; end;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.email_templates where org_id = org_a;  assert n = 0, 'B sees templates of A';
    reset role;
  end;

  -- Files: A (owner) registers files in A only, with paths under its own folder; B sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.files (org_id, name, path, entity, entity_id) values (org_a, 'a.pdf', 'orgs/' || org_a || '/f1.pdf', 'contacts', gen_random_uuid());
  begin
    insert into public.files (org_id, name, path) values (org_a, 'x.pdf', 'orgs/' || org_b || '/f2.pdf');
    assert false, 'file path must be in the own org folder';
  exception when check_violation then null; end;
  begin
    insert into public.files (org_id, name, path) values (org_b, 'x.pdf', 'orgs/' || org_b || '/f3.pdf');
    assert false, 'A must not add files to B';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.files where org_id = org_a;              assert n = 0, 'B sees files of A';
  reset role;

  -- HR: personal data + employee documents only for hr.manage; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'hr') on conflict do nothing;
  declare v_emp uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.employees (org_id, name) values (org_a, 'Erika') returning id into v_emp;
    insert into public.employee_private (org_id, employee_id, iban) values (org_a, v_emp, 'DE02120300000000202051');
    insert into public.files (org_id, name, path, mime, size, entity, entity_id)
      values (org_a, 'Vertrag.pdf', 'orgs/' || org_a || '/' || gen_random_uuid() || '.pdf', 'application/pdf', 1, 'employees', v_emp);
    select count(*) into n from public.files where entity = 'employees';        assert n = 1, 'HR manager sees employee documents';
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.employee_private where org_id = org_a;  assert n = 0, 'member without hr.manage sees personal data';
    select count(*) into n from public.files where entity = 'employees';        assert n = 0, 'employee documents need hr.manage';
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.employees where org_id = org_a;          assert n = 0, 'B sees employees of A';
    select count(*) into n from public.absences where org_id = org_a;           assert n = 0, 'B sees absences of A';
    reset role;
  end;

  -- Courses: places + waiting list in the DB (full → waiting; someone leaves → next moves up); B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'courses') on conflict do nothing;
  insert into public.org_modules (org_id, module_key) values (org_a, 'crm') on conflict do nothing;
  declare v_course uuid; v_p1 uuid; v_c1 uuid; v_c2 uuid; v_status text;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Kurs 1', 'kurs1@x.de') returning id into v_c1;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Kurs 2', 'kurs2@x.de') returning id into v_c2;
    insert into public.courses (org_id, title, capacity) values (org_a, 'Yoga', 1) returning id into v_course;
    insert into public.course_participants (org_id, course_id, contact_id) values (org_a, v_course, v_c1) returning id into v_p1;
    insert into public.course_participants (org_id, course_id, contact_id) values (org_a, v_course, v_c2) returning status into v_status;
    assert v_status = 'waiting', 'full course puts the next one on the waiting list';
    update public.course_participants set status = 'cancelled' where id = v_p1;
    select status into v_status from public.course_participants where course_id = v_course and contact_id = v_c2;
    assert v_status = 'enrolled', 'a freed place goes to the waiting list';
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.courses where org_id = org_a;              assert n = 0, 'B sees courses of A';
    select count(*) into n from public.course_participants where org_id = org_a;  assert n = 0, 'B sees course participants of A';
    begin
      insert into public.course_participants (org_id, course_id, contact_id) values (org_b, v_course, v_c1);
      assert false, 'B must not add to a course of A';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- Cash book: numbered entries, frozen after booking, closed months take nothing; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'cashbook') on conflict do nothing;
  declare v_acc uuid; v_entry uuid; v_no text;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.cash_accounts (org_id, name, opening_cents, opening_on) values (org_a, 'Barkasse', 10000, '2025-01-01') returning id into v_acc;
    insert into public.cash_entries (org_id, account_id, booked_on, amount_cents, description) values (org_a, v_acc, '2025-03-10', -2500, 'Getränke')
      returning id, number into v_entry, v_no;
    assert v_no = 'K-2025-0001', 'entries get a number from the cash range';
    update public.cash_entries set amount_cents = -1 where id = v_entry;      -- no update policy: changes nothing
    select amount_cents into n from public.cash_entries where id = v_entry;     assert n = -2500, 'booked entries are frozen';
    insert into public.cash_closings (org_id, account_id, month, balance_cents, counted_cents) values (org_a, v_acc, '2025-03-01', 0, 7500);
    select balance_cents into n from public.cash_closings where account_id = v_acc;  assert n = 7500, 'closing balance is computed in the DB';
    begin
      insert into public.cash_entries (org_id, account_id, booked_on, amount_cents, description) values (org_a, v_acc, '2025-03-20', 100, 'Nachtrag');
      assert false, 'closed months take no entries';
    exception when raise_exception then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.cash_accounts where org_id = org_a;  assert n = 0, 'B sees cash accounts of A';
    select count(*) into n from public.cash_entries where org_id = org_a;   assert n = 0, 'B sees cash entries of A';
    begin
      insert into public.cash_entries (org_id, account_id, booked_on, amount_cents, description) values (org_b, v_acc, '2025-04-01', 100, 'x');
      assert false, 'B must not book on an account of A';
    exception when insufficient_privilege or raise_exception then null; end;
    reset role;
  end;

  -- Wiki: a change keeps the old text as a version, no cycles in the tree; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'wiki') on conflict do nothing;
  declare v_root uuid; v_child uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.wiki_pages (org_id, title, body) values (org_a, 'Handbuch', 'v1') returning id into v_root;
    insert into public.wiki_pages (org_id, parent_id, title) values (org_a, v_root, 'Kasse') returning id into v_child;
    update public.wiki_pages set body = 'v2' where id = v_root;
    select count(*) into n from public.wiki_page_versions where page_id = v_root and body = 'v1';  assert n = 1, 'old text is kept as a version';
    begin
      update public.wiki_pages set parent_id = v_child where id = v_root;
      assert false, 'a page cannot move into its own child';
    exception when raise_exception then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.wiki_pages where org_id = org_a;          assert n = 0, 'B sees wiki pages of A';
    select count(*) into n from public.wiki_page_versions where org_id = org_a;  assert n = 0, 'B sees wiki versions of A';
    reset role;
    -- Visibility: a page for certain roles hides it (and its sub-pages) from readers without that role
    update public.roles set permissions = permissions || '{wiki.view}' where org_id = org_a and name ->> 'en' = 'Member';
    update public.wiki_pages set visibility = 'roles', role_ids = '{}' where id = v_root;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.wiki_pages where id in (v_root, v_child);  assert n = 0, 'role-restricted page and its sub-page are hidden';
    reset role;
    update public.wiki_pages set visibility = 'team' where id = v_child;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.wiki_pages where id = v_child;  assert n = 1, 'a sub-page with its own setting is visible';
    reset role;
  end;

  -- Projects: default columns, done column sets completed_at, assignees must be team members; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'projects') on conflict do nothing;
  declare v_open uuid; v_done uuid; v_task uuid; v_at timestamptz;
  begin
    perform public.seed_task_statuses(org_a);
    select id into v_open from public.task_statuses where org_id = org_a and scope = 'task' and not is_done order by position limit 1;
    select id into v_done from public.task_statuses where org_id = org_a and scope = 'task' and is_done limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.tasks (org_id, status_id, title) values (org_a, v_open, 'Flyer drucken') returning id into v_task;
    update public.tasks set status_id = v_done where id = v_task;
    select completed_at into v_at from public.tasks where id = v_task;  assert v_at is not null, 'moving into a done column completes the task';
    insert into public.task_assignees (org_id, task_id, user_id) values (org_a, v_task, c);
    begin
      insert into public.task_assignees (org_id, task_id, user_id) values (org_a, v_task, b);
      assert false, 'only team members can be assigned';
    exception when raise_exception then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.tasks where org_id = org_a;           assert n = 0, 'B sees tasks of A';
    select count(*) into n from public.task_assignees where org_id = org_a;  assert n = 0, 'B sees task assignees of A';
    select count(*) into n from public.task_statuses where org_id = org_a;   assert n = 0, 'B sees task statuses of A';
    reset role;
  end;

  -- Projects v2: project columns, tasks in a project, links only to own records, comments; B sees nothing
  declare v_pstat uuid; v_tstat uuid; v_proj uuid; v_contact uuid; v_other uuid; v_at timestamptz;
  begin
    select id into v_pstat from public.task_statuses where org_id = org_a and scope = 'project' and is_done limit 1;
    select id into v_tstat from public.task_statuses where org_id = org_a and scope = 'task' limit 1;
    insert into public.contacts (org_id, first_name) values (org_b, 'Fremd') returning id into v_other;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.projects (org_id, status_id, name) values (org_a, v_pstat, 'Sommerfest') returning id into v_proj;
    select completed_at into v_at from public.projects where id = v_proj;  assert v_at is not null, 'a project in a done column is completed';
    begin
      insert into public.projects (org_id, status_id, name) values (org_a, v_tstat, 'Falsch');
      assert false, 'projects only take project columns';
    exception when raise_exception then null; end;
    insert into public.tasks (org_id, status_id, title, project_id) values (org_a, v_tstat, 'Bühne', v_proj);
    insert into public.contacts (org_id, first_name) values (org_a, 'Erika') returning id into v_contact;
    insert into public.project_links (org_id, project_id, entity, entity_id) values (org_a, v_proj, 'contacts', v_contact);
    begin
      insert into public.project_links (org_id, project_id, entity, entity_id) values (org_a, v_proj, 'contacts', v_other);
      assert false, 'links only to records of the same org';
    exception when raise_exception then null; end;
    insert into public.comments (org_id, entity, entity_id, body) values (org_a, 'projects', v_proj, 'Los gehts');
    select count(*) into n from public.record_changes('projects', v_proj);  assert n >= 1, 'the project has its change log';
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.projects where org_id = org_a;       assert n = 0, 'B sees projects of A';
    select count(*) into n from public.project_links where org_id = org_a;  assert n = 0, 'B sees project links of A';
    select count(*) into n from public.comments where org_id = org_a;       assert n = 0, 'B sees comments of A';
    select count(*) into n from public.record_changes('projects', v_proj);  assert n = 0, 'B reads the change log of A';
    begin
      insert into public.comments (org_id, entity, entity_id, body) values (org_a, 'projects', v_proj, 'hi');
      assert false, 'B comments in A';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- Guest lists of an event get their own hidden ticket type; every entry a ticket (QR, counts against capacity)
  declare v_ev uuid; v_list uuid; v_type uuid; v_active boolean; v_entry uuid; v_code text; v_res text;
  begin
    insert into public.org_modules (org_id, module_key) values (org_a, 'guestlists') on conflict do nothing;
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'GL Party', 'gl-party', now() + interval '3 days') returning id into v_ev;
    insert into public.guest_lists (org_id, event_id, name, link_token) values (org_a, v_ev, 'DJ Foo +', 'glisttokenglisttokenglis') returning id into v_list;
    select ticket_type_id into v_type from public.guest_lists where id = v_list;
    select active into v_active from public.ticket_types where id = v_type;
    assert v_type is not null and v_active = false, 'an event guest list gets its own hidden ticket type';
    insert into public.guest_entries (org_id, list_id, name, email, added_via) values (org_a, v_list, 'Ada', 'ada@x.de', 'app');
    perform public.guest_sync_tickets(v_list);
    select count(*) into n from public.tickets where type_id = v_type and status = 'valid';  assert n = 1, 'each guest gets a ticket';
    update public.guest_lists set name = 'Crew' where id = v_list;
    select count(*) into n from public.ticket_types where id = v_type and name = 'Gästeliste: Crew';  assert n = 1, 'renaming the list renames its type';

    -- One admission per guest (#32): checking in by name uses up the QR ticket, a scan records the name check-in
    select k.guest_entry_id, k.code into v_entry, v_code from public.tickets k where k.type_id = v_type and k.status = 'valid';
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.guest_checkins (org_id, entry_id, event_id) values (org_a, v_entry, v_ev);
    select result into v_res from public.check_in_ticket(v_ev, v_code);  assert v_res = 'used', 'scan after name check-in: ' || v_res;
    delete from public.guest_checkins where entry_id = v_entry and event_id = v_ev;
    select result into v_res from public.check_in_ticket(v_ev, v_code);  assert v_res = 'ok', 'undo makes the ticket valid again: ' || v_res;
    select count(*) into n from public.guest_checkins where entry_id = v_entry and event_id = v_ev;  assert n = 1, 'a scan records the guest check-in';
    reset role;
  end;

  -- Assistant: chats are private to their person (not even teammates in the same org see them)
  declare v_chat uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.assistant_chats (org_id, user_id, title) values (org_a, a, 'Mein Chat') returning id into v_chat;
    begin
      insert into public.assistant_chats (org_id, user_id, title) values (org_a, c, 'fremd');
      assert false, 'A creates a chat for someone else';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.assistant_chats where id = v_chat;  assert n = 0, 'a teammate sees my chat';
    reset role;
  end;

  -- Rentals: no double booking (capacity), fixed parts not alone, renewal extends, people from the same org; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'rentals') on conflict do nothing;
  declare v_studio uuid; v_shelf uuid; v_room uuid; v_r uuid; v_ct uuid; v_end timestamptz;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.rental_objects (org_id, kind, name, rentable) values (org_a, 'studio', 'Studio A', true) returning id into v_studio;
    insert into public.rental_objects (org_id, parent_id, kind, name, included) values (org_a, v_studio, 'furniture', 'Regal', true) returning id into v_shelf;
    insert into public.rental_objects (org_id, kind, name, rentable, capacity) values (org_a, 'room', 'Proberaum', true, 2) returning id into v_room;
    insert into public.rentals (org_id, object_id, starts_at) values (org_a, v_studio, '2026-01-01') returning id into v_r;
    begin
      insert into public.rentals (org_id, object_id, starts_at, ends_at) values (org_a, v_studio, '2026-06-01', '2026-07-01');
      assert false, 'a studio can be rented twice at the same time';
    exception when raise_exception then null; end;
    insert into public.rentals (org_id, object_id, starts_at, ends_at, status) values (org_a, v_studio, '2026-06-01', '2026-07-01', 'request'); -- requests don't block
    insert into public.rentals (org_id, object_id, starts_at, ends_at) values (org_a, v_room, '2026-05-01 10:00', '2026-05-01 12:00');
    insert into public.rentals (org_id, object_id, starts_at, ends_at) values (org_a, v_room, '2026-05-01 11:00', '2026-05-01 13:00'); -- capacity 2
    begin
      insert into public.rentals (org_id, object_id, starts_at, ends_at) values (org_a, v_room, '2026-05-01 11:30', '2026-05-01 12:30');
      assert false, 'capacity 2 allowed a third booking';
    exception when raise_exception then null; end;
    begin
      insert into public.rentals (org_id, object_id, starts_at) values (org_a, v_shelf, '2027-01-01');
      assert false, 'a fixed part was rented on its own';
    exception when raise_exception then null; end;
    insert into public.contacts (org_id, first_name) values (org_a, 'Mieterin') returning id into v_ct;
    insert into public.rental_contacts (org_id, rental_id, contact_id) values (org_a, v_r, v_ct);
    reset role;
    update public.rentals set ends_at = now() - interval '1 day', renew_months = 12 where id = v_r;
    perform public.renew_rentals();
    select ends_at into v_end from public.rentals where id = v_r;  assert v_end > now() + interval '300 days', 'a renewing contract was not extended';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.rental_objects where org_id = org_a;   assert n = 0, 'B sees rental objects of A';
    select count(*) into n from public.rentals where org_id = org_a;          assert n = 0, 'B sees rentals of A';
    select count(*) into n from public.rental_contacts where org_id = org_a;  assert n = 0, 'B sees rental contacts of A';
    reset role;
  end;

  -- Shop: stock is held by open orders, the catalog shows published products only, B sees nothing of A
  insert into public.org_modules (org_id, module_key) values (org_a, 'shop'), (org_a, 'payments') on conflict do nothing;
  declare v_p uuid; v_v uuid; v_o1 uuid; v_o2 uuid; v_cat jsonb;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.products (org_id, slug, name, price_cents, status) values (org_a, 'shirt', 'Shirt', 2500, 'published') returning id into v_p;
    insert into public.product_variants (org_id, product_id, name, stock) values (org_a, v_p, 'M', 1) returning id into v_v;
    insert into public.product_variants (org_id, product_id, name, digital, position) values (org_a, v_p, 'Download', true, 1);
    insert into public.products (org_id, slug, name, status) values (org_a, 'secret', 'Entwurf', 'draft');
    insert into public.shop_settings (org_id, pay_transfer) values (org_a, true);
    insert into public.product_tracks (org_id, product_id, title, master_key, master_name, status) values (org_a, v_p, 'Song', 'audio/k', 'song.wav', 'pending');
    reset role;
    insert into public.pay_orders (org_id, source_module, amount_total) values (org_a, 'shop', 2500) returning id into v_o1;
    insert into public.pay_order_items (org_id, order_id, description, quantity, unit_amount, source_id) values (org_a, v_o1, 'Shirt M', 1, 2500, v_v::text);
    assert public.shop_check(v_o1), 'the first shirt should fit the stock';
    insert into public.pay_orders (org_id, source_module, amount_total) values (org_a, 'shop', 2500) returning id into v_o2;
    insert into public.pay_order_items (org_id, order_id, description, quantity, unit_amount, source_id) values (org_a, v_o2, 'Shirt M', 1, 2500, v_v::text);
    assert not public.shop_check(v_o2), 'a second order took the last shirt';
    update public.pay_orders set status = 'cancelled' where id = v_o2;
    insert into public.shop_orders (org_id, order_id, delivery, payment, name) values (org_a, v_o1, 'pickup', 'transfer', 'Käuferin');
    select number into n from public.shop_orders where order_id = v_o1;      assert n = 1001, 'shop order numbers start at 1001';
    begin
      insert into public.shop_orders (org_id, order_id, delivery, payment, name) values (org_b, v_o2, 'pickup', 'transfer', 'X');
      assert false, 'a shop order was attached to another org''s payment order';
    exception when raise_exception then null; end;
    set local role anon;
    v_cat := public.shop_catalog(org_a);
    assert jsonb_array_length(v_cat) = 1, 'the public catalog shows drafts';
    assert (v_cat -> 0 -> 'variants' -> 0 ->> 'left')::int = 0, 'the held shirt still shows as available';
    assert v_cat -> 0 -> 'variants' -> 1 -> 'left' = 'null'::jsonb, 'unlimited stock shows as a number';
    assert (v_cat -> 0 -> 'variants' -> 1 ->> 'digital')::boolean, 'the digital variant is not marked digital';
    begin
      select count(*) into n from public.products;
      assert false, 'anon reads the products table';
    exception when insufficient_privilege then null; end;
    reset role;
    -- Lager: movements change the stock, typing a stock books a correction
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.stock_moves where variant_id = v_v and reason = 'opening' and quantity = 1; assert n = 1, 'a new variant with stock has no opening movement';
    insert into public.stock_moves (org_id, product_id, variant_id, quantity, reason) values (org_a, v_p, v_v, 4, 'receipt');
    select stock into n from public.product_variants where id = v_v;          assert n = 5, 'a receipt did not raise the stock';
    update public.product_variants set stock = 3 where id = v_v;
    select quantity into n from public.stock_moves where variant_id = v_v and reason = 'correction'; assert n = -2, 'typing a stock booked no correction';
    select sum(quantity) into n from public.stock_moves where variant_id = v_v; assert n = 3, 'movements and stock differ';
    begin
      insert into public.stock_moves (org_id, product_id, variant_id, quantity, reason) values (org_a, v_p, v_v, -10, 'withdrawal');
      assert false, 'stock went below zero';
    exception when raise_exception then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.stock_moves where org_id = org_a;      assert n = 0, 'B sees stock movements of A';
    select count(*) into n from public.shop_stock(org_a);                     assert n = 0, 'B reads the Lager of A';
    begin
      insert into public.stock_moves (org_id, product_id, quantity, reason) values (org_b, v_p, 5, 'receipt');
      assert false, 'B booked stock on a product of A';
    exception when insufficient_privilege or raise_exception then null; end;
    select count(*) into n from public.products where org_id = org_a;         assert n = 0, 'B sees products of A';
    select count(*) into n from public.product_variants where org_id = org_a; assert n = 0, 'B sees variants of A';
    select count(*) into n from public.shop_orders where org_id = org_a;      assert n = 0, 'B sees shop orders of A';
    select count(*) into n from public.product_tracks where org_id = org_a;   assert n = 0, 'B sees tracks of A';
    begin
      insert into public.product_tracks (org_id, product_id, title, master_key, master_name) values (org_b, v_p, 'x', 'k', 'x.wav');
      assert false, 'B attached a track to a product of A';
    exception when insufficient_privilege or raise_exception then null; end;
    select count(*) into n from public.shop_settings where org_id = org_a;    assert n = 0, 'B sees shop settings of A';
    update public.products set name = 'X' where org_id = org_a;
    reset role;
    select count(*) into n from public.products where org_id = org_a and name = 'X'; assert n = 0, 'B changed a product of A';
  end;

  -- MCP connections: a person adds their own (only for orgs they belong to); B doesn't see A's
  declare v_conn uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.mcp_connections (org_id, user_id, client_id, client_name) values (org_a, a, 'iso-client', 'Claude') returning id into v_conn;
    begin
      insert into public.mcp_connections (org_id, user_id, client_id) values (org_a, b, 'iso-client-2');
      assert false, 'a connection was added for someone else';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.mcp_connections where org_id = org_a;  assert n = 0, 'B sees MCP connections of A';
    begin
      insert into public.mcp_connections (org_id, user_id, client_id) values (org_a, b, 'iso-client-3');
      assert false, 'B connected to an org B is not in';
    exception when insufficient_privilege then null; end;
    reset role;
  end;

  -- Automations: an event of the trigger type starts one run per active workflow; B sees nothing
  insert into public.org_modules (org_id, module_key) values (org_a, 'automations') on conflict do nothing;
  declare v_wf uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.workflows (org_id, name, active, trigger_type, graph) values (org_a, 'Test', true, 'iso.tested', '{"nodes": [], "edges": []}') returning id into v_wf;
    reset role;
    perform public.emit_event(org_a, 'iso.tested', '{"x": 1}'::jsonb);
    perform public.emit_event(org_a, 'workflow.notified', '{"x": 1}'::jsonb);
    select count(*) into n from public.workflow_runs where workflow_id = v_wf;        assert n = 1, 'an event starts one run (workflow events start none)';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.workflows where org_id = org_a;               assert n = 0, 'B sees workflows of A';
    select count(*) into n from public.workflow_runs where org_id = org_a;           assert n = 0, 'B sees workflow runs of A';
    reset role;
  end;

  -- Contacts merge: everything of D moves to K, D goes to the trash, chosen fields come from D; guards hold
  declare v_k uuid; v_d uuid; v_x uuid; v_f uuid; v_z uuid; v_type uuid; v_doc uuid; v_m uuid; v_wf uuid; v_runs int; v_row record; v_course uuid; v_obj uuid; v_rent uuid;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.contacts (org_id, first_name, last_name, email, tags) values (org_a, 'Anna', 'Muster', 'k@merge.test', '{a}') returning id into v_k;
    insert into public.contacts (org_id, first_name, last_name, email, tags, unsubscribed_at) values (org_a, ' anna', 'muster  ', 'd@merge.test', '{A,b}', now()) returning id into v_d;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'X', 'x@merge.test') returning id into v_x;
    select count(*) into n from public.contact_duplicates(org_a) where a_id = least(v_k, v_d) and b_id = greatest(v_k, v_d);
    assert n = 1, 'duplicates by name (case, spaces)';
    insert into public.contact_notes (org_id, contact_id, body) values (org_a, v_k, 'K'), (org_a, v_d, 'D');
    v_type := (select id from public.membership_types where org_id = org_a limit 1);
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_d, v_type, '2022-01-01', '2022-12-31') returning id into v_m;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, ends_on) values (org_a, v_x, v_type, '2022-06-01', '2022-08-31');
    insert into public.documents (org_id, kind, contact_id, recipient_name, recipient_address, service_from)
      values (org_a, 'invoice', v_d, 'Anna D', 'Str. 1\n12345 Ort', current_date) returning id into v_doc;
    insert into public.document_items (org_id, document_id, position, title, unit, unit_price, tax_rate) values (org_a, v_doc, 0, 'Leistung', 'hour', 5000, 19);
    perform public.issue_document(v_doc);
    insert into public.workflows (org_id, name, active, trigger_type, graph) values (org_a, 'Merge', true, 'record:memberships:update', '{"nodes": [], "edges": []}') returning id into v_wf;
    -- Same person twice in a full course (D has the place, Z and then K wait) and on one rental (D main tenant, K member)
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Z', 'z@merge.test') returning id into v_z;
    insert into public.courses (org_id, title, capacity) values (org_a, 'Merge-Kurs', 1) returning id into v_course;
    insert into public.course_participants (org_id, course_id, contact_id) values (org_a, v_course, v_d);
    insert into public.course_participants (org_id, course_id, contact_id) values (org_a, v_course, v_z); -- waits longer than K
    insert into public.course_participants (org_id, course_id, contact_id) values (org_a, v_course, v_k);
    insert into public.rental_objects (org_id, kind, name, rentable) values (org_a, 'room', 'Merge-Raum', true) returning id into v_obj;
    insert into public.rentals (org_id, object_id, starts_at) values (org_a, v_obj, '2027-01-01') returning id into v_rent;
    insert into public.rental_contacts (org_id, rental_id, contact_id, role) values (org_a, v_rent, v_d, 'main'), (org_a, v_rent, v_k, 'member');
    reset role;
    update public.contacts set member_code = 'ABCDEFGHJKLM' where id = v_d;
    insert into public.contacts (org_id, email) values (org_b, 'f@merge.test') returning id into v_f;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform public.merge_contacts(v_x, v_d);
      assert false, 'overlapping memberships must stop the merge';
    exception when raise_exception then assert sqlerrm = 'membership_overlap', 'overlap: ' || sqlerrm; end;
    begin
      perform public.merge_contacts(v_k, v_k);
      assert false, 'merge with itself';
    exception when raise_exception then assert sqlerrm = 'merge_same', 'same: ' || sqlerrm; end;
    begin
      perform public.merge_contacts(v_k, v_f);
      assert false, 'merge with a contact of another org';
    exception when raise_exception then assert sqlerrm = 'merge_not_found', 'foreign: ' || sqlerrm; end;
    reset role;
    select deleted_at is null as live, (select count(*) from public.contact_notes where contact_id = v_d) as notes into v_row from public.contacts where id = v_d;
    assert v_row.live and v_row.notes = 1, 'a failed merge changes nothing';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform public.merge_contacts(v_k, v_d);
      assert false, 'B must not merge contacts of A';
    exception when raise_exception then assert sqlerrm = 'not_allowed', 'B: ' || sqlerrm; end;
    select count(*) into n from public.contact_duplicates(org_a);               assert n = 0, 'B sees duplicates of A';
    reset role;
    select count(*) into v_runs from public.workflow_runs where workflow_id = v_wf;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    assert public.merge_contacts(v_k, v_d, '{email,member_code}', 'Zusammengeführt') = v_k, 'merge returns the kept contact';
    reset role;
    select count(*) into n from public.contact_notes where contact_id = v_k;    assert n = 3, 'notes moved + merge note';
    select count(*) into n from public.memberships where id = v_m and contact_id = v_k; assert n = 1, 'membership moved';
    select * into v_row from public.contacts where id = v_d;
    assert v_row.deleted_at is not null and v_row.member_code is null and v_row.email = 'd@merge.test', 'dropped contact in the trash, card code freed';
    select * into v_row from public.contacts where id = v_k;
    assert v_row.email = 'd@merge.test' and v_row.member_code = 'ABCDEFGHJKLM', 'taken email + card code';
    assert v_row.tags = '{a,b}', 'tags united: ' || v_row.tags::text;
    assert v_row.unsubscribed_at is not null and v_row.first_name = 'Anna', 'opt-out wins, untaken fields stay';
    select * into v_row from public.documents where id = v_doc;
    assert v_row.contact_id = v_k and v_row.recipient_name = 'Anna D', 'issued invoice moves, recipient frozen';
    select count(*) into n from public.workflow_runs where workflow_id = v_wf;  assert n = v_runs, 'merge starts no workflow runs';
    select count(*) into n from public.contact_duplicates(org_a) where v_k in (a_id, b_id); assert n = 0, 'merged pair is no duplicate any more';
    select count(*) into n from public.course_participants where course_id = v_course and contact_id = v_k and status = 'enrolled'; assert n = 1, 'merge keeps the better course place';
    select count(*) into n from public.course_participants where course_id = v_course and contact_id = v_z and status = 'waiting'; assert n = 1, 'merge moves nobody else up';
    select count(*) into n from public.hub_events where org_id = org_a and type = 'course.moved_up' and payload->>'contact_id' = v_z::text; assert n = 0, 'merge mails nobody a course place';
    select count(*) into n from public.rental_contacts where rental_id = v_rent and contact_id = v_k and role = 'main'; assert n = 1, 'merge keeps the main tenant';
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      update public.documents set contact_id = v_x where id = v_doc;
      assert false, 'issued invoice link stays frozen outside a merge';
    exception when raise_exception then null; end;
    reset role;
  end;

  -- API keys: the service role gets org rights only with a live key of that org (x-api-key-hash + x-org-id),
  -- only for the key's permissions that its creator (A, owner) still has; never owner rights.
  reset role;
  -- created_by comes from the audit trigger (auth.uid()), so insert each key "as" its creator
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.api_keys (org_id, name, prefix, key_hash, permissions) values (org_a, 'k', 'roots_aaaaaa', repeat('b', 64), '{events.manage}');
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  insert into public.api_keys (org_id, name, prefix, key_hash, permissions) values (org_a, 'c', 'roots_cccccc', repeat('d', 64), '{events.manage}');
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('request.headers', json_build_object('x-org-id', org_a)::text, true);
  assert not public.has_perm(org_a, 'events.manage'), 'service role without key has no org rights';
  perform set_config('request.headers', json_build_object('x-org-id', org_a, 'x-api-key-hash', repeat('b', 64))::text, true);
  assert public.has_perm(org_a, 'events.manage'), 'live key passes its permission';
  assert public.is_member(org_a), 'live key counts as member';
  assert not public.has_perm(org_a, 'crm.manage'), 'key passes only its own permissions';
  assert not public.is_owner(org_a), 'keys never get owner rights';
  assert not public.has_perm(org_b, 'events.manage'), 'key passes nothing in another org';
  -- changes made with the key are attributed to its creator, and the log says it came via the key
  declare v_loc uuid; v_by uuid; v_via text;
  begin
    insert into public.locations (org_id, name) values (org_a, 'Via API') returning id, created_by into v_loc, v_by;
    assert v_by = a, 'API write not attributed to the key creator';
    select via into v_via from public.audit_log where table_name = 'locations' and row_id = v_loc::text order by at desc limit 1;
    assert v_via like 'api_key:%', 'audit log does not say the change came via an API key';
  end;
  perform set_config('request.headers', json_build_object('x-org-id', org_b, 'x-api-key-hash', repeat('b', 64))::text, true);
  assert not public.has_perm(org_b, 'events.manage'), 'key with another org header passes nothing';
  perform set_config('request.headers', json_build_object('x-org-id', org_a, 'x-api-key-hash', repeat('d', 64))::text, true);
  assert not public.has_perm(org_a, 'events.manage'), 'key cannot exceed its creator (C is a plain member)';
  -- can_assign_type with a key: the creator's role decides (b: owner A, d: member C)
  declare v_ro uuid; v_rm uuid;
  begin
    insert into public.membership_types (org_id, name, assign_roles) values (org_a, 'Key-Inhaber', array[(select id from public.roles where org_id = org_a and is_owner)]) returning id into v_ro;
    insert into public.membership_types (org_id, name, assign_roles) values (org_a, 'Key-Mitglied', array[(select id from public.roles where org_id = org_a and name ->> 'en' = 'Member')]) returning id into v_rm;
    perform set_config('request.headers', json_build_object('x-org-id', org_a, 'x-api-key-hash', repeat('b', 64))::text, true);
    assert public.can_assign_type(org_a, v_ro), 'key of an owner may assign owner-only types';
    perform set_config('request.headers', json_build_object('x-org-id', org_a, 'x-api-key-hash', repeat('d', 64))::text, true);
    assert public.can_assign_type(org_a, v_rm), 'key whose creator role is listed may assign';
    assert not public.can_assign_type(org_a, v_ro), 'key whose creator role is not listed may not assign';
  end;
  update public.api_keys set expires_at = now() - interval '1 second' where key_hash = repeat('b', 64);
  perform set_config('request.headers', json_build_object('x-org-id', org_a, 'x-api-key-hash', repeat('b', 64))::text, true);
  assert not public.has_perm(org_a, 'events.manage'), 'expired key passes nothing';
  update public.api_keys set expires_at = null, revoked_at = now() where key_hash = repeat('b', 64);
  assert not public.has_perm(org_a, 'events.manage'), 'revoked key passes nothing';
  perform set_config('request.headers', '{}', true);
  perform set_config('request.jwt.claims', '{}', true);

  -- x-org-id header: C is now in A and B, but with the header only sees the active org
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.orgs;                                   assert n = 2, 'C is in two orgs';
  perform set_config('request.headers', json_build_object('x-org-id', org_a)::text, true);
  select count(*) into n from public.orgs;                                   assert n = 1, 'header should scope to one org';
  select count(*) into n from public.org_members where org_id = org_b;       assert n = 0, 'header should hide the other org';
  perform set_config('request.headers', json_build_object('x-org-id', org_b)::text, true);
  select count(*) into n from public.org_members where org_id = org_a;       assert n = 0, 'header should hide org A';
  perform set_config('request.headers', json_build_object('x-org-id', gen_random_uuid())::text, true);
  select count(*) into n from public.orgs;                                   assert n = 0, 'unknown org header grants nothing';
  perform set_config('request.headers', '{}', true);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from public.orgs where id = org_b;
  get diagnostics n = row_count;                                             assert n = 1, 'admin should delete orgs';
  perform public.admin_delete_user(b);                                       -- now allowed
  reset role;

  -- invites: renewing a link = updating token_hash/expires_at; managers only, owner invites only by owners
  insert into public.invites (org_id, email, role_id, token_hash) values
    (org_a, 'own@isolation.test', (select id from public.roles where org_id = org_a and is_owner), 'iso-hash-1'),
    (org_a, 'mem@isolation.test', (select id from public.roles where org_id = org_a and name ->> 'en' = 'Member'), 'iso-hash-2');
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.invites set token_hash = 'iso-hash-3' where email = 'mem@isolation.test';
  get diagnostics n = row_count;                                             assert n = 0, 'a plain member renewed an invite';
  reset role;
  update public.org_members set role_id = (select id from public.roles where org_id = org_a and name ->> 'en' = 'Admin')
    where org_id = org_a and user_id = c;
  set local role authenticated;
  update public.invites set token_hash = 'iso-hash-3' where email = 'own@isolation.test';
  get diagnostics n = row_count;                                             assert n = 0, 'a non-owner renewed an owner invite';
  update public.invites set token_hash = 'iso-hash-4', expires_at = now() + interval '7 days' where email = 'mem@isolation.test';
  get diagnostics n = row_count;                                             assert n = 1, 'an admin should renew an invite link';
  begin
    update public.invites set accepted_at = now() where email = 'mem@isolation.test';
    assert false, 'an admin marked an invite accepted';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Visit limit at the door (#17): the membership type's list of event types says which events count (no list = all), the limit blocks counting events, override lets in, non-counting stay open
  declare v_t uuid; v_t2 uuid; v_c2 uuid; v_c uuid; v_e0 uuid; v_e1 uuid; v_e2 uuid; v_e3 uuid; v_x uuid; v_x2 uuid; v_j jsonb; v_s uuid; v_p uuid;
  begin
    insert into public.event_types (org_id, name) values (org_a, 'Session') returning id into v_s;
    insert into public.event_types (org_id, name) values (org_a, 'Party') returning id into v_p;
    insert into public.membership_types (org_id, name, visit_limit, visit_event_types) values (org_a, 'Probe', 2, array[v_s]) returning id into v_t;
    begin insert into public.membership_types (org_id, name, visit_event_types) values (org_a, 'Leer', '{}'); assert false, 'an empty list is not a rule (null = all)';
    exception when check_violation then null; end;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Probe', 'probe@x.de') returning id into v_c;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_c, v_t, current_date - 30);
    insert into public.events (org_id, title, slug, starts_at, event_type_id) values
      (org_a, 'E0', 'vl-e0', now(), v_s), (org_a, 'E1', 'vl-e1', now(), v_s), (org_a, 'E2', 'vl-e2', now(), v_s),
      (org_a, 'E3', 'vl-e3', now(), v_s), (org_a, 'X', 'vl-x', now(), v_p), (org_a, 'X2', 'vl-x2', now(), null); -- X2: no type = does not count
    select id into v_e0 from public.events where org_id = org_a and slug = 'vl-e0'; select id into v_e1 from public.events where org_id = org_a and slug = 'vl-e1';
    select id into v_e2 from public.events where org_id = org_a and slug = 'vl-e2'; select id into v_e3 from public.events where org_id = org_a and slug = 'vl-e3';
    select id into v_x from public.events where org_id = org_a and slug = 'vl-x';   select id into v_x2 from public.events where org_id = org_a and slug = 'vl-x2';
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.member_door(v_e0, '', v_c, true);
    reset role;
    update public.tickets set checked_in_at = now() - interval '60 days' where event_id = v_e0 and contact_id = v_c; -- before this membership started
    set local role authenticated;
    v_j := public.member_door(v_e1, '', v_c, false);            assert v_j->>'result' = 'member', 'lookup below limit';
    assert (v_j->>'visits')::int = 0 and (v_j->>'visit_limit')::int = 2, 'visits before starts_on do not count; row carries the limit';
    v_j := public.member_door(v_x, '', v_c, false);             assert (v_j->>'event_counts')::boolean = false, 'event_counts follows the list (Party is not in it)';
    v_j := public.member_door(v_x, '', v_c, true);              assert v_j->>'result' = 'ok' and (v_j->>'visits')::int = 0, 'non-counting check-in lets in but does not count';
    select count(*) into n from public.tickets where event_id = v_x and contact_id = v_c and status = 'used'; assert n = 1, 'non-counting check-in is a used ticket (real headcount)';
    v_j := public.member_door(v_e1, '', v_c, true);             assert (v_j->>'visits')::int = 1, 'counting check-in counts';
    reset role;  -- door_stats is service_role only
    assert (public.door_stats(v_e1)->>'door_in')::int = 0, 'member check-ins are not door sales';
    set local role authenticated;
    v_j := public.member_door(v_e2, '', v_c, true);             assert (v_j->>'visits')::int = 2, 'second counts';
    v_j := public.member_door(v_e2, '', v_c, false);            assert v_j->>'result' = 'already', 'already beats limit';
    v_j := public.member_door(v_x2, '', v_c, false);            assert (v_j->>'event_counts')::boolean = false, 'an event without a type does not count under a list';
    v_j := public.member_door(v_x2, '', v_c, true);             assert v_j->>'result' = 'ok', 'non-counting event stays open at the limit';
    v_j := public.member_door(v_e3, '', v_c, false);            assert v_j->>'result' = 'limit', 'lookup at limit';
    v_j := public.member_door(v_e3, '', v_c, true);             assert v_j->>'result' = 'limit', 'admit at limit is blocked';
    select count(*) into n from public.tickets where event_id = v_e3 and contact_id = v_c; assert n = 0, 'blocked = no ticket';
    v_j := public.member_door(v_e3, '', v_c, true, true);       assert v_j->>'result' = 'ok', 'override lets in';
    reset role;
    select count(*) into n from public.pay_orders where org_id = org_a and source_module = 'members' and (metadata->>'override')::boolean; assert n = 1, 'override is recorded on the order';
    assert not has_function_privilege('anon', 'public.member_door(uuid, text, uuid, boolean, boolean)', 'execute'), 'anon must not run member_door';
    update public.events set deleted_at = now() where id = v_e1;
    select (r->>'visits')::int into n from public.member_door_rows(org_a, v_e2, v_c) r; assert n = 2, 'visits at a trashed event do not count';
    -- a type without a list counts every event (also those the Probe list skips)
    insert into public.membership_types (org_id, name, visit_limit) values (org_a, 'Frei', 1) returning id into v_t2;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Frei', 'frei@x.de') returning id into v_c2;
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_c2, v_t2, current_date - 30);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    v_j := public.member_door(v_x, '', v_c2, true);             assert v_j->>'result' = 'ok' and (v_j->>'visits')::int = 1, 'without a list every event counts (X counts for this type)';
    v_j := public.member_door(v_x2, '', v_c2, false);           assert v_j->>'result' = 'limit', 'the list belongs to the membership type: limit 1 reached by one check-in at X';
    reset role;
  end;

  -- Door (#54): the search finds every contact (members first, with tags), a contact becomes a member of a type once its
  -- door order is paid (idempotent); a running membership blocks a second one
  declare v_ty uuid; v_ty2 uuid; v_c uuid; v_c2 uuid; v_e uuid; v_eb uuid; v_o uuid; v_o2 uuid; v_o3 uuid; v_m uuid; v_r record; v_meta jsonb;
    v_today date := (now() at time zone 'Europe/Berlin')::date;
  begin
    insert into public.membership_types (org_id, name) values (org_a, 'Door') returning id into v_ty;
    insert into public.membership_types (org_id, name) values (org_a, 'Voll') returning id into v_ty2;
    insert into public.contacts (org_id, first_name, last_name, email, tags) values (org_a, 'Doris', 'Doortest', 'doris@x.de', array['door', 'x']) returning id into v_c;
    insert into public.contacts (org_id, first_name, last_name, email, tags) values (org_a, 'Dora', 'Doortest', 'dora@x.de', array['door']) returning id into v_c2;
    insert into public.contacts (org_id, first_name, last_name) values (org_a, 'Dieter', 'Doortest');
    insert into public.memberships (org_id, contact_id, type_id, starts_on) values (org_a, v_c2, v_ty2, v_today - 10); -- Dora is a member of another type
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'Door', 'da-e', now()) returning id into v_e;
    insert into public.orgs (name, slug) values ('Org Door', 'iso-org-door') returning id into v_eb; -- org B is deleted by now: a fresh org A is no member of
    insert into public.events (org_id, title, slug, starts_at) values (v_eb, 'Door B', 'da-eb', now()) returning id into v_eb;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select * into v_r from public.member_door_search(v_e, 'Doris');
    assert v_r.contact_id = v_c and v_r.active_type is null and v_r.member_no is null and 'door' = any (v_r.tags), 'a contact without membership, with its tags';
    select * into v_r from public.member_door_search(v_e, 'Dora');
    assert v_r.contact_id = v_c2 and v_r.active_type = 'Voll', 'a running member shows the type';
    select count(*) into n from public.member_door_search(v_e, 'Doortest'); assert n = 3, 'every contact is found, members or not';
    select * into v_r from public.member_door_search(v_e, 'Doortest'); assert v_r.contact_id = v_c2, 'members first';
    begin perform public.member_door_search(v_eb, 'Doris'); assert false, 'door search on another org''s event';
    exception when raise_exception then assert sqlerrm = 'not_allowed', 'door search B: ' || sqlerrm; end;
    reset role;
    assert not has_function_privilege('authenticated', 'public.activate_membership(uuid)', 'execute'), 'activate_membership: service role only';
    assert not has_function_privilege('anon', 'public.activate_membership(uuid)', 'execute'), 'activate_membership: not for anon';
    v_meta := jsonb_build_object('door', true, 'activate', jsonb_build_object('contact_id', v_c, 'type_id', v_ty, 'starts_on', v_today,
      'dues', jsonb_build_array(jsonb_build_object('kind', 'entry', 'description', 'Eintritt', 'amount_cents', 1000, 'period_start', null))));
    insert into public.pay_orders (org_id, amount_total, source_module, source_id, status, metadata) values (org_a, 1000, 'members', v_e, 'open', v_meta) returning id into v_o2;
    assert public.activate_membership(v_o2) is null, 'unpaid order: nothing';
    select count(*) into n from public.memberships where contact_id = v_c; assert n = 0, 'unpaid order: no membership';
    insert into public.pay_orders (org_id, amount_total, source_module, source_id, status, metadata) values (org_a, 1000, 'members', v_e, 'paid', v_meta) returning id into v_o;
    v_m := public.activate_membership(v_o);
    assert v_m is not null and public.activate_membership(v_o) = v_m, 'paid: a membership, the same one on a second call';
    select count(*) into n from public.memberships where contact_id = v_c and type_id = v_ty and starts_on = v_today; assert n = 1, 'one membership from today';
    select count(*) into n from public.member_dues where membership_id = v_m and status = 'paid' and paid_on is not null and kind = 'entry'; assert n = 1, 'its dues are paid';
    assert (select jsonb_array_length(metadata->'due_ids') = 1 from public.pay_orders where id = v_o), 'the order knows its dues (refunds reopen them)';
    -- a full refund ends the membership today and cancels its dues (nobody is reminded of money they got back)
    assert not has_function_privilege('authenticated', 'public.refund_activation(uuid)', 'execute'), 'refund_activation: service role only';
    perform public.refund_activation(v_o);
    assert (select ends_on is null from public.memberships where id = v_m), 'not refunded: nothing changes';
    update public.pay_orders set status = 'refunded' where id = v_o;
    perform public.refund_activation(v_o);
    perform public.refund_activation(v_o);
    assert (select ends_on = v_today from public.memberships where id = v_m), 'a refund ends the membership today';
    select count(*) into n from public.member_dues where membership_id = v_m and status = 'cancelled'; assert n = 1, 'a refund cancels its dues';
    -- a membership running today blocks a second one; the paid order says why (the door shows: give the money back)
    insert into public.pay_orders (org_id, amount_total, source_module, source_id, status, metadata) values (org_a, 1000, 'members', v_e, 'paid', v_meta) returning id into v_o3;
    assert public.activate_membership(v_o3) is null, 'a running membership blocks a second one';
    assert (select metadata->>'activate_failed' = 'overlap' from public.pay_orders where id = v_o3), 'the paid order says why';
    -- an ended membership is history: not active any more
    update public.memberships set ends_on = v_today - 1 where contact_id = v_c2 and type_id = v_ty2;
    set local role authenticated;
    select * into v_r from public.member_door_search(v_e, 'Dora');
    assert v_r.active_type is null and v_r.member_no is not null, 'an ended membership keeps the number, not active';
    reset role;
  end;

  -- Event types: per org, an event and a membership type may only use their own org's types, a type in use can't be deleted
  declare v_ta uuid; v_tx uuid; v_x uuid; v_e uuid;
  begin
    insert into public.orgs (name, slug) values ('Org X', 'iso-org-x') returning id into v_x;
    insert into public.event_types (org_id, name) values (org_a, 'Klubnacht') returning id into v_ta;
    insert into public.event_types (org_id, name) values (v_x, 'Fremd') returning id into v_tx;
    begin insert into public.events (org_id, title, slug, starts_at, event_type_id) values (org_a, 'X', 'et-x', now(), v_tx); assert false, 'foreign type rejected';
    exception when foreign_key_violation then null; end;
    begin insert into public.membership_types (org_id, name, visit_event_types) values (org_a, 'Fremdtyp', array[v_tx]); assert false, 'a membership type counted another org''s type';
    exception when others then if sqlerrm <> 'invalid_input' then raise; end if; end;
    insert into public.events (org_id, title, slug, starts_at, event_type_id) values (org_a, 'Mit Typ', 'et-ok', now(), v_ta) returning id into v_e;
    begin delete from public.event_types where id = v_ta; assert false, 'type in use must not be deleted';
    exception when foreign_key_violation then null; end;
    -- a type only a membership type counts can't be deleted either (same error), until the list drops it
    declare v_m uuid; v_mt uuid;
    begin
      insert into public.event_types (org_id, name) values (org_a, 'Nur gezählt') returning id into v_m;
      insert into public.membership_types (org_id, name, visit_event_types) values (org_a, 'Zählt Typ', array[v_m]) returning id into v_mt;
      begin delete from public.event_types where id = v_m; assert false, 'a type a membership type counts was deleted';
      exception when foreign_key_violation then null; end;
      update public.membership_types set visit_event_types = null where id = v_mt;
      delete from public.event_types where id = v_m;
      get diagnostics n = row_count;                                           assert n = 1, 'a type nobody uses can be deleted';
    end;
    assert not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('events', 'event_types') and column_name = 'counts_visit'), 'counts_visit is gone (the rule lives on the membership type)';
    update public.org_members set role_id = (select id from public.roles where org_id = org_a and name ->> 'en' = 'Member') where org_id = org_a and user_id = c;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); -- plain Member: no events.manage
    set local role authenticated;
    begin insert into public.event_types (org_id, name) values (org_a, 'Member'); assert false, 'plain member wrote a type';
    exception when insufficient_privilege then null; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); -- the owner writes through the policies
    set local role authenticated;
    select count(*) into n from public.event_types where org_id = v_x; assert n = 0, 'owner of A sees types of another org';
    begin insert into public.event_types (org_id, name) values (v_x, 'Hack'); assert false, 'A wrote a type into another org';
    exception when insufficient_privilege then null; end;
    insert into public.event_types (org_id, name) values (org_a, 'Owner');
    update public.event_types set name = 'Owner 2' where org_id = org_a and name = 'Owner';
    get diagnostics n = row_count;                                             assert n = 1, 'owner edits a type';
    delete from public.event_types where org_id = org_a and name = 'Owner 2';
    get diagnostics n = row_count;                                             assert n = 1, 'owner deletes an unused type';
    -- copy_event: copies as a series (source joins it), new slugs, same type; another org's event can't be copied
    declare v_ids uuid[]; v_sr uuid := gen_random_uuid(); v_fe uuid;
    begin
      v_ids := public.copy_event(v_e, array[now() + interval '7 days', now() + interval '14 days'], v_sr, 'draft');
      assert cardinality(v_ids) = 2, 'two copies';
      select count(*) into n from public.events where series_id = v_sr and event_type_id = v_ta and status = 'draft'; assert n = 3, 'source + copies: drafts of the same type in the series';
      select count(*) into n from public.events where id = v_e and series_id = v_sr; assert n = 1, 'the source joins the series';
      select count(distinct slug) into n from public.events where series_id = v_sr; assert n = 3, 'every date has its own slug';
      -- picked parts only: shifts and line-up move with the date, ticket types only when picked
      reset role;
      insert into public.ticket_types (org_id, event_id, name, price) values (org_a, v_e, 'Normal', 1000);
      insert into public.shifts (org_id, event_id, title, starts_at, ends_at, needed) select org_a, v_e, 'Bar', starts_at, starts_at + interval '4 hours', 2 from public.events where id = v_e;
      insert into public.event_slots (org_id, event_id, title, starts_at) select org_a, v_e, 'DJ', starts_at + interval '1 hour' from public.events where id = v_e;
      set local role authenticated;
      v_ids := public.copy_event(v_e, array[now() + interval '21 days'], null, 'draft', array['shifts', 'lineup']);
      select count(*) into n from public.ticket_types where event_id = v_ids[1];  assert n = 0, 'ticket types not picked';
      select count(*) into n from public.shifts s join public.events e on e.id = s.event_id where s.event_id = v_ids[1] and s.needed = 2 and s.starts_at = e.starts_at; assert n = 1, 'the shift moves with the date';
      select count(*) into n from public.event_slots s join public.events e on e.id = s.event_id where s.event_id = v_ids[1] and s.starts_at = e.starts_at + interval '1 hour'; assert n = 1, 'the line-up moves with the date';
      reset role;
      insert into public.events (org_id, title, slug, starts_at) values (v_x, 'Fremd', 'fremd-ev', now()) returning id into v_fe;
      set local role authenticated;
      begin perform public.copy_event(v_fe, array[now()]); assert false, 'A copied an event of another org';
      exception when others then if sqlerrm <> 'not_allowed' then raise; end if; end;
    end;
    reset role;
    assert not has_function_privilege('anon', 'public.copy_event(uuid, timestamptz[], uuid, text, text[])', 'execute'), 'anon must not copy events';
    -- members-only ticket types: never in the public offer, only via ticket_offer_for (service role)
    declare v_pe uuid;
    begin
      insert into public.events (org_id, title, slug, starts_at, status) values (org_a, 'Mitglieder', 'mo-ev', now() + interval '3 days', 'published') returning id into v_pe;
      insert into public.ticket_types (org_id, event_id, name, price) values (org_a, v_pe, 'Normal', 1000);
      insert into public.ticket_types (org_id, event_id, name, price, members_only) values (org_a, v_pe, 'Mitglied', 500, true);
      select count(*) into n from public.ticket_offer(v_pe); assert n = 1, 'public offer hides members-only types';
      select count(*) into n from public.ticket_offer_for(v_pe, null, null, true) where members_only and vat_rate = (select coalesce((select case when tax_mode = 'small_business' then 0 else ticket_vat_rate end from public.org_billing where org_id = org_a), 19)); assert n = 1, 'member offer has them, with the org''s ticket VAT rate';
      assert not has_function_privilege('anon', 'public.ticket_offer_for(uuid, text, text, boolean)', 'execute'), 'anon must not ask for the member offer';
      assert not has_function_privilege('authenticated', 'public.ticket_offer_for(uuid, text, text, boolean)', 'execute'), 'signed-in users must not ask for the member offer';
    end;
    assert not has_table_privilege('anon', 'public.event_types', 'select'), 'anon sees no types';
    assert not has_column_privilege('anon', 'public.events', 'event_type_id', 'select'), 'anon must not read events.event_type_id';
  end;

  -- contact search over custom values: text and numbers only, nothing for a non-object
  assert public.custom_text('{"nr":"TA-90","n":7,"ok":true}') = '7 TA-90', 'custom_text keeps text + numbers, drops booleans';
  assert public.custom_text('[]') is null and public.custom_text('{"ok":true}') is null, 'custom_text: nothing to search';

  -- Bank data, card codes, door list (#37): bank columns only through membership_bank() with members.manage, the contact
  -- history hides card codes, the door's offline list carries a hash instead of the card code
  insert into public.org_modules (org_id, module_key) values (org_a, 'members'), (org_a, 'tickets'), (org_a, 'crm') on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.roles set permissions = '{members.view,crm.view,tickets.scan}' where org_id = org_a and name ->> 'en' = 'Member'; -- C: may look, not manage
  declare v_ty uuid; v_c uuid; v_m uuid; v_e uuid; v_j jsonb;
  begin
    insert into public.membership_types (org_id, name) values (org_a, 'Bank') returning id into v_ty;
    insert into public.contacts (org_id, first_name, email) values (org_a, 'Bank', 'bank@x.de') returning id into v_c;
    insert into public.memberships (org_id, contact_id, type_id, starts_on, iban, account_holder) values (org_a, v_c, v_ty, current_date - 1, 'DE02120300000000202051', 'Bank Holder') returning id into v_m;
    update public.contacts set member_code = 'BCDEFGHJKLMN' where id = v_c;
    insert into public.events (org_id, title, slug, starts_at) values (org_a, 'Bank', 'bank-37', now()) returning id into v_e;
    assert not has_column_privilege('authenticated', 'public.memberships', 'iban', 'select'), 'nobody reads memberships.iban directly';
    assert not has_column_privilege('authenticated', 'public.memberships', 'bic', 'select'), 'nobody reads memberships.bic directly';
    assert not has_column_privilege('authenticated', 'public.memberships', 'account_holder', 'select'), 'nobody reads memberships.account_holder directly';
    assert has_column_privilege('authenticated', 'public.memberships', 'has_mandate', 'select'), 'has_mandate stays readable';
    assert not has_function_privilege('anon', 'public.membership_bank(uuid[])', 'execute'), 'anon must not run membership_bank';

    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.memberships where id = v_m and has_mandate;   assert n = 1, 'members.view sees that a mandate exists';
    begin
      perform iban from public.memberships where id = v_m;
      assert false, 'members.view read an IBAN';
    exception when insufficient_privilege then null; end;
    select count(*) into n from public.membership_bank(array[v_m]);                   assert n = 0, 'members.view gets no bank data';
    select count(*) into n from public.contact_changes(v_c);                          assert n >= 1, 'the card code change is in the history';
    select count(*) into n from public.contact_changes(v_c) where old ? 'member_code' or new ? 'member_code'; assert n = 0, 'the history hides card codes';
    v_j := public.member_door_list(v_e);
    assert not exists (select 1 from jsonb_array_elements(v_j) x where x ? 'code'), 'the door list carries no card codes';
    assert exists (select 1 from jsonb_array_elements(v_j) x where x ->> 'contact_id' = v_c::text and x ->> 'code_hash' = encode(sha256(convert_to('BCDEFGHJKLMN', 'UTF8')), 'hex')), 'the door list carries the code hash';
    reset role;

    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select iban into v_text from public.membership_bank(array[v_m]);                  assert v_text = 'DE02120300000000202051', 'members.manage gets the bank data';
    reset role;

    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.membership_bank(array[v_m]);                   assert n = 0, 'B gets no bank data of A';
    reset role;
  end;

  -- Mail template migration: behaviour
  declare v_o1 uuid; v_o2 uuid; v_au uuid; v_au2 uuid; v_au3 uuid; v_s3 uuid; v_s uuid; v_wf uuid; v_wf2 uuid; v_tpl uuid := gen_random_uuid();
  begin
    insert into public.orgs (name, slug) values ('Org MT1', 'iso-org-mt1') returning id into v_o1;
    insert into public.orgs (name, slug) values ('Org MT2', 'iso-org-mt2') returning id into v_o2;
    delete from public.org_modules where org_id in (v_o1, v_o2);
    insert into public.org_modules (org_id, module_key) values (v_o1, 'email'), (v_o1, 'automations'), (v_o2, 'email');
    insert into public.email_automations (org_id, name, event_type, delay_minutes, subject, body, active)
      values (v_o1, 'Auto 1', 'ticket.sold', 30, 'Hi', 'Body', true) returning id into v_au;
    insert into public.email_automations (org_id, name, event_type, delay_minutes, subject, body, active)
      values (v_o2, 'Auto 2', 'ticket.sold', 30, 'Hi', 'Body', true) returning id into v_au2;
    insert into public.email_sends (org_id, automation_id, to_email, send_after, status)
      values (v_o1, v_au, 'x@isolation.test', now() + interval '1 hour', 'queued') returning id into v_s;

    v_wf := public.migrate_email_automation(v_au, jsonb_build_object('id', v_tpl, 'name', 'T', 'subject', 'Hi', 'body', 'Body', 'format', 'rich'),
      '{"nodes": [], "edges": []}', 'n1');
    assert v_wf is not null, 'migration returns the workflow id';
    assert exists (select 1 from public.email_sends where id = v_s and automation_id is null and workflow_id = v_wf and workflow_node = 'n1'), 'queued send moved to the workflow';
    assert exists (select 1 from public.email_automations where id = v_au and not active and workflow_id = v_wf and migrated_at is not null), 'old automation switched off + marked';
    assert exists (select 1 from public.workflows where id = v_wf and active and org_id = v_o1), 'new workflow is active';

    v_wf2 := public.migrate_email_automation(v_au, jsonb_build_object('id', gen_random_uuid(), 'name', 'T2', 'subject', 'Hi', 'body', 'Body', 'format', 'rich'),
      '{"nodes": [], "edges": []}', 'n1');
    assert v_wf2 = v_wf, 'second call returns the same workflow';
    select count(*) into n from public.workflows where org_id = v_o1;       assert n = 1, 'no second workflow';
    select count(*) into n from public.email_templates where org_id = v_o1; assert n = 1, 'no second template';

    assert public.migrate_email_automation(v_au2, jsonb_build_object('id', gen_random_uuid(), 'name', 'T', 'subject', 'Hi', 'body', 'Body'),
      '{"nodes": [], "edges": []}', 'n1') is null, 'automations module off: nothing moves';
    assert exists (select 1 from public.email_automations where id = v_au2 and active and workflow_id is null and migrated_at is null), 'automation stays old';
    select count(*) into n from public.email_templates where org_id = v_o2; assert n = 0, 'no template without the module';

    insert into public.email_automations (org_id, name, event_type, delay_minutes, subject, body, active)
      values (v_o1, 'Auto 3', 'ticket.sold', 30, 'Hi', 'Body', false) returning id into v_au3;
    insert into public.email_sends (org_id, automation_id, to_email, send_after, status)
      values (v_o1, v_au3, 'y@isolation.test', now() + interval '1 hour', 'queued') returning id into v_s3;
    v_wf2 := public.migrate_email_automation(v_au3, jsonb_build_object('id', gen_random_uuid(), 'name', 'T3', 'subject', 'Hi', 'body', 'Body'), '{"nodes": [], "edges": []}', 'n1');
    assert exists (select 1 from public.email_sends where id = v_s3 and status = 'skipped' and workflow_id is null), 'inactive automation: waiting send is skipped, not moved';
    assert exists (select 1 from public.workflows where id = v_wf2 and not active), 'inactive automation: workflow stays off';

    insert into public.shop_settings (org_id, mails) values (v_o1, '{"paid": {"off": false, "message": "Danke"}}');
    n := public.migrate_shop_mails(v_o1, jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'name', 'Paid', 'subject', 'S', 'body', 'B', 'format', 'rich')),
      '{"paid": {"off": false, "template_id": "x"}}');
    assert n = 1, 'shop mails: first call adds templates';
    assert not exists (select 1 from public.shop_settings, jsonb_each(mails) e where org_id = v_o1 and e.value ? 'message'), 'no message left';
    n := public.migrate_shop_mails(v_o1, '[]', '{}');
    assert n = 0, 'shop mails: second call does nothing';
  end;

  assert not has_function_privilege('authenticated', 'public.migrate_email_automation(uuid, jsonb, jsonb, text)', 'execute'), 'migrate_email_automation: service role only';
  assert not has_function_privilege('authenticated', 'public.migrate_shop_mails(uuid, jsonb, jsonb)', 'execute'), 'migrate_shop_mails: service role only';
  assert not has_function_privilege('anon', 'public.migrate_email_automation(uuid, jsonb, jsonb, text)', 'execute'), 'migrate_email_automation: not for anon';
  assert not has_function_privilege('anon', 'public.migrate_shop_mails(uuid, jsonb, jsonb)', 'execute'), 'migrate_shop_mails: not for anon';

  raise exception 'isolation: all checks passed';
end $$;
