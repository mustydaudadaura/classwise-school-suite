CREATE TABLE public.school_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('term','holiday','midterm','closure','exam','event')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  term public.term_name,
  session text,
  notes text CHECK (notes IS NULL OR length(notes) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (end_date - start_date <= 366),
  CHECK (kind <> 'term' OR term IS NOT NULL)
);
CREATE INDEX school_calendar_events_school_dates_idx ON public.school_calendar_events (school_id, start_date, end_date);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_calendar_events TO authenticated;
GRANT ALL ON public.school_calendar_events TO service_role;
ALTER TABLE public.school_calendar_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read school calendar" ON public.school_calendar_events FOR SELECT TO authenticated
  USING (public.is_school_staff(auth.uid(), school_id) OR public.is_super_admin(auth.uid()));
CREATE POLICY "Admins add calendar entries" ON public.school_calendar_events FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_school(auth.uid(), school_id) OR public.is_super_admin(auth.uid()));
CREATE POLICY "Admins edit calendar entries" ON public.school_calendar_events FOR UPDATE TO authenticated
  USING (public.can_manage_school(auth.uid(), school_id) OR public.is_super_admin(auth.uid()))
  WITH CHECK (public.can_manage_school(auth.uid(), school_id) OR public.is_super_admin(auth.uid()));
CREATE POLICY "Admins remove calendar entries" ON public.school_calendar_events FOR DELETE TO authenticated
  USING (public.can_manage_school(auth.uid(), school_id) OR public.is_super_admin(auth.uid()));

CREATE TRIGGER school_calendar_events_updated_at BEFORE UPDATE ON public.school_calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Mark a pupil present from the random code on their ID card QR. Runs as the caller, so
-- attendance permissions and school scoping come from the existing RLS policies.
CREATE OR REPLACE FUNCTION public.scan_student_attendance(_code text, _date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
DECLARE
  _card record;
  _student record;
  _existing public.attendance_status;
  _today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF _date IS NULL OR _date > _today THEN RAISE EXCEPTION 'Attendance cannot be marked for a future date'; END IF;
  IF _code IS NULL OR upper(btrim(_code)) !~ '^[A-Z0-9]{8,32}$' THEN
    RETURN jsonb_build_object('result', 'unknown');
  END IF;

  SELECT c.school_id, c.holder_id, c.revoked INTO _card
  FROM public.id_cards c WHERE c.code = upper(btrim(_code)) AND c.kind = 'student' LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'unknown'); END IF;
  IF _card.revoked THEN RETURN jsonb_build_object('result', 'revoked'); END IF;

  SELECT s.id, s.school_id, s.class_id, s.active, concat_ws(' ', s.first_name, s.last_name) AS name, s.admission_no,
         concat_ws(' ', cl.name, cl.arm) AS class_name
    INTO _student
  FROM public.students s LEFT JOIN public.classes cl ON cl.id = s.class_id
  WHERE s.id = _card.holder_id AND s.school_id = _card.school_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'unknown'); END IF;
  IF NOT _student.active THEN RETURN jsonb_build_object('result', 'inactive', 'name', _student.name); END IF;
  IF NOT public.school_permission(auth.uid(), _student.school_id, 'attendance.edit') THEN
    RAISE EXCEPTION 'You are not allowed to mark attendance for this school';
  END IF;

  SELECT a.status INTO _existing FROM public.attendance a WHERE a.student_id = _student.id AND a.date = _date;
  IF FOUND THEN
    RETURN jsonb_build_object('result', 'already', 'status', _existing, 'name', _student.name,
      'admission_no', _student.admission_no, 'class_name', _student.class_name);
  END IF;

  INSERT INTO public.attendance (school_id, student_id, class_id, date, status, marked_by, note)
  VALUES (_student.school_id, _student.id, _student.class_id, _date, 'present', auth.uid(), 'QR scan')
  ON CONFLICT (student_id, date) DO NOTHING;

  RETURN jsonb_build_object('result', 'marked', 'name', _student.name,
    'admission_no', _student.admission_no, 'class_name', _student.class_name);
END $$;

REVOKE ALL ON FUNCTION public.scan_student_attendance(text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.scan_student_attendance(text, date) TO authenticated;