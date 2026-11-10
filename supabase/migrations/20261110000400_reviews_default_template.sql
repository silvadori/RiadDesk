-- Nouveaux riads : le message « Demande d'avis » contient déjà le lien {avis}
do $$
declare d text;
begin
  d := pg_get_functiondef('public.create_property(text,text,text,public.lang)'::regprocedure);
  d := replace(d, 'Un avis de votre part nous aiderait beaucoup.''', 'Un avis de votre part nous aiderait beaucoup : {avis}''');
  d := replace(d, 'A review would help us a lot.''', 'A review would help us a lot: {avis}''');
  d := replace(d, 'رأيكم يساعدنا كثيرا.''', 'رأيكم يساعدنا كثيرا: {avis}''');
  execute d;
end $$;
