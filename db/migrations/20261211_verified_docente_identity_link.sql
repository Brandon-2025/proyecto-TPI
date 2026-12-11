BEGIN;

CREATE OR REPLACE FUNCTION public.link_verified_docente_campus_identity(
    p_issuer  VARCHAR,
    p_subject VARCHAR,
    p_email   VARCHAR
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
       OR p_email IS NULL
       OR lower(p_email) !~ '^[^@]+@ues\.edu\.sv$' THEN
        RETURN NULL;
    END IF;

    SELECT count(*), min(u.id)
      INTO v_match_count, v_user_id
      FROM public.usuarios u
     WHERE u.rol = 'DOCENTE_ASESOR'
       AND u.activo IS TRUE
       AND lower(u.correo) = lower(p_email)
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

REVOKE ALL ON FUNCTION public.link_verified_docente_campus_identity(VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_verified_docente_campus_identity(VARCHAR, VARCHAR, VARCHAR) TO app_user;

COMMIT;
