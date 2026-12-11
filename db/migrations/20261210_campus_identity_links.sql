BEGIN;

CREATE TABLE IF NOT EXISTS campus_identity_links (
    issuer    VARCHAR(255) NOT NULL,
    subject   VARCHAR(255) NOT NULL,
    usuario_id INTEGER NOT NULL UNIQUE
              REFERENCES usuarios(id) ON DELETE RESTRICT,
    vinculada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (issuer, subject)
);

REVOKE ALL ON campus_identity_links FROM PUBLIC;
GRANT SELECT ON campus_identity_links TO app_user;

COMMIT;
