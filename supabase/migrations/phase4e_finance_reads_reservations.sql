-- Finance allocates money to reservations, so it reads them (read-only; no create/edit).
INSERT INTO public.access_permissions(role_code, permission) VALUES ('finance','reservations.view') ON CONFLICT DO NOTHING;
