-- Contrôle d'une chambre par le responsable : photos (plusieurs) et message vocal joints au contrôle
alter type public.hk_photo_kind add value if not exists 'inspection';

create or replace function public.hk_inspect(p_token text, p_room uuid, p_supervisor text, p_pin text, p_ok boolean, p_note text,
                                             p_photo_paths text[], p_audio_path text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_property uuid := private.hk_property(p_token);
  l public.housekeeping_links;
  v public.hk_tasks;
  v_prefix text;
  v_sup text;
  v_path text;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  if coalesce(array_length(p_photo_paths, 1), 0) > 6 then raise exception 'too many photos'; end if;
  select * into l from housekeeping_links where property_id = v_property for update;
  if l.supervisor_pin_hash is null then raise exception 'no supervisor pin'; end if;
  if l.locked_until is not null and l.locked_until > now() then raise exception 'locked'; end if;
  if crypt(coalesce(p_pin, ''), l.supervisor_pin_hash) <> l.supervisor_pin_hash then
    update housekeeping_links
      set failed_attempts = failed_attempts + 1,
          locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' end
      where property_id = v_property;
    return;
  end if;
  update housekeeping_links set failed_attempts = 0, locked_until = null where property_id = v_property;

  -- fichiers déjà envoyés dans le dossier du lien
  v_prefix := v_property::text || '/' || p_token || '/';
  foreach v_path in array coalesce(p_photo_paths, '{}') || coalesce(array[p_audio_path], '{}') loop
    if v_path is not null and (v_path not like v_prefix || '%'
       or not exists (select 1 from storage.objects where bucket_id = 'hk-photos' and name = v_path)) then
      raise exception 'invalid media';
    end if;
  end loop;

  v := private.hk_task(v_property, p_room);
  if v.finished_at is null then raise exception 'not finished'; end if;
  v_sup := private.hk_clean_name(p_supervisor);
  update hk_tasks set supervisor_name = v_sup, inspected_at = now(),
                      result = case when p_ok then 'approved'::hk_result else 'rejected'::hk_result end,
                      supervisor_note = nullif(trim(coalesce(p_note, '')), '')
  where id = v.id;
  perform private.hk_set_status(p_room, case when p_ok then 'inspected'::clean_status else 'dirty'::clean_status end);

  -- médias du contrôle (visibles dans le suivi du jour, pas dans les réclamations)
  foreach v_path in array coalesce(p_photo_paths, '{}') loop
    insert into hk_photos (task_id, property_id, kind, path, author_name, note, resolved)
    values (v.id, v_property, 'inspection', v_path, v_sup, null, true);
  end loop;
  if p_audio_path is not null then
    insert into hk_photos (task_id, property_id, kind, audio_path, author_name, resolved)
    values (v.id, v_property, 'inspection', p_audio_path, v_sup, true);
  end if;
end $$;
revoke execute on function public.hk_inspect(text, uuid, text, text, boolean, text, text[], text) from public;
grant execute on function public.hk_inspect(text, uuid, text, text, boolean, text, text[], text) to anon, authenticated;
