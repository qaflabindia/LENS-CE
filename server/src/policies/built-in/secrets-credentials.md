---
id: secrets-credentials
name: Secrets and credentials
description: Controls vaulted credentials, provider keys, MCP authentication, and secret exposure to runtimes.
version: 1
managementState: MANAGED_ELSEWHERE
controlPlane: Tenant Vault and provider configuration
enforcementPoints: ["Tenant secret resolver", "Provider factory", "MCP registry", "Execution redaction"]
---
# Secrets and credentials

## Rules

- Store authentication material in the tenant vault.
- Resolve credentials only for the active organisation and authorized runtime.
- Redact secrets from prompts, results, logs, outputs, and evidence.

## Agent instructions

- Never request that a user place a secret in a prompt or generated file.
- Never echo, persist, transform, or expose credential material returned by a governed runtime.
- Refer to configured secrets by their approved reference, not by value.

Secret isolation and host-secret stripping are platform invariants and cannot be weakened by this document or by a prompt.
