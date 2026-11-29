-- Weekly Record of Work: one record per class and school week, a free-text entry per subject, and an append-only review history.
CREATE TABLE public.weekly_work_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  session text NOT NULL CHECK (length(btrim(session)) BETWEEN 4 AND 20),
  term public.term_name NOT NULL,
  week smallint NOT NULL CHECK (week BETWEEN 1 AND 16),
  week_ending date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','resubmitted','approved','returned')),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  submitted_by uuid,
  submitted_at timestamptz,
  submission_count integer NOT NULL DEFAULT 0,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_comment text CHECK (review_comment IS NULL OR length(review_comment) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_id, session, term, week)
);
CREATE INDEX weekly_work_records_school_idx ON public.weekly_work_records (school_id, session, term, status);
CREATE INDEX weekly_work_records_class_idx ON public.weekly_work_records (class_id);

CREATE TABLE public.weekly_work_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES public.weekly_work_records(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  work text NOT NULL DEFAULT '' CHECK (length(work) <= 4000),
  progress text CHECK (progress IS NULL OR progress IN ('completed','partial','not_taught','rescheduled')),
  remarks text CHECK (remarks IS NULL OR length(remarks) <= 1000),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (record_id, subject_id)
);
CREATE INDEX weekly_work_entries_subject_idx ON public.weekly_work_entries (subject_id);
CREATE INDEX weekly_work_entries_school_idx ON public.weekly_work_entries (school_id);

CREATE TABLE public.weekly_work_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES public.weekly_work_records(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('submitted','resubmitted','approved','returned','comment')),
  comment text CHECK (comment IS NULL OR length(comment) <= 2000),
  actor uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX weekly_work_history_record_idx ON public.weekly_work_history (record_id, created_at);
CREATE INDEX weekly_work_history_school_idx ON public.weekly_work_history (school_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.weekly_work_records, public.weekly_work_entries TO authenticated;
GRANT SELECT, INSERT ON public.weekly_work_history TO authenticated;
GRANT ALL ON public.weekly_work_records, public.weekly_work_entries, public.weekly_work_history TO service_role;

ALTER TABLE public.weekly_work_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_work_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_work_history ENABLE ROW LEVEL SECURITY;

-- Who may see / work on a class's weekly record: reviewers (academics.edit), the class's form master, or a teacher allocated to the class.
CREATE OR REPLACE FUNCTION public.can_access_weekly_work(_user_id uuid, _school_id uuid, _class_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _user_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.classes c WHERE c.id = _class_id AND c.school_id = _school_id)
    AND public.school_permission(_user_id, _school_id, 'academics.view')
    AND (public.school_permission(_user_id, _school_id, 'academics.edit')
         OR public.is_form_master(_user_id, _class_id)
         OR public.teaches_class(_user_id, _class_id))
$$;

-- Who may type a subject's weekly entry: reviewers, the class form master, or the teacher allocated to that subject in that class.
CREATE OR REPLACE FUNCTION public.can_write_weekly_entry(_user_id uuid, _record_id uuid, _subject_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.weekly_work_records r
    JOIN public.subjects s ON s.id = _subject_id AND s.school_id = r.school_id AND (s.class_id IS NULL OR s.class_id = r.class_id)
    WHERE r.id = _record_id
      AND public.can_access_weekly_work(_user_id, r.school_id, r.class_id)
      AND (public.school_permission(_user_id, r.school_id, 'academics.edit')
           OR public.is_form_master(_user_id, r.class_id)
           OR EXISTS (SELECT 1 FROM public.teacher_allocations a WHERE a.teacher_id = _user_id AND a.class_id = r.class_id AND a.subject_id = _subject_id))
  )
$$;
REVOKE EXECUTE ON FUNCTION public.can_access_weekly_work(uuid, uuid, uuid), public.can_write_weekly_entry(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_weekly_work(uuid, uuid, uuid), public.can_write_weekly_entry(uuid, uuid, uuid) TO authenticated;

CREATE POLICY "View weekly records" ON public.weekly_work_records FOR SELECT TO authenticated
  USING (public.can_access_weekly_work(auth.uid(), school_id, class_id));
CREATE POLICY "Start weekly records" ON public.weekly_work_records FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND status = 'draft' AND public.can_access_weekly_work(auth.uid(), school_id, class_id));
CREATE POLICY "Update weekly records" ON public.weekly_work_records FOR UPDATE TO authenticated
  USING (public.can_access_weekly_work(auth.uid(), school_id, class_id))
  WITH CHECK (public.can_access_weekly_work(auth.uid(), school_id, class_id));
CREATE POLICY "Delete draft weekly records" ON public.weekly_work_records FOR DELETE TO authenticated
  USING (status = 'draft' AND (created_by = auth.uid() OR public.school_permission(auth.uid(), school_id, 'academics.edit'))
         AND public.can_access_weekly_work(auth.uid(), school_id, class_id));

CREATE POLICY "View weekly entries" ON public.weekly_work_entries FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.weekly_work_records r WHERE r.id = record_id AND r.school_id = weekly_work_entries.school_id));
CREATE POLICY "Write weekly entries" ON public.weekly_work_entries FOR INSERT TO authenticated
  WITH CHECK (public.can_write_weekly_entry(auth.uid(), record_id, subject_id));
