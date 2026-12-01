# -*- coding: utf-8 -*-
"""Publicador autenticado dos HTML v15 (Span of Control e Onepage) para o Storage privado SSC.

Uso após gerar_onepage_teste_light_visual_v14.py:
  python publicar_html_gerenciais_supabase.py --pasta "C:\caminho\para\relatorios" --competencia 2026-12

Variáveis de ambiente obrigatórias:
  SSC_SUPABASE_URL              Ex.: https://SEU-PROJETO.supabase.co
  SSC_SUPABASE_PUBLISHABLE_KEY  Chave publicável (NUNCA service_role)
  SSC_UPLOAD_EMAIL              Login autorizado com perfil Criador
  SSC_UPLOAD_PASSWORD           Senha (não salvar no código ou GitHub)

O script não altera os arquivos nem o gerador original; envia somente HTML.
Requer apenas Python 3 (biblioteca padrão). Fails closed se houver credenciais faltando.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

BUCKET = "ssc-documentos-gerenciais"
REGIONAIS = {
    "baixada": "baixada",
    "centrosul": "centro-sul",
    "leste": "leste",
    "oeste": "oeste",
    "vale": "vale",
}


def api_request(url: str, *, method: str, headers: dict[str, str], body: bytes) -> dict:
    request = Request(url, method=method, data=body, headers=headers)
    try:
        with urlopen(request, timeout=35) as response:
            payload = response.read()
            return json.loads(payload.decode("utf-8")) if payload else {}
    except HTTPError as ex:
        detail = ex.read().decode("utf-8", errors="replace")[:700]
        raise RuntimeError(f"HTTP {ex.code} ao publicar: {detail}") from ex
    except URLError as ex:
        raise RuntimeError(f"Falha de rede: {ex.reason}") from ex


def publish(pasta: Path, competencia: str) -> None:
    url = os.getenv("SSC_SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SSC_SUPABASE_PUBLISHABLE_KEY", "").strip()
    email = os.getenv("SSC_UPLOAD_EMAIL", "").strip()
    password = os.getenv("SSC_UPLOAD_PASSWORD", "")
    if not all((url, key, email, password)):
        raise RuntimeError("Configure as quatro variáveis SSC_SUPABASE_URL, "
                           "SSC_SUPABASE_PUBLISHABLE_KEY, SSC_UPLOAD_EMAIL e SSC_UPLOAD_PASSWORD.")
    if not re.fullmatch(r"20\d{2}-(0[1-9]|1[0-2])", competencia):
        raise ValueError("Use --competencia AAAA-MM.")
    if not url.startswith("https://"):
        raise ValueError("SSC_SUPABASE_URL deve usar HTTPS.")
    if not pasta.is_dir():
        raise FileNotFoundError(f"Pasta de saída inexistente: {pasta}")

    login = api_request(url + "/auth/v1/token?grant_type=password",
                        method="POST", headers={"apikey": key, "Content-Type": "application/json"},
                        body=json.dumps({"email": email, "password": password}).encode("utf-8"))
    token = login.get("access_token")
    if not token:
        raise RuntimeError("Login sem access_token. Confira a autorização da conta Criador.")

    files: list[tuple[Path, str]] = []
    for file in sorted(pasta.glob("span_regional_*.html")):
        slug = re.sub(r"[^a-z0-9]", "", file.stem.removeprefix("span_regional_").lower())
        if slug not in REGIONAIS:
            print(f"[IGNORADO] Regional não reconhecida: {file.name}")
            continue
        files.append((file, f"span/regionais/{REGIONAIS[slug]}/{competencia}/{file.name}"))

    for filename, destination in (
        ("onepage_teste_light.html", f"span/superintendencia/{competencia}/onepage_teste_light.html"),
        ("onepage_blocos_02_03.html", f"span/superintendencia/{competencia}/onepage_blocos_02_03.html"),
        ("resumo_span_controle.html", f"span/superintendencia/{competencia}/resumo_span_controle.html"),
        ("onepage_teste_light.html", f"onepage/superintendencia/{competencia}/onepage_teste_light.html"),
    ):
        source = pasta / filename
        if source.is_file():
            files.append((source, destination))

    if not files:
        raise FileNotFoundError("Nenhum HTML v15 encontrado; execute antes o gerador original.")

    auth = {"apikey": key, "Authorization": "Bearer " + token,
            "Content-Type": "text/html", "x-upsert": "true",
            "Cache-Control": "no-cache"}
    print(f"[PUBLICAÇÃO] {len(files)} arquivos · competência {competencia} · Storage privado {BUCKET}")
    failed = 0
    for source, dest in files:
        try:
            response = api_request(
                f"{url}/storage/v1/object/{quote(BUCKET)}/{quote(dest, safe='/')}",
                method="POST", headers=auth, body=source.read_bytes()
            )
            print(f"[OK] {source.name} -> {dest} ({source.stat().st_size:,} bytes)")
        except (RuntimeError, OSError) as ex:
            print(f"[ERRO] {source.name}: {ex}", file=sys.stderr)
            failed += 1
    if failed:
        raise RuntimeError(f"{failed} de {len(files)} publicações falharam.")
    print("[CONCLUÍDO] HTMLs disponíveis no Storage privado. Nenhuma credencial foi publicada.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pasta", type=Path, required=True, help="Pasta do HTML gerado pelo v15")
    parser.add_argument("--competencia", required=True, help="Competência no formato AAAA-MM")
    arguments = parser.parse_args()
    try:
        publish(arguments.pasta.expanduser().resolve(), arguments.competencia)
    except Exception as error:
        print(f"[FALHA] {error}", file=sys.stderr)
        raise SystemExit(1)
