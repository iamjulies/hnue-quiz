-- Restore "Pháp luật đại cương" from 'Lưu trữ (Mã cũ)' back to 'Lý luận & Môn chung'
update public.courses
set category = 'Lý luận & Môn chung'
where category = 'Lưu trữ (Mã cũ)'
  and (
    lower(name) like '%pháp luật đại cương%'
    or upper(code) in ('LAWS101', 'LAW101', 'PLDC')
  );
