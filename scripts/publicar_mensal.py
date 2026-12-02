#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Publica indicadores MENSAIS via Python, sem alterar o acumulado.
Instalação: pip install requests
Configurar: SSC_SUPABASE_URL, SSC_SUPABASE_PUBLISHABLE_KEY, SSC_UPLOAD_EMAIL, SSC_UPLOAD_PASSWORD
Uso: python publicar_mensal.py --arquivo base.csv --competencia 2026-11 --versao parcial
CSV: Indicador;Planejado;Realizado;Variacao;Justificativa
Opções: --versao parcial|total, --simular
"""
import argparse
import csv
import json
import os
import sys
from pathlib import Path
import requests

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--arquivo",type=Path,required=True)
    p.add_argument("--competencia",required=True)
    p.add_argument("--versao",choices=["parcial","total"],required=True)
    p.add_argument("--simular",action="store_true")
    a=p.parse_args()
    if not a.arquivo.is_file():raise SystemExit("Arquivo não encontrado: "+str(a.arquivo))
    import re
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])",a.competencia):
        raise SystemExit("Competência inválida: YYYY-MM")
    with a.arquivo.open("r",encoding="utf-8-sig",newline="") as file:
        sample=file.read(4096)
        file.seek(0)
        reader=csv.DictReader(file,delimiter=";" if sample.count(";")>sample.count(",") else ",")
        data=list(reader)
    if not data or "Indicador" not in (reader.fieldnames or []):
        raise SystemExit("CSV necessita Indicador e uma ou mais linhas.")
    rows=[]
    seen=set()
    for n,record in enumerate(data,1):
        ind=(record.get("Indicador") or "").strip()
        if not ind or ind.casefold() in seen:raise SystemExit(f"Indicador vazio ou duplicado na linha {n}: {ind}")
        seen.add(ind.casefold())
        planned=(record.get("Planejado") or record.get("Meta") or record.get("Orçado") or "").strip()
        realized=(record.get("Realizado") or record.get("Real") or "").strip()
        if not planned or not realized:raise SystemExit(f"Faltam Planejado e Realizado: {ind}")
        valores={"Plan.":planned,"Real":realized}
        variation=(record.get("Variacao") or record.get("Variação") or "").strip()
        if variation:valores["Variação"]=variation
        for k,v in record.items():
            if k and k not in {"Indicador","Planejado","Meta","Orçado","Realizado","Real","Variacao","Variação","Justificativa"} and v:
                valores[k]=v
        rows.append({"competencia":a.competencia,"versao":a.versao,"indicador":ind,"ordem":n,
            "valores":valores,"justificativa":(record.get("Justificativa") or "").strip(),
            "fonte":"python","origem_arquivo":a.arquivo.name})
    print(f"Validação: {len(rows)} indicadores · {a.competencia} · {a.versao}")
    if a.simular:
        print(json.dumps(rows[:3],ensure_ascii=False,indent=2))
        return
    url=os.environ.get("SSC_SUPABASE_URL","").rstrip("/")
    key=os.environ.get("SSC_SUPABASE_PUBLISHABLE_KEY","")
    email=os.environ.get("SSC_UPLOAD_EMAIL","")
    password=os.environ.get("SSC_UPLOAD_PASSWORD","")
    if not all([url,key,email,password]):
        raise SystemExit("Configure as quatro variáveis SSC_SUPABASE_URL, SSC_SUPABASE_PUBLISHABLE_KEY, SSC_UPLOAD_EMAIL, SSC_UPLOAD_PASSWORD")
    response=requests.post(url+"/auth/v1/token?grant_type=password",
        headers={"apikey":key,"Content-Type":"application/json"},
        json={"email":email,"password":password},timeout=30)
    response.raise_for_status()
    data=response.json()
    token=data["access_token"]
    uid=data["user"]["id"]
    for row in rows:row["atualizado_por"]=uid
    if a.versao=="total" and input("Para publicar a versão TOTAL, digite TOTAL: ")!="TOTAL":
        raise SystemExit("Publicação total cancelada.")
    response=requests.post(url+"/rest/v1/ssc_mensal_consolidado?on_conflict=competencia,versao,indicador",
        headers={"apikey":key,"Authorization":"Bearer "+token,
            "Content-Type":"application/json","Prefer":"resolution=merge-duplicates,return=representation"},
        json=rows,timeout=90)
    response.raise_for_status()
    print(f"Publicados {len(response.json())} indicadores via Python. Acumulado preservado.")

if __name__=="__main__":
    try:main()
    except requests.RequestException as error:sys.exit("Falha na publicação: "+str(error))
