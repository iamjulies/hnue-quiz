-- Safe anonymous RPC returning owner counts strictly for public paid collections (price_vnd > 0)
CREATE OR REPLACE FUNCTION public.get_paid_collection_unlock_counts()
RETURNS TABLE (
  collection_id uuid,
  owner_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id AS collection_id,
    COUNT(cu.user_id)::bigint AS owner_count
  FROM public.quiz_collections c
  LEFT JOIN public.collection_unlocks cu
    ON cu.collection_id = c.id
  WHERE c.visibility = 'public'
    AND c.price_vnd > 0
  GROUP BY c.id;
$$;

GRANT EXECUTE ON FUNCTION public.get_paid_collection_unlock_counts() TO anon, authenticated;
