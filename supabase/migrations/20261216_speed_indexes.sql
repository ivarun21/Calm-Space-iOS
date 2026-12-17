-- Speed indexes (16 Dec 2026) — abhi live nahi lagaya.
-- Admin panel aur booking lists ki queries in columns par filter/sort
-- karti hain; index se badi table par bhi jawab tez aayega.
-- Sab "if not exists" hain, dobara chalane se kuch nahi bigdega.

create index if not exists idx_student_locations_status_shared
  on public.student_locations (status, shared_at desc);
create index if not exists idx_student_locations_created
  on public.student_locations (created_at desc);
create index if not exists idx_help_created
  on public.help (created_at desc);
create index if not exists idx_book_request_created
  on public.book_request (created_at desc);
create index if not exists idx_book_request_status_date
  on public.book_request (status, session_date);
create index if not exists idx_book_request_expert_updated
  on public.book_request (expert_id, updated_at desc);
create index if not exists idx_book_request_expert_reg_created
  on public.book_request (expert_registration_number, created_at desc);
create index if not exists idx_audit_log_created
  on public.audit_log (created_at desc);
create index if not exists idx_content_reports_status_created
  on public.content_reports (status, created_at desc);
create index if not exists idx_notifications_created
  on public.notifications (created_at desc);
create index if not exists idx_community_post_created
  on public.community_post (created_at desc);
create index if not exists idx_messages_pair_created
  on public.messages (sender_id, receiver_id, created_at desc);
create index if not exists idx_messages_receiver_created
  on public.messages (receiver_id, created_at desc);
create index if not exists idx_profiles_type_name
  on public.profiles (type, name);
