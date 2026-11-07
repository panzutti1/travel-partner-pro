-- Applied via the Supabase MCP (full bodies live in the migration history):
-- hr_task_templates, hr_tasks, hr_review_cycles, hr_reviews (+RLS read policies),
-- RPCs hr_tasks_of / hr_task_set / hr_process_begin / hr_processes / hr_template_save /
-- hr_cycle_save / hr_cycles / hr_reviews_list / hr_review_save, hr_employee_save starts the
-- offboarding checklist on termination, profiles AFTER INSERT trigger starts onboarding.
SELECT 1;
