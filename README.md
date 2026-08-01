# vetra-lead

Ambiente Runflow para o Hackathon Vetra.

## Estado atual

- Agent clonado da Runflow.
- Provider OCI configurado em `main.ts` com `ociGenai`.
- Tools de exemplo removidas do registro.
- Tools minimas do CRM adicionadas:
  - `list_vetra_leads`
  - `get_vetra_lead`\n  - `analyze_vetra_lead`

## Rodar localmente

Configure a chave do CRM no terminal antes de testar:

```powershell
$env:VETRA_API_KEY="sua-chave-do-crm"
rf test
```

Depois, no portal local, pergunte:

```text
Liste 3 leads do CRM.
```

ou:

```text
Busque o lead L-001.
```

## Proximo teste

No portal local, use:

```text
Use a ferramenta analyze_vetra_lead para analisar L-001 sem gravar nada no CRM.
```
