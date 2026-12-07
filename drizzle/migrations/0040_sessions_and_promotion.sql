CREATE TABLE public.academic_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[0-9]{4}/[0-9]{4}$'),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, name)
);
GRANT SELECT, INSERT ON public.academic_sessions TO authenticated;
GRANT ALL ON public.academic_sessions TO service_role;
ALTER TABLE public.academic_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view school sessions" ON public.academic_sessions FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()) OR public.in_same_school(auth.uid(), school_id));
CREATE POLICY "Administrators register sessions" ON public.academic_sessions FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_school(auth.uid(), school_id));

INSERT INTO public.academic_sessions (school_id, name)
SELECT DISTINCT school_id, session FROM (
  SELECT id AS school_id, current_session AS session FROM public.schools
  UNION SELECT school_id, session FROM public.assessments
  UNION SELECT school_id, session FROM public.report_cards
  UNION SELECT school_id, session FROM public.student_term_records
) x WHERE session ~ '^[0-9]{4}/[0-9]{4}$'
ON CONFLICT DO NOTHING;

ALTER TABLE public.classes
  ADD COLUMN promote_to_class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  ADD COLUMN demote_to_class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  ADD COLUMN is_final_class boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.validate_class_progression() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.promote_to_class_id = NEW.id OR NEW.demote_to_class_id = NEW.id THEN
    RAISE EXCEPTION 'A class cannot promote or demote into itself';
  END IF;
  IF NEW.promote_to_class_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.classes WHERE id = NEW.promote_to_class_id AND school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'The promoting class must belong to the same school';
  END IF;
  IF NEW.demote_to_class_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.classes WHERE id = NEW.demote_to_class_id AND school_id = NEW.school_id) THEN
    RAISE EXCEPTION 'The demoting class must belong to the same school';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.validate_class_progression() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER class_progression_guard BEFORE INSERT OR UPDATE OF promote_to_class_id, demote_to_class_id ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.validate_class_progression();

CREATE OR REPLACE FUNCTION public.record_student_enrollment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE tagged text := current_setting('app.enrollment_event', true);
BEGIN
 IF TG_OP='INSERT' OR NEW.class_id IS DISTINCT FROM OLD.class_id OR NEW.status IS DISTINCT FROM OLD.status THEN
  INSERT INTO public.student_enrollments(school_id,student_id,class_id,session,event,created_by)
  VALUES(NEW.school_id,NEW.id,NEW.class_id,(SELECT current_session FROM public.schools WHERE id=NEW.school_id),
   CASE WHEN TG_OP<>'INSERT' AND tagged IN ('promoted','demoted','graduated') THEN tagged
        WHEN TG_OP='INSERT' THEN 'admitted' WHEN NEW.status IS DISTINCT FROM OLD.status THEN NEW.status ELSE 'class_change' END, auth.uid());
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.set_working_session(_school_id uuid, _session text, _term public.term_name)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $$
DECLARE saved record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in'; END IF;
  IF NOT public.can_manage_school(auth.uid(), _school_id) THEN RAISE EXCEPTION 'Only a school administrator can choose the session and term'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.academic_sessions WHERE school_id = _school_id AND name = _session) THEN
    RAISE EXCEPTION 'Register this session first';
  END IF;
  UPDATE public.schools SET current_session = _session, current_term = _term WHERE id = _school_id
    RETURNING current_session, current_term INTO saved;
  IF NOT FOUND THEN RAISE EXCEPTION 'The session could not be saved'; END IF;
  RETURN jsonb_build_object('session', saved.current_session, 'term', saved.current_term);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_working_session(uuid, text, public.term_name) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_working_session(uuid, text, public.term_name) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.promotion_averages(_school_id uuid, _session text)
