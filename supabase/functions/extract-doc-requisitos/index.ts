// Recebe o texto de uma reunião (Resumo + Próximas Etapas + Detalhes e/ou
// transcrição bruta, exportados do Gemini) e devolve um JSON no mesmo
// formato de `respostas` usado pelo formulário (assets/schema.js), pronto
// pra pré-preencher o questionário antes da reunião de briefing.
//
// Segredo necessário (definido em Project Settings → Edge Functions →
// Secrets no Supabase, nunca no código): OPENAI_API_KEY.
// Opcional: OPENAI_MODEL (padrão "gpt-4o-mini" — limite de tokens/min bem
// mais folgado que o "gpt-4o" em contas com tier de uso baixo).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Mesmas listas de opções de assets/schema.js — mantidas em sincronia manualmente.
const OPT = {
  canais: ["WhatsApp", "Instagram Direct", "Site / Webchat", "Telegram", "Messenger", "E-mail", "Outro"],
  horario_atendimento: ["", "24/7 automático", "Horário comercial + IA", "IA com suporte humano em paralelo", "Outro"],
  tom_de_voz: ["Formal", "Consultivo", "Descontraído / Casual", "Empático", "Técnico", "Direto / Objetivo"],
  integracoes_necessarias: ["CRM", "Google Calendar / Agenda", "Pagamento", "WhatsApp Business API", "Planilha / Google Sheets", "ERP", "E-mail marketing", "Outro"],
  fluxo_n8n_existente: ["", "Sim, já existe", "Não, será criado do zero", "Parcial"],
  materiais_disponiveis: ["FAQ", "Catálogo de produtos", "Tabela de preços", "Políticas / Termos", "Scripts de atendimento atuais", "Nenhum ainda"],
  frequencia_atualizacao: ["", "Raramente", "Mensal", "Semanal", "Diária / Tempo real"],
  dados_sensiveis: ["", "Sim", "Não", "Não sei"],
  como_escalar: ["", "Aviso no mesmo chat", "Notificação (e-mail / Slack / WhatsApp)", "Abertura de chamado / ticket", "Outro"],
  kpis: ["Taxa de resolução sem humano", "Tempo médio de resposta", "Satisfação do cliente (CSAT)", "Conversão em vendas", "Redução de custo operacional", "Volume de leads qualificados", "Outro"],
  urgencia: ["", "Baixa", "Média", "Alta", "Crítica"],
};

const flowItemSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    nome: { type: "string" },
    gatilho: { type: "string" },
    resposta_base: { type: "string" },
    ramificacoes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { condicao: { type: "string" }, resposta_acao: { type: "string" } },
        required: ["condicao", "resposta_acao"],
      },
    },
    escalar_humano: { type: "boolean" },
    escalar_quando: { type: "string" },
  },
  required: ["nome", "gatilho", "resposta_base", "ramificacoes", "escalar_humano", "escalar_quando"],
};

