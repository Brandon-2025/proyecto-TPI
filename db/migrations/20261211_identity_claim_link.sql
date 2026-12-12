BEGIN;

CREATE OR REPLACE FUNCTION public.link_campus_identity_by_claims(
    p_issuer          VARCHAR,
    p_subject         VARCHAR,
    p_identity_values TEXT[],
    p_local_roles     TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user_id INTEGER;
    v_match_count BIGINT;
    v_linked_user_id INTEGER;
BEGIN
    IF p_issuer IS NULL
       OR p_issuer !~ '^https://'
       OR p_subject IS NULL
       OR length(p_subject) = 0
       OR length(p_subject) > 255
       OR p_identity_values IS NULL
       OR cardinality(p_identity_values) = 0
       OR cardinality(p_identity_values) > 16
       OR p_local_roles IS NULL
       OR cardinality(p_local_roles) = 0
       OR NOT (p_local_roles <@ ARRAY['ESTUDIANTE', 'DIRECTOR', 'DOCENTE_ASESOR']::TEXT[])
       OR EXISTS (
           SELECT 1
             FROM unnest(p_identity_values) AS values_to_check(identity_value)
            WHERE identity_value IS NULL
               OR length(identity_value) = 0
               OR length(identity_value) > 255
       ) THEN
        RETURN NULL;
    END IF;

    SELECT count(DISTINCT u.id), min(u.id)
      INTO v_match_count, v_user_id
      FROM public.usuarios u
     WHERE u.activo IS TRUE
       AND u.rol = ANY(p_local_roles)
       AND EXISTS (
           SELECT 1
             FROM unnest(p_identity_values) AS identities(identity_value)
            WHERE lower(trim(u.correo)) = lower(trim(identities.identity_value))
               OR lower(trim(u.identificador_institucional)) = lower(trim(identities.identity_value))
       )
       AND NOT EXISTS (
           SELECT 1
             FROM public.campus_identity_links l
            WHERE l.usuario_id = u.id
       );

    IF v_match_count <> 1 THEN
        RETURN NULL;
    END IF;

    INSERT INTO public.campus_identity_links (issuer, subject, usuario_id)
    VALUES (p_issuer, p_subject, v_user_id)
    ON CONFLICT DO NOTHING
    RETURNING usuario_id INTO v_linked_user_id;

    RETURN v_linked_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.link_campus_identity_by_claims(VARCHAR, VARCHAR, TEXT[], TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_campus_identity_by_claims(VARCHAR, VARCHAR, TEXT[], TEXT[]) TO app_user;

COMMIT;
