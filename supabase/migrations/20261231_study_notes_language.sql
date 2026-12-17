-- Add language column ('vi' | 'en', default 'vi') to study_notes for hệ K / English-medium classes
alter table public.study_notes
  add column if not exists language text not null default 'vi' check (language in ('vi', 'en'));
