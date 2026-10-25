-- The general manager approves cancellations, so may also perform them; contracting records
-- supplier costs on booking lines, so needs to read reservations.
INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('general_manager','reservations.cancel'),
  ('purchasing','reservations.view')
ON CONFLICT DO NOTHING;
