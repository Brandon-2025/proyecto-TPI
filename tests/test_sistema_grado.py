def test_health_y_balanceo_round_robin(base_url, http_session):
    """Verifica que Nginx rote peticiones entre nodo-1, nodo-2 y nodo-3."""
    nodos_vistos = set()
    for _ in range(9):
        resp = http_session.get(f"{base_url}/api/v1/health", timeout=5)
        assert resp.status_code == 200
        data = resp.json()
        assert data.get("status") == "OK"
        assert data.get("dependencias", {}).get("postgres") is True
        assert data.get("dependencias", {}).get("redis") is True

        nodo = resp.headers.get("X-Nodo-Id") or data.get("nodo")
        assert nodo in {"nodo-1", "nodo-2", "nodo-3"}
        nodos_vistos.add(nodo)

    assert len(nodos_vistos) == 3, f"Se esperaban 3 nodos distintos, se vieron: {nodos_vistos}"


def test_bloqueo_sin_token_estudiante_rbac(base_url, http_session):
    """Valida que rutas protegidas con requireAuth rechacen peticiones sin token JWT."""
    resp = http_session.get(f"{base_url}/api/v1/inscripciones/me", timeout=5)
    assert resp.status_code in {401, 403}


def test_bloqueo_sin_token_admin_y_ecosistema(base_url, http_session):
    """Valida protección JWT en rutas de administrador y consulta inter-grupo."""
    resp_admin = http_session.get(f"{base_url}/api/v1/admin/resumen", timeout=5)
    assert resp_admin.status_code in {401, 403}

    resp_eco = http_session.get(f"{base_url}/api/v1/procesos-grado/estudiantes/AA10001", timeout=5)
    assert resp_eco.status_code in {401, 403}


def test_sesion_login_payload_invalido(base_url, http_session):
    """Verifica el rechazo correcto en /api/v1/sesion/login sin token válido."""
    resp = http_session.post(
        f"{base_url}/api/v1/sesion/login",
        json={},
        timeout=5,
    )
    assert resp.status_code in {400, 401, 422}