// Estrutura do questionário e gerador do documento de requisitos.
// Cada seção é renderizada automaticamente pelo app.js a partir daqui —
// para adicionar/mudar uma pergunta, basta editar este arquivo.

export const SECTIONS = [
  {
    id: 'cliente',
    title: 'Dados do Cliente',
    hint: 'Contexto rápido da empresa e da reunião.',
    fields: [
      { key: 'responsavel_reuniao', label: 'Responsável pela reunião', type: 'text', placeholder: 'Seu nome' },
      { key: 'data_reuniao', label: 'Data da reunião', type: 'date' },
      { key: 'cliente_nome', label: 'Nome do contato', type: 'text', required: true, placeholder: 'Nome de quem está na call' },
      { key: 'cliente_empresa', label: 'Empresa', type: 'text' },
      { key: 'cliente_email', label: 'E-mail', type: 'email' },
      { key: 'cliente_whatsapp', label: 'WhatsApp', type: 'tel' },
      { key: 'cliente_segmento', label: 'Segmento / nicho de mercado', type: 'text' },
      { key: 'site', label: 'Site ou redes sociais', type: 'text' },
      { key: 'contexto_negocio', label: 'O que a empresa faz?', type: 'textarea', placeholder: 'Resumo do negócio, produtos/serviços...' },
    ],
  },
  {
    id: 'objetivo',
    title: 'Visão Geral do Projeto',
    hint: 'Por que este agente precisa existir.',
    fields: [
      { key: 'nome_agente', label: 'Como o agente vai se chamar?', type: 'text' },
      { key: 'objetivo_principal', label: 'Objetivo principal do agente', type: 'textarea', required: true, placeholder: 'Por que o cliente quer um agente de IA? Qual problema resolve?' },
      { key: 'dores_atuais', label: 'Dores / gargalos atuais', type: 'textarea', placeholder: 'O que hoje é lento, manual ou está dando errado?' },
      { key: 'resultado_esperado', label: 'Cenário ideal após implementar', type: 'textarea' },
    ],
  },
  {
    id: 'publico_canais',
    title: 'Público-Alvo & Canais',
    hint: 'Quem fala com o agente e por onde.',
    fields: [
      { key: 'publico_alvo', label: 'Quem vai conversar com o agente?', type: 'textarea' },
      {
        key: 'canais', label: 'Canais de atendimento', type: 'checklist',
        options: ['WhatsApp', 'Instagram Direct', 'Site / Webchat', 'Telegram', 'Messenger', 'E-mail', 'Outro'],
      },
      { key: 'volume_estimado', label: 'Volume estimado de conversas/mês', type: 'text' },
      {
        key: 'horario_atendimento', label: 'Horário de atendimento', type: 'radio',
        options: ['24/7 automático', 'Horário comercial + IA', 'IA com suporte humano em paralelo', 'Outro'],
      },
    ],
  },
  {
    id: 'escopo',
    title: 'Escopo do Agente',
    hint: 'O limite mais importante do projeto: o que entra e o que fica de fora.',
    type: 'scope-list',
    fields: [
      { key: 'dentro_escopo', label: 'O agente DEVE fazer' },
      { key: 'fora_escopo', label: 'O agente NÃO deve fazer' },
      { key: 'acoes_permitidas', label: 'Ações que o agente pode executar (agendar, emitir orçamento, abrir chamado...)' },
    ],
  },
  {
    id: 'personalidade',
    title: 'Personalidade & Tom de Voz',
    hint: 'Como o agente soa quando fala com o cliente.',
    fields: [
      {
        key: 'tom_de_voz', label: 'Tom de voz', type: 'checklist',
        options: ['Formal', 'Consultivo', 'Descontraído / Casual', 'Empático', 'Técnico', 'Direto / Objetivo'],
      },
      { key: 'saudacao_inicial', label: 'Como o agente deve se apresentar na primeira mensagem?', type: 'textarea' },
      { key: 'frases_evitar', label: 'O que o agente NUNCA deve dizer ou abordar', type: 'textarea' },
      { key: 'exemplos_referencia', label: 'Alguma marca/agente de referência para o tom?', type: 'text' },
    ],
  },
  {
    id: 'fluxos',
    title: 'Árvore de Decisão / Fluxos de Conversa',
    hint: 'O coração do agente: para cada intenção do cliente, o que ele pergunta e como o agente decide o que responder.',
    type: 'flow-builder',
  },
  {
    id: 'integracoes',
    title: 'Integrações & Sistemas',
    hint: 'Com o que o agente vai precisar conversar.',
    fields: [
      { key: 'sistemas_existentes', label: 'Sistemas já usados hoje (CRM, ERP, agenda, planilhas...)', type: 'textarea' },
      {
        key: 'integracoes_necessarias', label: 'Integrações necessárias', type: 'checklist',
        options: ['CRM', 'Google Calendar / Agenda', 'Pagamento', 'WhatsApp Business API', 'Planilha / Google Sheets', 'ERP', 'E-mail marketing', 'Outro'],
      },
      {
        key: 'fluxo_n8n_existente', label: 'Já existe automação/fluxo no n8n?', type: 'radio',
        options: ['Sim, já existe', 'Não, será criado do zero', 'Parcial'],
      },
      { key: 'apis_disponiveis', label: 'APIs / documentação disponível para integração', type: 'textarea' },
    ],
  },
  {
    id: 'conhecimento',
    title: 'Base de Conhecimento',
    hint: 'O material que vai alimentar as respostas do agente.',
    fields: [
      {
        key: 'materiais_disponiveis', label: 'Materiais disponíveis', type: 'checklist',
        options: ['FAQ', 'Catálogo de produtos', 'Tabela de preços', 'Políticas / Termos', 'Scripts de atendimento atuais', 'Nenhum ainda'],
      },
      { key: 'onde_estao_dados', label: 'Onde esses materiais estão hoje?', type: 'textarea', placeholder: 'Drive, site, planilha, PDF...' },
      {
        key: 'frequencia_atualizacao', label: 'Frequência de atualização desses dados', type: 'select',
        options: ['Raramente', 'Mensal', 'Semanal', 'Diária / Tempo real'],
      },
    ],
  },
  {
    id: 'regras_negocio',
    title: 'Regras de Negócio & Compliance',
    hint: 'Exceções e limites que o agente precisa respeitar.',
    fields: [
      { key: 'regras_especificas', label: 'Regras de negócio importantes', type: 'textarea', placeholder: 'Descontos, política de cancelamento, prazos, exceções...' },
      {
        key: 'dados_sensiveis', label: 'O agente vai lidar com dados sensíveis (CPF, saúde, financeiro)?', type: 'radio',
        options: ['Sim', 'Não', 'Não sei'],
      },
      { key: 'setor_regulado', label: 'Setor regulado / exigências de compliance ou LGPD', type: 'textarea' },
    ],
  },
  {
    id: 'escalonamento',
    title: 'Escalonamento Humano',
    hint: 'Quando o agente deve parar e passar a bola.',
    fields: [
      { key: 'quando_escalar', label: 'Em quais situações o agente deve transferir para um humano?', type: 'textarea' },
      { key: 'para_quem_escalar', label: 'Para quem / qual equipe transferir?', type: 'text' },
      {
        key: 'como_escalar', label: 'Como deve ser feito o escalonamento?', type: 'radio',
        options: ['Aviso no mesmo chat', 'Notificação (e-mail / Slack / WhatsApp)', 'Abertura de chamado / ticket', 'Outro'],
      },
    ],
  },
  {
    id: 'metricas',
    title: 'Métricas de Sucesso',
    hint: 'Como vamos provar que o agente está funcionando.',
    fields: [
      {
        key: 'kpis', label: 'KPIs desejados', type: 'checklist',
        options: ['Taxa de resolução sem humano', 'Tempo médio de resposta', 'Satisfação do cliente (CSAT)', 'Conversão em vendas', 'Redução de custo operacional', 'Volume de leads qualificados', 'Outro'],
      },
      { key: 'meta_sucesso', label: 'Como o cliente vai saber que o agente está funcionando bem?', type: 'textarea' },
    ],
  },
  {
    id: 'comercial',
    title: 'Prazo & Comercial',
    hint: 'Alinhamento de expectativas.',
    fields: [
      { key: 'orcamento', label: 'Orçamento estimado', type: 'text' },
      { key: 'prazo_desejado', label: 'Prazo desejado para entrega', type: 'text' },
      { key: 'urgencia', label: 'Urgência', type: 'select', options: ['Baixa', 'Média', 'Alta', 'Crítica'] },
      { key: 'proximos_passos', label: 'Próximos passos combinados com o cliente', type: 'textarea' },
    ],
  },
  {
    id: 'observacoes',
    title: 'Observações Finais',
    hint: 'Qualquer coisa que não teve seção própria.',
    fields: [
      { key: 'riscos', label: 'Riscos ou pontos de atenção identificados', type: 'textarea' },
      { key: 'observacoes_gerais', label: 'Outras observações relevantes', type: 'textarea' },
    ],
  },
];