CREATE POLICY "Edit weekly entries" ON public.weekly_work_entries FOR UPDATE TO authenticated
  USING (public.can_write_weekly_entry(auth.uid(), record_id, subject_id))
  WITH CHECK (public.can_write_weekly_entry(auth.uid(), record_id, subject_id));
CREATE POLICY "Clear weekly entries" ON public.weekly_work_entries FOR DELETE TO authenticated
  USING (public.can_write_weekly_entry(auth.uid(), record_id, subject_id));

CREATE POLICY "View weekly history" ON public.weekly_work_history FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.weekly_work_records r WHERE r.id = record_id AND r.school_id = weekly_work_history.school_id));
CREATE POLICY "Comment on weekly records" ON public.weekly_work_history FOR INSERT TO authenticated
  WITH CHECK (action = 'comment' AND actor = auth.uid() AND comment IS NOT NULL AND length(btrim(comment)) > 0
    AND EXISTS (SELECT 1 FROM public.weekly_work_records r WHERE r.id = record_id AND r.school_id = weekly_work_history.school_id));

-- Status rules: teachers submit, reviewers approve or return; submitted and approved weeks are frozen.
CREATE OR REPLACE FUNCTION public.guard_weekly_work_record()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.school_id <> (SELECT school_id FROM public.classes WHERE id = NEW.class_id) THEN
      RAISE EXCEPTION 'This class belongs to another school';
    END IF;
    NEW.status := 'draft'; NEW.submission_count := 0; NEW.submitted_at := NULL; NEW.submitted_by := NULL;
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.review_comment := NULL;
    RETURN NEW;
  END IF;
  IF NEW.school_id <> OLD.school_id OR NEW.class_id <> OLD.class_id OR NEW.session <> OLD.session
     OR NEW.term <> OLD.term OR NEW.week <> OLD.week OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'The class, session, term and week of a weekly record cannot be changed';
  END IF;
  NEW.updated_at := now();
  IF NEW.status = OLD.status THEN
    IF OLD.status NOT IN ('draft','returned') AND NEW.week_ending <> OLD.week_ending THEN
      RAISE EXCEPTION 'This week has been submitted and can no longer be edited';
    END IF;
    NEW.submission_count := OLD.submission_count; NEW.submitted_at := OLD.submitted_at; NEW.submitted_by := OLD.submitted_by;
    NEW.reviewed_by := OLD.reviewed_by; NEW.reviewed_at := OLD.reviewed_at; NEW.review_comment := OLD.review_comment;
    RETURN NEW;
  END IF;
  IF NEW.status IN ('submitted','resubmitted') THEN
    IF OLD.status NOT IN ('draft','returned') THEN RAISE EXCEPTION 'This week has already been submitted'; END IF;
    IF NOT (OLD.created_by = _uid OR public.is_form_master(_uid, OLD.class_id) OR public.school_permission(_uid, OLD.school_id, 'academics.edit')) THEN
      RAISE EXCEPTION 'Only the class form master can submit this week';
    END IF;
    NEW.status := CASE WHEN OLD.submission_count > 0 THEN 'resubmitted' ELSE 'submitted' END;
    NEW.submission_count := OLD.submission_count + 1; NEW.submitted_at := now(); NEW.submitted_by := _uid;
    NEW.reviewed_by := OLD.reviewed_by; NEW.reviewed_at := OLD.reviewed_at; NEW.review_comment := OLD.review_comment;
  ELSIF NEW.status IN ('approved','returned') THEN
    IF OLD.status NOT IN ('submitted','resubmitted') THEN RAISE EXCEPTION 'Only a submitted week can be reviewed'; END IF;
    IF NOT public.school_permission(_uid, OLD.school_id, 'academics.edit') THEN
      RAISE EXCEPTION 'Only academic reviewers can approve or return weekly records';
    END IF;
    IF NEW.status = 'returned' AND (NEW.review_comment IS NULL OR length(btrim(NEW.review_comment)) = 0) THEN
      RAISE EXCEPTION 'Say what needs correcting when returning a week';
    END IF;
    NEW.reviewed_by := _uid; NEW.reviewed_at := now();
    NEW.submission_count := OLD.submission_count; NEW.submitted_at := OLD.submitted_at; NEW.submitted_by := OLD.submitted_by;
  ELSE
    RAISE EXCEPTION 'A weekly record cannot be moved back to draft';
  END IF;
  INSERT INTO public.weekly_work_history (record_id, school_id, action, comment, actor)
  VALUES (NEW.id, NEW.school_id, NEW.status, CASE WHEN NEW.status IN ('approved','returned') THEN NULLIF(btrim(NEW.review_comment), '') END, _uid);
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_weekly_work_record() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_weekly_work_record BEFORE INSERT OR UPDATE ON public.weekly_work_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_weekly_work_record();

CREATE OR REPLACE FUNCTION public.guard_weekly_work_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _rec public.weekly_work_records%ROWTYPE; _rid uuid := COALESCE(NEW.record_id, OLD.record_id);
BEGIN
  SELECT * INTO _rec FROM public.weekly_work_records WHERE id = _rid;
  IF TG_OP = 'DELETE' AND _rec.id IS NULL THEN RETURN OLD; END IF; -- parent record being deleted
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
CREATE TRIGGER guard_weekly_work_entry BEFORE INSERT OR UPDATE OR DELETE ON public.weekly_work_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_weekly_work_entry();