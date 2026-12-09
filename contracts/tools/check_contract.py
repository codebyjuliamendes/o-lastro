#!/usr/bin/env python3
"""Verificacao do contrato (sem rede): parse YAML/JSON, resolucao de todos os $ref,
operationId unico, cobertura 100% dos EP-xxx-nnn do doc 05, esquemas de evento (JSON Schema 2020-12)
e um evento de exemplo contra o envelope. Uso: python3 contracts/tools/check_contract.py
Requer: pyyaml, jsonschema (>=4.18, com `referencing`)."""
import json, re, sys, pathlib, yaml
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

ROOT = pathlib.Path(__file__).resolve().parents[1]
DOC05 = ROOT.parent / 'docs' / 'produto' / '05_api_eventos.md'
erros = []

def load(p):
    t = p.read_text(encoding='utf-8')
    return json.loads(t) if p.suffix == '.json' else yaml.safe_load(t)

cache = {}
def doc(p):
    p = p.resolve()
    if p not in cache: cache[p] = load(p)
    return cache[p]

def resolve_ptr(d, frag, where):
    cur = d
    for part in [x for x in frag.lstrip('#').split('/') if x]:
        part = part.replace('~1', '/').replace('~0', '~')
        if isinstance(cur, dict) and part in cur: cur = cur[part]
        else:
            erros.append(f'$ref sem destino: {where} -> #{frag}'); return None
    return cur

seen_refs = 0
def walk(node, base, where):
    global seen_refs
    if isinstance(node, dict):
        r = node.get('$ref')
        if isinstance(r, str):
            seen_refs += 1
            fpart, _, frag = r.partition('#')
            target = base if not fpart else (base.parent / fpart)
            if not target.exists(): erros.append(f'arquivo inexistente: {where} -> {r}')
            elif frag: resolve_ptr(doc(target), frag, f'{where} -> {r}')
        for k, v in node.items(): walk(v, base, where + '/' + str(k))
    elif isinstance(node, list):
        for i, v in enumerate(node): walk(v, base, where + f'[{i}]')

# 1. todos os arquivos YAML/JSON parseiam e todos os $ref resolvem
files = sorted(list((ROOT / 'openapi').rglob('*.yaml')) + list((ROOT / 'events').glob('*.json')))
for f in files:
    try: walk(doc(f), f, f.relative_to(ROOT).as_posix())
    except Exception as e: erros.append(f'falha ao ler {f}: {e}')

# 2. operationId unico e cobertura do catalogo
spec = doc(ROOT / 'openapi' / 'v1.yaml')
ids = []
for path, item in spec['paths'].items():
    pi = item
    if '$ref' in item:
        fpart, _, frag = item['$ref'].partition('#'); pi = resolve_ptr(doc(ROOT / 'openapi' / fpart), frag, path)
    for m, op in pi.items():
        if m in ('get', 'post', 'put', 'patch', 'delete'):
            ids.append(op['operationId'])
            for k in ('x-ri', 'x-flags', 'security', 'responses', 'tags'):
                if k not in op: erros.append(f'{op["operationId"]}: falta {k}')
            if '429' not in op['responses'] and not op['operationId'].startswith('EP-WHK'): erros.append(f'{op["operationId"]}: falta 429')
dup = {i for i in ids if ids.count(i) > 1}
if dup: erros.append(f'operationId duplicado: {sorted(dup)}')
esperado = sorted(set(re.findall(r'^\| (EP-[A-Z]+-\d{3}) \|', DOC05.read_text(encoding='utf-8'), re.M)))
gerado = sorted(i for i in ids if i.startswith('EP-'))
faltam = set(esperado) - set(gerado); sobram = set(gerado) - set(esperado)
if faltam: erros.append(f'EP ausentes: {sorted(faltam)}')
if sobram: erros.append(f'EP fora do catalogo: {sorted(sobram)}')
print(f'EP esperado={len(esperado)} gerado={len(gerado)} operationId unicos={len(set(ids))}')

# 3. eventos
esperado_ev = sorted(set(re.findall(r'^\| (EVT-\d{3}) \|', DOC05.read_text(encoding='utf-8'), re.M)))
idx = doc(ROOT / 'events' / 'index.json')
gerado_ev = sorted(e['id'] for e in idx['events'])
if esperado_ev != gerado_ev: erros.append('EVT esperado x gerado divergem')
print(f'EVT esperado={len(esperado_ev)} gerado={len(gerado_ev)}')
resources = []
for f in (ROOT / 'events').glob('*.schema.json'):
    s = doc(f); Draft202012Validator.check_schema(s)
    resources.append((s['$id'], Resource.from_contents(s, default_specification=DRAFT202012)))
reg = Registry().with_resources(resources)
ex = {"eventId": "0b0e1c2e-0000-4000-8000-0000000000a1", "eventType": "draft_version.approved", "eventVersion": 1,
      "tenantId": "0b0e1c2e-0000-4000-8000-0000000000a2", "occurredAt": "2026-01-01T12:00:00Z",
      "aggregate": {"type": "draft_version", "id": "0b0e1c2e-0000-4000-8000-0000000000a3", "version": 4},
      "actor": {"type": "user", "id": "0b0e1c2e-0000-4000-8000-0000000000a4", "kind": "staff"},
      "correlationId": "req-sintetico-1", "causationId": None,
      "payload": {"versionId": "0b0e1c2e-0000-4000-8000-0000000000a3", "draftId": "0b0e1c2e-0000-4000-8000-0000000000a5",
                  "approvalId": "0b0e1c2e-0000-4000-8000-0000000000a6", "contentHash": "0" * 64}}
v = Draft202012Validator(doc(ROOT / 'events' / 'draft_version.approved.v1.schema.json'), registry=reg)
errs = list(v.iter_errors(ex))
if errs: erros.append(f'exemplo de evento invalido: {errs[0].message}')
bad = dict(ex, payload=dict(ex['payload'], contentHash='xyz'))
if not list(v.iter_errors(bad)): erros.append('controle negativo falhou: hash invalido aceito')
print(f'arquivos={len(files)} refs_verificados={seen_refs}')
if erros:
    print('ERROS:'); [print(' -', e) for e in erros]; sys.exit(1)
print('OK')