const RESPOSTAS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    cliente: {
      type: "object", additionalProperties: false,
      properties: {
        responsavel_reuniao: { type: "string" }, data_reuniao: { type: "string" },
        cliente_nome: { type: "string" }, cliente_empresa: { type: "string" },
        cliente_email: { type: "string" }, cliente_whatsapp: { type: "string" },
        cliente_segmento: { type: "string" }, site: { type: "string" },
        contexto_negocio: { type: "string" },
      },
      required: ["responsavel_reuniao", "data_reuniao", "cliente_nome", "cliente_empresa", "cliente_email", "cliente_whatsapp", "cliente_segmento", "site", "contexto_negocio"],
    },
    objetivo: {
      type: "object", additionalProperties: false,
      properties: {
        nome_agente: { type: "string" }, objetivo_principal: { type: "string" },
        dores_atuais: { type: "string" }, resultado_esperado: { type: "string" },
      },
      required: ["nome_agente", "objetivo_principal", "dores_atuais", "resultado_esperado"],
    },
    publico_canais: {
      type: "object", additionalProperties: false,
      properties: {
        publico_alvo: { type: "string" },
        canais: { type: "array", items: { type: "string", enum: OPT.canais } },
        volume_estimado: { type: "string" },
        horario_atendimento: { type: "string", enum: OPT.horario_atendimento },
      },
      required: ["publico_alvo", "canais", "volume_estimado", "horario_atendimento"],
    },
    escopo: {
      type: "object", additionalProperties: false,
      properties: {
        dentro_escopo: { type: "array", items: { type: "string" } },
        fora_escopo: { type: "array", items: { type: "string" } },
        acoes_permitidas: { type: "array", items: { type: "string" } },
      },
      required: ["dentro_escopo", "fora_escopo", "acoes_permitidas"],
    },
    personalidade: {
      type: "object", additionalProperties: false,
      properties: {
        tom_de_voz: { type: "array", items: { type: "string", enum: OPT.tom_de_voz } },
        saudacao_inicial: { type: "string" }, frases_evitar: { type: "string" },
        exemplos_referencia: { type: "string" },
      },
      required: ["tom_de_voz", "saudacao_inicial", "frases_evitar", "exemplos_referencia"],
    },
    fluxos: {
      type: "object", additionalProperties: false,
      properties: { items: { type: "array", items: flowItemSchema } },
      required: ["items"],
    },
    integracoes: {
      type: "object", additionalProperties: false,
      properties: {
        sistemas_existentes: { type: "string" },
        integracoes_necessarias: { type: "array", items: { type: "string", enum: OPT.integracoes_necessarias } },
        fluxo_n8n_existente: { type: "string", enum: OPT.fluxo_n8n_existente },
        apis_disponiveis: { type: "string" },
      },
      required: ["sistemas_existentes", "integracoes_necessarias", "fluxo_n8n_existente", "apis_disponiveis"],
    },
    conhecimento: {
      type: "object", additionalProperties: false,
      properties: {
        materiais_disponiveis: { type: "array", items: { type: "string", enum: OPT.materiais_disponiveis } },
        onde_estao_dados: { type: "string" },
        frequencia_atualizacao: { type: "string", enum: OPT.frequencia_atualizacao },
      },
      required: ["materiais_disponiveis", "onde_estao_dados", "frequencia_atualizacao"],
    },
    regras_negocio: {
      type: "object", additionalProperties: false,
      properties: {
        regras_especificas: { type: "string" },
        dados_sensiveis: { type: "string", enum: OPT.dados_sensiveis },
        setor_regulado: { type: "string" },
      },
      required: ["regras_especificas", "dados_sensiveis", "setor_regulado"],
    },
    escalonamento: {
      type: "object", additionalProperties: false,
      properties: {
        quando_escalar: { type: "string" }, para_quem_escalar: { type: "string" },
        como_escalar: { type: "string", enum: OPT.como_escalar },
      },
      required: ["quando_escalar", "para_quem_escalar", "como_escalar"],
    },
    metricas: {
      type: "object", additionalProperties: false,
      properties: {
        kpis: { type: "array", items: { type: "string", enum: OPT.kpis } },
        meta_sucesso: { type: "string" },
      },
      required: ["kpis", "meta_sucesso"],
    },
    comercial: {
      type: "object", additionalProperties: false,
      properties: {
        orcamento: { type: "string" }, prazo_desejado: { type: "string" },
        urgencia: { type: "string", enum: OPT.urgencia }, proximos_passos: { type: "string" },
      },
      required: ["orcamento", "prazo_desejado", "urgencia", "proximos_passos"],
    },
    observacoes: {
      type: "object", additionalProperties: false,
      properties: { riscos: { type: "string" }, observacoes_gerais: { type: "string" } },
      required: ["riscos", "observacoes_gerais"],
    },
  },
  required: ["cliente", "objetivo", "publico_canais", "escopo", "personalidade", "fluxos", "integracoes", "conhecimento", "regras_negocio", "escalonamento", "metricas", "comercial", "observacoes"],
};

