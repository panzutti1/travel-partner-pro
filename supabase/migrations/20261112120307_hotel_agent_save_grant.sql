-- the public wrapper runs as the caller (like every other public.* wrapper); the function checks suppliers.create itself
GRANT EXECUTE ON FUNCTION ops_private.hotel_agent_save(text, text, text, text) TO authenticated, service_role;
