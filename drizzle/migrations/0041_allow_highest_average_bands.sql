DO $migration$
DECLARE original text; updated text;
BEGIN
 original := pg_get_functiondef('public.validate_report_template()'::regprocedure);
 updated := replace(original, 'NOT IN (''total'',''average'',''ranges'')', 'NOT IN (''total'',''average'',''ranges'',''highest_bands'')');
 IF updated = original THEN RAISE EXCEPTION 'The ranking validation clause could not be located'; END IF;
 EXECUTE updated;
END
$migration$;