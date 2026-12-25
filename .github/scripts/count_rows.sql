-- Erzeugt eine Abfrage "Tabelle|Zeilen" für alle Tabellen im Schema public (sortiert, für diff geeignet).
-- COLLATE "C": Supabase und der Test-Container sortieren sonst verschieden, und diff meldet falsche Abweichungen.
SELECT 'SELECT line FROM (' || string_agg(format('SELECT %L || ''|'' || count(*) FROM public.%I', tablename, tablename), ' UNION ALL ' ORDER BY tablename)
       || ') AS t(line) ORDER BY line COLLATE "C"'
FROM pg_tables WHERE schemaname = 'public';
