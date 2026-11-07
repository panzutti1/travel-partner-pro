-- The supplier-link generator is for signed-in staff only (as 20261102134256_supplier_links intended).
REVOKE EXECUTE ON FUNCTION public.supplier_link_get(uuid) FROM anon;