#!/usr/bin/env python3
"""Lê contracts/openapi/v1.yaml (SOMENTE LEITURA), resolve $ref e imprime em JSON as operações pedidas.
Uso: python3 -I dump_contract.py <v1.yaml> "GET /v1/session" "GET /v1/members/{memberId}" ...
Saída: {"GET /v1/session": {"operationId", "responses": {status: {contentTypes, schema}}, "parameters": [...]}}"""
import json
import os
import sys

import yaml

MAX_DEPTH = 24


def load(path):
    with open(path, encoding="utf-8") as f:
        return yaml.safe_load(f)


def resolve_ref(ref, base_file, cache):
    file_part, _, pointer = ref.partition("#")
    target_file = os.path.normpath(os.path.join(os.path.dirname(base_file), file_part)) if file_part else base_file
    doc = cache.setdefault(target_file, None) or load(target_file)
    cache[target_file] = doc
    node = doc
    for raw in [p for p in pointer.split("/") if p]:
        node = node[raw.replace("~1", "/").replace("~0", "~")]
    return node, target_file


def deref(node, base_file, cache, depth=0):
    if depth > MAX_DEPTH and isinstance(node, (dict, list)):
        return {}
    if isinstance(node, dict):
        if "$ref" in node:
            target, target_file = resolve_ref(node["$ref"], base_file, cache)
            return deref(target, target_file, cache, depth + 1)
        return {k: deref(v, base_file, cache, depth + 1) for k, v in node.items()}
    if isinstance(node, list):
        return [deref(v, base_file, cache, depth + 1) for v in node]
    return node


def main():
    root_file = os.path.abspath(sys.argv[1])
    root = load(root_file)
    cache = {root_file: root}
    out = {}
    for spec in sys.argv[2:]:
        method, path = spec.split(" ", 1)
        item, item_file = resolve_ref(root["paths"][path]["$ref"], root_file, cache)
        op = item[method.lower()]
        responses = {}
        for status, resp in op["responses"].items():
            r = deref(resp, item_file, cache)
            content = r.get("content", {})
            first = next(iter(content.values()), {})
            responses[status] = {
                "contentTypes": sorted(content.keys()),
                "headers": sorted((r.get("headers") or {}).keys()),
                "schema": deref(first.get("schema"), item_file, cache) if first.get("schema") else None,
            }
        out[spec] = {
            "operationId": op["operationId"],
            "responses": responses,
            "parameters": deref(op.get("parameters", []), item_file, cache),
            "xStatus": op.get("x-status"),
        }
    json.dump(out, sys.stdout, ensure_ascii=False)


main()
