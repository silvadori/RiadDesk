-- Le propriétaire peut supprimer les photos de ménage de son riad
create policy "owners delete hk photos files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'hk-photos' and private.is_owner(((storage.foldername(name))[1])::uuid));
