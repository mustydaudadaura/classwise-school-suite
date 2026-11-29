-- Let the administrator-confirmed registry purge remove weekly records of a deleted class or subject.
CREATE OR REPLACE FUNCTION public.guard_weekly_work_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _rec public.weekly_work_records%ROWTYPE; _rid uuid := COALESCE(NEW.record_id, OLD.record_id);
BEGIN
  IF current_setting('app.registry_purge', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  SELECT * INTO _rec FROM public.weekly_work_records WHERE id = _rid;
  IF TG_OP = 'DELETE' AND _rec.id IS NULL THEN RETURN OLD; END IF;
  IF _rec.status NOT IN ('draft','returned') THEN
    RAISE EXCEPTION 'This week has been submitted and can no longer be edited';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.record_id <> OLD.record_id OR NEW.subject_id <> OLD.subject_id) THEN
    RAISE EXCEPTION 'A weekly entry cannot be moved to another week or subject';
  END IF;
  IF NEW.school_id <> _rec.school_id THEN RAISE EXCEPTION 'This entry belongs to another school'; END IF;
  NEW.updated_by := auth.uid(); NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_weekly_work_entry() FROM PUBLIC, anon, authenticated;