-- Task 755: let the client bind a new plan to the account that started the save.
-- The existing INSERT policy requires auth.uid() = user_id, and the opt-in MFA policy
-- still applies. Keep the owner immutable on UPDATE. Existing clients may omit user_id.
grant insert (user_id) on table public.exam_plans to authenticated;
