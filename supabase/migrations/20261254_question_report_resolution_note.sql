-- Add optional resolution_note to question_reports and attach it to report_resolved notifications

ALTER TABLE public.question_reports
  ADD COLUMN IF NOT EXISTS resolution_note text NULL;

CREATE OR REPLACE FUNCTION public.notify_reporter_on_report_resolved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quiz_id uuid := null;
  v_quiz_title text := null;
  v_share_code text := null;
  v_author_id uuid := null;
  v_actor_id uuid := null;
  v_question_order integer := null;
  v_resolution_note text := null;
BEGIN
  IF old.status = 'open' AND new.status = 'resolved' AND new.reporter_id IS NOT NULL THEN
    SELECT qz.id, qz.title, qz.share_code, qz.author_id, qs.order_index
    INTO v_quiz_id, v_quiz_title, v_share_code, v_author_id, v_question_order
    FROM public.questions qs
    JOIN public.quizzes qz ON qz.id = qs.quiz_id
    WHERE qs.id = new.question_id;

    v_actor_id := COALESCE(auth.uid(), v_author_id);
    v_resolution_note := nullif(left(trim(coalesce(new.resolution_note, '')), 280), '');

    IF v_quiz_id IS NOT NULL AND v_actor_id IS NOT NULL AND new.reporter_id <> v_actor_id THEN
      INSERT INTO public.notifications (user_id, actor_id, type, quiz_id, metadata)
      VALUES (
        new.reporter_id,
        v_actor_id,
        'report_resolved',
        v_quiz_id,
        jsonb_strip_nulls(
          jsonb_build_object(
            'quiz_title', v_quiz_title,
            'share_code', v_share_code,
            'question_order', v_question_order,
            'resolution_note', v_resolution_note
          )
        )
      );
    END IF;
  END IF;

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_reporter_on_report_resolved ON public.question_reports;
CREATE TRIGGER trg_notify_reporter_on_report_resolved
  AFTER UPDATE OF status ON public.question_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_reporter_on_report_resolved();
