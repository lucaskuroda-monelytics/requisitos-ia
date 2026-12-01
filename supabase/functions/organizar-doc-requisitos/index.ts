// V2 — "Organizar com IA".
// Recebe as respostas atuais do atendimento + material novo (notas ao vivo
// do consultor e/ou transcrições de uma ou mais reuniões) e devolve as
// respostas ENRIQUECIDAS no mesmo formato de assets/schema.js, além de uma
// lista de perguntas ainda em aberto para a próxima reunião.
// O app compara o resultado com o que já existe: campos vazios são
// preenchidos direto (marcados como "IA · revisar"); mudanças em campos já
// preenchidos viram sugestões que o consultor aceita ou descarta.
//
// Usa os mesmos secrets da função extract-doc-requisitos: OPENAI_API_KEY e,
// opcionalmente, OPENAI_MODEL (padrão "gpt-4o-mini").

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

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    respostas: RESPOSTAS_SCHEMA,
    perguntas_pendentes: { type: "array", items: { type: "string" } },
  },
  required: ["respostas", "perguntas_pendentes"],
};

const SYSTEM_PROMPT = `Você é um analista de pré-vendas da Monelytics (empresa que cria agentes de IA para atendimento via WhatsApp). Um mesmo atendimento acontece em várias reuniões com o lead/cliente. Você recebe:
1) RESPOSTAS ATUAIS: o documento de requisitos como está hoje (JSON).
2) MATERIAL NOVO: anotações rápidas do consultor feitas ao vivo (às vezes marcadas com a seção entre colchetes, ex. "[escopo]") e/ou transcrições/resumos de reunião.

Sua tarefa é devolver o documento ENRIQUECIDO, no formato JSON exigido.

Regras de consolidação (as mais importantes):
- Parta das RESPOSTAS ATUAIS. Tudo que já está preenchido deve continuar no resultado, a menos que o material novo corrija explicitamente a informação.
- Quando o material novo complementa um campo de texto já preenchido, integre a informação nova ao texto existente (sem repetir, sem apagar o que havia).
- Para listas (escopo, checklists), mantenha todos os itens atuais e acrescente os novos. Nunca remova itens.
- Para fluxos: mantenha os fluxos existentes com o mesmo "nome"; só altere um fluxo existente se o material novo trouxer detalhe sobre ele. Crie fluxo novo apenas se a conversa descreveu uma situação de atendimento distinta.
- Anotações do consultor são telegráficas: transforme em frases claras, mas sem inventar nada além do que está escrito.
- Uma anotação marcada com uma seção normalmente pertence a ela, mas pode completar outras seções também. Anotações sem marcação: decida a seção pelo conteúdo.

Como escrever cada campo de texto livre:
- De 1 a 3 frases completas e específicas (até 5 se o campo acumula informação de várias reuniões).
- Traga números, nomes, prazos, valores e sistemas citados.
- Nada de frases vagas ou genéricas de mercado.

Regras gerais:
- Use APENAS informação do material e das respostas atuais. Nunca invente.
- Campo não discutido e vazio: devolva "" (ou []).
- Campos com opções fixas: escolha SOMENTE valores do schema. Se nada se aplica, mantenha o valor atual (ou vazio) e registre o detalhe no campo de texto relacionado.
- Datas no formato DD/MM/AAAA, exceto data_reuniao, que deve ser mantida exatamente como está nas respostas atuais.

perguntas_pendentes: liste de 3 a 8 perguntas objetivas que o consultor ainda precisa fazer ao cliente na próxima reunião, priorizando lacunas importantes (escopo, fluxos, integrações, escalonamento, comercial). Escreva como a pergunta seria feita ao cliente.`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  try {
    const { texto, respostas_atuais } = await req.json();
    if (!texto || typeof texto !== "string" || !texto.trim()) {
      return json({ error: "Envie o campo 'texto' com as anotações ou a transcrição." }, 400);
    }
    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) return json({ error: "OPENAI_API_KEY não configurada nos secrets da função." }, 500);
    const model = Deno.env.get("OPENAI_MODEL") || "gpt-4o-mini";

    const atuais = JSON.stringify(respostas_atuais || {}, null, 1);
    const textoTruncado = texto.length > 110000 ? texto.slice(0, 110000) : texto;

    const openaiResp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: `RESPOSTAS ATUAIS:\n${atuais}\n\nMATERIAL NOVO:\n${textoTruncado}` },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "doc_requisitos_enriquecido", strict: true, schema: OUTPUT_SCHEMA },
        },
      }),
    });

    if (!openaiResp.ok) {
      const errText = await openaiResp.text();
      console.error("Erro OpenAI:", openaiResp.status, errText);
      return json({ error: "Falha ao chamar a OpenAI", detail: errText }, 502);
    }
    const data = await openaiResp.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return json({ error: "Resposta vazia da OpenAI" }, 502);
    return json(JSON.parse(content));
  } catch (err) {
    console.error("Erro inesperado:", err);
    return json({ error: "Erro inesperado ao organizar", detail: String(err) }, 500);
  }
});