function listOrDash(arr) {
  if (!arr || !arr.length) return '_Não preenchido._';
  return arr.map((item) => `- ${item}`).join('\n');
}

function textOrDash(val) {
  const v = (val || '').toString().trim();
  return v ? v : '_Não preenchido._';
}

function checklistOrDash(arr) {
  if (!arr || !arr.length) return '_Não preenchido._';
  return arr.join(', ');
}

/**
 * Monta o documento de requisitos em Markdown a partir das respostas coletadas.
 * `state.respostas` segue a mesma forma usada pelo formulário: { [sectionId]: { [fieldKey]: valor } }.
 */
export function buildMarkdown(state) {
  const r = state.respostas || {};
  const cliente = r.cliente || {};
  const objetivo = r.objetivo || {};
  const publico = r.publico_canais || {};
  const escopo = r.escopo || {};
  const personalidade = r.personalidade || {};
  const fluxos = r.fluxos?.items || [];
  const integracoes = r.integracoes || {};
  const conhecimento = r.conhecimento || {};
  const regras = r.regras_negocio || {};
  const escalonamento = r.escalonamento || {};
  const metricas = r.metricas || {};
  const comercial = r.comercial || {};
  const observacoes = r.observacoes || {};

  const lines = [];
  const title = objetivo.nome_agente || cliente.cliente_empresa || 'Agente de IA';

  lines.push(`# Documento de Requisitos — ${title}`);
  lines.push('');
  lines.push(`> Gerado em ${new Date().toLocaleString('pt-BR')} · Monelytics`);
  lines.push('');

  lines.push('## 1. Dados do Cliente');
  lines.push(`- **Empresa:** ${textOrDash(cliente.cliente_empresa)}`);
  lines.push(`- **Contato:** ${textOrDash(cliente.cliente_nome)}`);
  lines.push(`- **E-mail:** ${textOrDash(cliente.cliente_email)}`);
  lines.push(`- **WhatsApp:** ${textOrDash(cliente.cliente_whatsapp)}`);
  lines.push(`- **Segmento:** ${textOrDash(cliente.cliente_segmento)}`);
  lines.push(`- **Site/Redes:** ${textOrDash(cliente.site)}`);
  lines.push(`- **Responsável pela reunião:** ${textOrDash(cliente.responsavel_reuniao)}`);
  lines.push(`- **Data da reunião:** ${textOrDash(cliente.data_reuniao)}`);
  lines.push('');
  lines.push('**Sobre o negócio:**');
  lines.push(textOrDash(cliente.contexto_negocio));
  lines.push('');

  lines.push('## 2. Visão Geral do Projeto');
  lines.push(`**Objetivo principal:**\n${textOrDash(objetivo.objetivo_principal)}`);
  lines.push('');
  lines.push(`**Dores / gargalos atuais:**\n${textOrDash(objetivo.dores_atuais)}`);
  lines.push('');
  lines.push(`**Cenário ideal após implementação:**\n${textOrDash(objetivo.resultado_esperado)}`);
  lines.push('');

  lines.push('## 3. Público-Alvo & Canais');
  lines.push(`**Público-alvo:** ${textOrDash(publico.publico_alvo)}`);
  lines.push(`**Canais:** ${checklistOrDash(publico.canais)}`);
  lines.push(`**Volume estimado:** ${textOrDash(publico.volume_estimado)}`);
  lines.push(`**Horário de atendimento:** ${textOrDash(publico.horario_atendimento)}`);
  lines.push('');

  lines.push('## 4. Escopo do Agente');
  lines.push('**Dentro do escopo (o agente DEVE fazer):**');
  lines.push(listOrDash(escopo.dentro_escopo));
  lines.push('');
  lines.push('**Fora do escopo (o agente NÃO deve fazer):**');
  lines.push(listOrDash(escopo.fora_escopo));
  lines.push('');
  lines.push('**Ações que o agente pode executar:**');
  lines.push(listOrDash(escopo.acoes_permitidas));
  lines.push('');

  lines.push('## 5. Personalidade & Tom de Voz');
  lines.push(`**Tom de voz:** ${checklistOrDash(personalidade.tom_de_voz)}`);
  lines.push(`**Saudação inicial:** ${textOrDash(personalidade.saudacao_inicial)}`);
  lines.push(`**Nunca dizer / abordar:** ${textOrDash(personalidade.frases_evitar)}`);
  lines.push(`**Referência de tom:** ${textOrDash(personalidade.exemplos_referencia)}`);
  lines.push('');

  lines.push('## 6. Árvore de Decisão / Fluxos de Conversa');
  if (!fluxos.length) {
    lines.push('_Nenhum fluxo cadastrado._');
  } else {
    fluxos.forEach((f, i) => {
      lines.push(`### 6.${i + 1} ${textOrDash(f.nome)}`);
      lines.push(`- **Gatilho (o que o cliente diz/pergunta):** ${textOrDash(f.gatilho)}`);
      lines.push(`- **Resposta/ação base do agente:** ${textOrDash(f.resposta_base)}`);
      if (f.ramificacoes && f.ramificacoes.length) {
        lines.push('- **Ramificações:**');
        f.ramificacoes.forEach((ram) => {
          lines.push(`  - Se **${textOrDash(ram.condicao)}** → ${textOrDash(ram.resposta_acao)}`);
        });
      }
      if (f.escalar_humano) {
        lines.push(`- **Escalar para humano quando:** ${textOrDash(f.escalar_quando)}`);
      }
      lines.push('');
    });
  }

  lines.push('## 7. Integrações & Sistemas');
  lines.push(`**Sistemas já usados hoje:** ${textOrDash(integracoes.sistemas_existentes)}`);
  lines.push(`**Integrações necessárias:** ${checklistOrDash(integracoes.integracoes_necessarias)}`);
  lines.push(`**Automação/fluxo n8n já existe?** ${textOrDash(integracoes.fluxo_n8n_existente)}`);
  lines.push(`**APIs disponíveis:** ${textOrDash(integracoes.apis_disponiveis)}`);
  lines.push('');

  lines.push('## 8. Base de Conhecimento');
  lines.push(`**Materiais disponíveis:** ${checklistOrDash(conhecimento.materiais_disponiveis)}`);
  lines.push(`**Onde estão hoje:** ${textOrDash(conhecimento.onde_estao_dados)}`);
  lines.push(`**Frequência de atualização:** ${textOrDash(conhecimento.frequencia_atualizacao)}`);
  lines.push('');

  lines.push('## 9. Regras de Negócio & Compliance');
  lines.push(`**Regras específicas:** ${textOrDash(regras.regras_especificas)}`);
  lines.push(`**Lida com dados sensíveis?** ${textOrDash(regras.dados_sensiveis)}`);
  lines.push(`**Setor regulado / LGPD:** ${textOrDash(regras.setor_regulado)}`);
  lines.push('');

  lines.push('## 10. Escalonamento Humano');
  lines.push(`**Quando escalar:** ${textOrDash(escalonamento.quando_escalar)}`);
  lines.push(`**Para quem:** ${textOrDash(escalonamento.para_quem_escalar)}`);
  lines.push(`**Como escalar:** ${textOrDash(escalonamento.como_escalar)}`);
  lines.push('');

  lines.push('## 11. Métricas de Sucesso');
  lines.push(`**KPIs:** ${checklistOrDash(metricas.kpis)}`);
  lines.push(`**Definição de sucesso:** ${textOrDash(metricas.meta_sucesso)}`);
  lines.push('');

  lines.push('## 12. Prazo & Comercial');
  lines.push(`**Orçamento estimado:** ${textOrDash(comercial.orcamento)}`);
  lines.push(`**Prazo desejado:** ${textOrDash(comercial.prazo_desejado)}`);
  lines.push(`**Urgência:** ${textOrDash(comercial.urgencia)}`);
  lines.push(`**Próximos passos:** ${textOrDash(comercial.proximos_passos)}`);
  lines.push('');

  lines.push('## 13. Observações Finais');
  lines.push(`**Riscos / pontos de atenção:** ${textOrDash(observacoes.riscos)}`);
  lines.push(`**Outras observações:** ${textOrDash(observacoes.observacoes_gerais)}`);
  lines.push('');

  return lines.join('\n');
}
