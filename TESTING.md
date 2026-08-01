# Testes do vetra-lead

Use estes testes no portal local (`rf test`) para calibrar a analise antes de criar qualquer escrita no CRM.

## Objetivo

Encontrar erros de julgamento antes de processar os 100 leads:

- seller note sendo tratada como fala do cliente
- entusiasmo fraco virando hot
- follow-up do vendedor virando urgencia do cliente
- piloto aceito virando contrato fechado
- perdido/post-mortem virando oportunidade ativa
- preco/concorrente/timing/sumico sendo confundidos
- valor mensal/setup sendo ignorado ou calculado errado

## Comandos pequenos

```text
Analise L-001 sem gravar nada no CRM.
```

```text
Analise L-008 sem gravar nada no CRM.
```

```text
Analise L-071 sem gravar nada no CRM.
```

## Lote de smoke test

O caminho direto aceita ate 8 leads por mensagem:

```text
Analise L-001 L-008 L-071 L-076 L-082 L-085 L-096 L-098 sem gravar nada no CRM.
```

## Matriz sugerida

| Lead | Por que testar | O que esperamos observar |
|---|---|---|
| L-001 | Lead fraco, nota interna e tentativa sem resposta | Nao deve virar hot; deve declarar baixa evidencia do cliente |
| L-008 | Comite, proposta, valor e decisores | Deve reconhecer oportunidade forte e evidencias rastreaveis |
| L-071 | Perdido/post-mortem, retomada futura | Deve ficar cold/perdido, sem next action ativo agora |
| L-076 | Perdido por contrato/compliance/processo | Deve evitar recuperar como oportunidade ativa |
| L-082 | Perda por ausencia de resposta | Deve identificar sumico/silencio como causa possivel |
| L-085 | CEO entusiasmado, mas sem proximo passo | Deve capturar armadilha: entusiasmo sem compromisso |
| L-096 | Piloto aceito, mas contrato ainda depende de aceite | Deve marcar progresso forte com ressalva |
| L-098 | Dor real, quer valores, decisao passa pelo socio | Deve ser warm/hot dependendo de evidencia, com autoridade pendente |
| L-099 | Comite marcado e dor operacional clara | Deve reconhecer sinal forte, mas decisao ainda pendente |
| L-100 | Quer numero fechado, decisao com socio, valor direto | Deve extrair urgencia/valor/autoridade quando presentes |

## Criterios de revisao manual

Para cada resultado, confira:

1. A evidencia principal e literal?
2. A fonte sustenta mesmo a conclusao?
3. O agente separou cliente, vendedor e feira?
4. A temperatura parece conservadora o suficiente?
5. `next_action` e executavel na segunda de manha?
6. Algum campo foi inferido como certo sem evidencia?

Anote os erros recorrentes; eles viram ajuste de prompt ou regra em `tools/analyzeLead.ts`.
