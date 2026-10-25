-- The general manager approves discounts on booking lines, so needs to edit reservations.
INSERT INTO public.access_permissions(role_code, permission) VALUES ('general_manager','reservations.edit') ON CONFLICT DO NOTHING;