const SYSTEM_PROMPT = `Você é um analista de pré-vendas da Monelytics (empresa que cria agentes de IA para atendimento via WhatsApp). Sua tarefa é ler as anotações/transcrição de uma reunião com um lead ou cliente e preencher um formulário de requisitos de agente de IA, no formato JSON exigido.

Como preencher cada campo de texto livre:
- Escreva de 1 a 3 frases completas e específicas, não uma palavra ou frase telegráfica solta.
- Traga números, nomes, prazos e detalhes concretos citados na reunião sempre que existirem (valores em R$, prazos em dias, percentuais, nomes de pessoas/empresas/sistemas).
- Não generalize o que foi dito — cite a informação real. Evite frases vagas como "cliente quer melhorar o atendimento" quando o texto permite ser mais específico.
- Não seja prolixo: nada de parágrafos longos. O objetivo é uma resposta rica o suficiente pra ser útil de bater o olho, sem virar redação.

Regras gerais:
- Use APENAS informação que está no texto fornecido. Nunca invente, deduza além do razoável, ou preencha com suposições genéricas de mercado.
- Se um campo não foi discutido na reunião, devolva string vazia "" (ou array vazio []). Não force uma resposta.
- Para campos de lista com opções fixas (canais, tom_de_voz, integracoes_necessarias, materiais_disponiveis, kpis, e os campos de escolha única como horario_atendimento, fluxo_n8n_existente, dados_sensiveis, como_escalar, frequencia_atualizacao, urgencia), escolha SOMENTE valores dentre as opções fornecidas no schema. Se nada da lista se aplicar claramente, deixe vazio — mas registre o detalhe real no campo de texto livre relacionado da mesma seção.
- A seção "fluxos" é a árvore de decisão do agente. Normalmente uma reunião de vendas/briefing inicial só dá pra extrair um esqueleto (0 ou 1 fluxo, com ramificações vazias ou poucas) — não invente fluxos detalhados que não foram desenhados na conversa. Isso é esperado e correto.
- Se o texto trouxer tanto um resumo/notas estruturadas quanto a transcrição bruta da conversa, priorize o resumo/notas para fatos objetivos (datas, valores, decisões) e use a transcrição bruta principalmente para calibrar tom de voz/personalidade e preencher detalhes que o resumo tenha deixado vago.
- Datas: se houver data da reunião, formate como DD/MM/AAAA.`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método não permitido" }), {
      status: 405, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  try {
    const { texto } = await req.json();
    if (!texto || typeof texto !== "string" || !texto.trim()) {
      return new Response(JSON.stringify({ error: "Envie o campo 'texto' com o conteúdo da reunião." }), {
        status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "OPENAI_API_KEY não configurada nos secrets da função." }), {
        status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }
    const model = Deno.env.get("OPENAI_MODEL") || "gpt-4o-mini";

    // Contas com tier de uso baixo têm limite de tokens/minuto apertado
    // (ex.: 30.000 TPM pro gpt-4o). Reuniões longas (~1-2h de transcrição)
    // facilmente passam disso, então cortamos com folga — o prompt do
    // sistema já prioriza resumo/notas sobre a transcrição bruta, e como o
    // export do Gemini normalmente traz o resumo primeiro, manter o início
    // do texto preserva a parte mais valiosa.
    const textoTruncado = texto.length > 120000 ? texto.slice(0, 120000) : texto;

    const openaiResp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: `Texto da reunião:\n\n${textoTruncado}` },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "respostas_agente_ia", strict: true, schema: RESPOSTAS_SCHEMA },
        },
      }),
    });

    if (!openaiResp.ok) {
      const errText = await openaiResp.text();
      console.error("Erro OpenAI:", openaiResp.status, errText);
      return new Response(JSON.stringify({ error: "Falha ao chamar a OpenAI", detail: errText }), {
        status: 502, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    const data = await openaiResp.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return new Response(JSON.stringify({ error: "Resposta vazia da OpenAI" }), {
        status: 502, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    const respostas = JSON.parse(content);
    return new Response(JSON.stringify({ respostas }), {
      status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Erro inesperado:", err);
    return new Response(JSON.stringify({ error: "Erro inesperado ao processar a importação", detail: String(err) }), {
      status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
});
