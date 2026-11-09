-- Les règles d'accès appellent private.is_member / is_owner : un visiteur anonyme
-- doit obtenir "aucune ligne" (les fonctions renvoient false sans auth.uid()) plutôt qu'une erreur.
grant usage on schema private to anon;
grant execute on function private.is_member(uuid) to anon;
grant execute on function private.is_owner(uuid) to anon;