RETURNS TABLE(student_id uuid, average numeric, subjects integer, terms integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$
  SELECT a.student_id, round(avg(a.total), 2), count(DISTINCT a.subject_id)::int, count(DISTINCT a.term)::int
  FROM public.assessments a
  WHERE a.school_id = _school_id AND a.session = _session AND a.total IS NOT NULL
  GROUP BY a.student_id
$$;
REVOKE EXECUTE ON FUNCTION public.promotion_averages(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promotion_averages(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.class_session_students(_class_id uuid, _session text)
RETURNS TABLE(id uuid, admission_no text, first_name text, last_name text, active boolean, pending_activation boolean, historical boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$
  WITH closed AS (
    SELECT EXISTS (
      SELECT 1 FROM public.student_enrollments e JOIN public.classes c ON c.school_id = e.school_id
      WHERE c.id = _class_id AND e.session > _session AND e.event IN ('promoted','demoted','graduated','repeated')
    ) AS v
  )
  SELECT s.id, s.admission_no, s.first_name, s.last_name, s.active, s.pending_activation, closed.v
  FROM public.students s CROSS JOIN closed
  WHERE CASE WHEN closed.v THEN s.id IN (
      SELECT a.student_id FROM public.assessments a WHERE a.class_id = _class_id AND a.session = _session
      UNION SELECT t.student_id FROM public.student_term_records t WHERE t.class_id = _class_id AND t.session = _session
      UNION SELECT r.student_id FROM public.report_cards r WHERE r.class_id = _class_id AND r.session = _session)
    ELSE s.class_id = _class_id END
$$;
REVOKE EXECUTE ON FUNCTION public.class_session_students(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.class_session_students(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.promote_students(_school_id uuid, _from_session text, _moves jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cur text; m jsonb; sid uuid; fromc uuid; toc uuid; outcome text; done integer := 0; skipped integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in'; END IF;
  IF NOT public.school_permission(auth.uid(), _school_id, 'promotion.edit') THEN RAISE EXCEPTION 'Promotion permission required'; END IF;
  SELECT current_session INTO cur FROM public.schools WHERE id = _school_id;
  IF cur IS NULL OR NOT EXISTS (SELECT 1 FROM public.academic_sessions WHERE school_id = _school_id AND name = cur) THEN
    RAISE EXCEPTION 'Register and open the new session before promoting';
  END IF;
  IF _from_session IS NULL OR _from_session >= cur THEN
    RAISE EXCEPTION 'Open the new session first: pupils are promoted from an earlier session into the current one';
  END IF;
  IF _moves IS NULL OR jsonb_typeof(_moves) <> 'array' OR jsonb_array_length(_moves) = 0 OR jsonb_array_length(_moves) > 5000 THEN
    RAISE EXCEPTION 'Choose the pupils to promote';
  END IF;
  FOR m IN SELECT * FROM jsonb_array_elements(_moves) LOOP
    sid := (m->>'student_id')::uuid; fromc := (m->>'from_class_id')::uuid;
    toc := nullif(m->>'to_class_id','')::uuid; outcome := m->>'outcome';
    IF outcome IS NULL OR outcome NOT IN ('promoted','demoted','graduated','repeated') THEN RAISE EXCEPTION 'Invalid promotion choice'; END IF;
    IF outcome = 'graduated' THEN toc := NULL;
    ELSIF outcome = 'repeated' THEN toc := fromc;
    ELSIF toc IS NULL OR toc = fromc THEN RAISE EXCEPTION 'Choose the class these pupils move to';
    END IF;
    IF toc IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.classes WHERE id = toc AND school_id = _school_id AND active) THEN
      RAISE EXCEPTION 'The chosen class is not an active class of this school';
    END IF;
    PERFORM 1 FROM public.students WHERE id = sid AND school_id = _school_id AND class_id = fromc AND status = 'active' FOR UPDATE;
    IF NOT FOUND OR EXISTS (SELECT 1 FROM public.student_enrollments WHERE student_id = sid AND session = cur AND event IN ('promoted','demoted','graduated','repeated')) THEN
      skipped := skipped + 1; CONTINUE;
    END IF;
    IF outcome = 'repeated' THEN
      INSERT INTO public.student_enrollments(school_id, student_id, class_id, session, event, created_by)
      VALUES (_school_id, sid, fromc, cur, 'repeated', auth.uid());
    ELSE
      PERFORM set_config('app.enrollment_event', outcome, true);
      UPDATE public.students SET class_id = toc, status = CASE WHEN outcome = 'graduated' THEN 'graduated' ELSE status END WHERE id = sid;
      PERFORM set_config('app.enrollment_event', '', true);
    END IF;
    done := done + 1;
  END LOOP;
  RETURN jsonb_build_object('processed', done, 'skipped', skipped, 'session', cur);
END $$;
REVOKE EXECUTE ON FUNCTION public.promote_students(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promote_students(uuid, text, jsonb) TO authenticated, service_role;