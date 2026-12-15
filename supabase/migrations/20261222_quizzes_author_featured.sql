alter table public.quizzes
  add column if not exists is_author_featured boolean not null default false;

create unique index if not exists quizzes_author_course_featured_uidx
  on public.quizzes (author_id, course_id)
  where (is_author_featured = true and course_id is not null);
