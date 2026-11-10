-- Réclamation ménage : description du problème par message vocal (photo et/ou audio)
alter table public.hk_photos alter column path drop not null;
alter table public.hk_photos add column audio_path text;
alter table public.hk_photos add constraint hk_photos_media check (path is not null or audio_path is not null);

-- Le bucket accepte aussi les enregistrements audio du téléphone (Android : webm/ogg, iPhone : mp4/aac)
update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/x-m4a']
 where id = 'hk-photos';

-- Envoi d'une réclamation : photo facultative, message vocal facultatif (au moins l'un des deux)
create or replace function public.hk_report_issue(p_token text, p_room uuid, p_photo_path text, p_audio_path text,
                                                  p_category text, p_note text, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_property uuid := private.hk_property(p_token); v public.hk_tasks; v_name text; v_prefix text;
begin
  if v_property is null then raise exception 'invalid link'; end if;
  if p_photo_path is null and p_audio_path is null then raise exception 'photo or audio required'; end if;
  v_prefix := v_property::text || '/' || p_token || '/';
  if p_photo_path is not null and (p_photo_path not like v_prefix || '%'
     or not exists (select 1 from storage.objects where bucket_id = 'hk-photos' and name = p_photo_path)) then
    raise exception 'invalid photo';
  end if;
  if p_audio_path is not null and (p_audio_path not like v_prefix || '%'
     or not exists (select 1 from storage.objects where bucket_id = 'hk-photos' and name = p_audio_path)) then
    raise exception 'invalid audio';
  end if;
  v_name := private.hk_cleaner(v_property, p_name);
  v := private.hk_task(v_property, p_room);
  insert into hk_photos (task_id, property_id, kind, category, note, path, audio_path, author_name)
  values (v.id, v_property, 'issue', coalesce(p_category, 'other'), nullif(left(trim(coalesce(p_note, '')), 500), ''),
          p_photo_path, p_audio_path, v_name);
end $$;
revoke execute on function public.hk_report_issue(text, uuid, text, text, text, text, text) from public;
grant execute on function public.hk_report_issue(text, uuid, text, text, text, text, text) to anon, authenticated;

-- Notification : signale le message vocal quand il n'y a pas de texte
create or replace function private.notify_hk_photo()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.kind = 'issue' then
    perform private.notify_property(new.property_id, 'hk_issue',
      jsonb_build_object('room', (select r.name from hk_tasks t join rooms r on r.id = t.room_id where t.id = new.task_id),
                         'category', new.category,
                         'note', coalesce(new.note, case when new.audio_path is not null then '🎤' end, ''),
                         'author', new.author_name),
      '/housekeeping');
  end if;
  return new;
end $$;
