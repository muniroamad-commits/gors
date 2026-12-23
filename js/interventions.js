/* ============================================================
   Módulo "Intervenções" — acompanhamento de sub-projectos comunitários,
   infra-estruturas públicas, transferências monetárias, subvenções e
   apoio a VBG. Usa as globais db / storage de firebase-config.js.
   ============================================================ */
const IV = (() => {
  const COL = 'interventions';
  const MAX_FILE = 25 * 1024 * 1024, MAX_FILES = 5;

  const TYPES = {
    subproject: { example: 'Ampliação da escola primária de …', label: 'Sub-projecto comunitário', mode: 'physical', proc: true, site: true, gps: true, jobs: true, works: 'subproject' },
    infra:      { example: 'Reabilitação do centro de saúde de …', label: 'Infra-estrutura pública',  mode: 'physical', proc: true, site: true, gps: true, jobs: true, works: 'infra' },
    cash:       { example: 'Transferências monetárias — 1.º ciclo', label: 'Transferência monetária',  mode: 'delivery', proc: false, site: false, gps: false, jobs: true, unit: 'beneficiários', note: 'Cada beneficiário é o indivíduo que recebe a transferência e representa um agregado familiar (conta-se 1 agregado). Os membros do agregado registam-se à parte.' },
    grants:     { example: 'Subvenções a PME de mulheres e jovens — 1.ª ronda', label: 'Programa de subvenções a PME', mode: 'delivery', proc: false, site: false, gps: false, jobs: true, grants: true, unit: 'subvenções' },
    youth:      { example: 'Formação em construção civil no SIC de …', label: 'Formação de jovens (SIC)', mode: 'delivery', proc: false, site: false, gps: false, jobs: true, sic: true, unit: 'jovens apoiados' },
    nrcf:        { example: 'Reunião semestral do Fórum Regional do Norte — 2026', label: 'Fórum Regional Consultivo do Norte (NRCF)', mode: 'delivery', proc: false, site: false, gps: false, jobs: false, forum: true, level: 'region', unit: 'reuniões' },
    observatory: { example: 'Observatório Provincial de Cabo Delgado — 2026', label: 'Observatório Provincial', mode: 'delivery', proc: false, site: false, gps: false, jobs: false, forum: true, level: 'province', unit: 'reuniões' },
    dcc:         { example: 'Conselho Consultivo Distrital de … — reuniões trimestrais', label: 'Conselho Consultivo Distrital', mode: 'delivery', proc: false, site: false, gps: false, jobs: false, forum: true, level: 'district', unit: 'reuniões' },
    lcc:         { example: 'Conselho Consultivo Local de … — planeamento participativo', label: 'Conselho Consultivo Local', mode: 'delivery', proc: false, site: false, gps: true, jobs: false, forum: true, level: 'locality', unit: 'reuniões' },
    gbv:        { example: 'Apoio psicossocial e referência de casos de VBG — distrito de …', label: 'Apoio a VBG',              mode: 'delivery', proc: false, site: false, gps: false, jobs: false, unit: 'pessoas atendidas', sensitive: true },
  };
  // Componentes e subcomponentes do POM (v.5, 27/05/2026). O tipo de intervenção
  // decorre da subcomponente. C1 (fóruns e planos distritais) acompanha-se na página
  // Participação; C4 é gestão do projecto — por isso não têm tipos aqui.
  const SUBS = [
    [['1.1.1.1', '1.1 — Fórum Regional Consultivo do Norte (NRCF)', 'nrcf'], ['1.1.1.2', '1.1 — Observatórios Provinciais', 'observatory'], ['1.1.1.3', '1.1 — Conselhos Consultivos Distritais', 'dcc'], ['1.2.3', '1.2 — Conselhos Consultivos Locais (planeamento participativo)', 'lcc']],
    [['2.1.1', '2.1.1 — Transferências monetárias a pessoas vulneráveis', 'cash'], ['2.1.2', '2.1.2 — Formação de jovens (Centros de Incubação de Competências — SIC)', 'youth'], ['2.1.3', '2.1.3 — Empresas socioeconómicas de mulheres e jovens (subvenções)', 'grants'], ['2.2', '2.2 — Apoio a VBG e apoio psicossocial', 'gbv']],
    [['3.1', '3.1 — Infra-estrutura comunitária resiliente ao clima', 'subproject'], ['3.2', '3.2 — Infra-estrutura pública resiliente ao clima', 'infra']],
    []];
  const compIdx = c => { const m = /Componente\s*(\d)/.exec(c || ''); return m ? +m[1] - 1 : -1; };
  const compOf = c => COMPONENTS[compIdx(c)] || '';
  const subsFor = c => SUBS[compIdx(c)] || [];
  const subOfType = ty => { for (let i = 0; i < SUBS.length; i++) for (const s of SUBS[i]) if (s[2] === ty) return { component: COMPONENTS[i], subcomponent: s[0] }; return null; };
  const FORUM_STAGE = { not_started: 'Não iniciado', setup: 'Em estabelecimento', operational: 'Operacional' };
  const WORKS_KIND = { subproject: { rehab: 'Reabilitado', new: 'Estabelecido (novo)' }, infra: { rehab: 'Reabilitada', new: 'Construída (nova)' } };
  const OP_STAGE = { procured: 'Adquirido', ongoing: 'Em curso', completed: 'Concluído', operational: 'Operacional' };
  const SIC_KEYS = [['sic_training', 'Jovens formados']];
  const JOB_KEYS = [['jobs_short', 'Curto prazo — total'], ['jobs_short_w', 'Curto prazo — mulheres'], ['jobs_short_m', 'Curto prazo — homens'], ['jobs_short_y', 'Curto prazo — jovens (15–24)'], ['jobs_long', 'Médio/longo prazo — total'], ['jobs_long_w', 'Médio/longo prazo — mulheres'], ['jobs_long_m', 'Médio/longo prazo — homens'], ['jobs_long_y', 'Médio/longo prazo — jovens (15–24)'], ['jobs_short_p', 'Curto prazo — com deficiência'], ['jobs_long_p', 'Médio/longo prazo — com deficiência']];
  // Trabalhadores das empresas financiadas (totais por ronda de subvenções, sem dados pessoais; 25+ = total − jovens)
  const WORKER_KEYS = [['wk_total', 'Trabalhadores — total'], ['wk_women', 'Trabalhadores — mulheres'], ['wk_men', 'Trabalhadores — homens'], ['wk_youth', 'Trabalhadores — jovens (15–24)'], ['wk_pwd', 'Trabalhadores — com deficiência']];
  // Registo cruzado género × idade × deficiência (totais, sem dados pessoais): 4 células (mulheres/homens × jovens 15–24 / 25+)
  // e, de cada uma, "dos quais com deficiência". Os totais por género, idade e deficiência (women, men, youth, pwd, wk_*, jobs_*) derivam-se da matriz.
  const MATRIX_CELLS = [['wy', 'Mulheres jovens (15–24)'], ['wa', 'Mulheres 25+'], ['my', 'Homens jovens (15–24)'], ['ma', 'Homens 25+']];
  const MATRIX_BLOCKS = [
    { pre: 'bx', title: 'Beneficiários', map: { total: 'benef_reached', women: 'women', men: 'men', youth: 'youth', pwd: 'pwd' } },
    { pre: 'wk', title: 'Trabalhadores das empresas', map: { total: 'wk_total', women: 'wk_women', men: 'wk_men', youth: 'wk_youth', pwd: 'wk_pwd' } },
    { pre: 'jobs_short', title: 'Empregos de curto prazo', map: { total: 'jobs_short', women: 'jobs_short_w', men: 'jobs_short_m', youth: 'jobs_short_y', pwd: 'jobs_short_p' } },
    { pre: 'ut', title: 'Utentes / residentes (estimativa; sem deficiência)', nopwd: true, map: { total: 'benef_users' } },
    { pre: 'jobs_long', title: 'Empregos de médio/longo prazo', map: { total: 'jobs_long', women: 'jobs_long_w', men: 'jobs_long_m', youth: 'jobs_long_y', pwd: 'jobs_long_p' } }];
  const matrixKeysOf = pre => MATRIX_CELLS.flatMap(([c]) => [pre + '_' + c, pre + '_' + c + '_p']);
  const MATRIX_KEYS = MATRIX_BLOCKS.flatMap(b => matrixKeysOf(b.pre));
  // soma da matriz de um bloco (null se nenhuma célula preenchida)
  function matrixSums(o, pre) {
    const ks = matrixKeysOf(pre); if (!ks.some(k => num(o[k]) != null)) return null;
    const g = c => num(o[pre + '_' + c]) || 0, p = c => num(o[pre + '_' + c + '_p']) || 0;
    return { women: g('wy') + g('wa'), men: g('my') + g('ma'), youth: g('wy') + g('my'), pwd: p('wy') + p('wa') + p('my') + p('ma'), total: g('wy') + g('wa') + g('my') + g('ma') };
  }
  // verifica coerência (com deficiência ≤ célula) e devolve mensagem de erro ou ''
  function matrixError(o, pre, title) {
    for (const [c, l] of MATRIX_CELLS) if ((num(o[pre + '_' + c + '_p']) || 0) > (num(o[pre + '_' + c]) || 0)) return title + ': "com deficiência" não pode exceder o total da célula "' + l + '".';
    return '';
  }
  // grava nos campos de totais os valores derivados da matriz (se preenchida); no cash o total vem da quantidade alcançada
  function applyMatrix(o, type) {
    MATRIX_BLOCKS.forEach(b => { const m = matrixSums(o, b.pre); if (!m) return; Object.entries(b.map).forEach(([f, k]) => { if (f === 'total' && b.pre === 'bx' && type === 'cash') return; o[k] = m[f]; }); });
    return o;
  }
  // Fonte dos empregos segundo o PAD (Quadro de Resultados, indicador "Empregos melhores e mais bem remunerados"):
  // curto prazo = construção/reabilitação de infra-estruturas; médio/longo prazo = transferências monetárias,
  // subvenções a empresas, qualificação de jovens nos SIC e operação de longo prazo dos sub-projectos comunitários.
  const JOB_SRC = {
    subproject: { short: 'Construção/reabilitação do sub-projecto (curto prazo)', long: 'Operação de longo prazo do sub-projecto (médio/longo prazo)' },
    infra: { short: 'Construção/reabilitação de infra-estrutura pública (curto prazo)' },
    cash: { long: 'Transferências monetárias (médio/longo prazo)' },
    grants: { long: 'Subvenções a empresas socioeconómicas (médio/longo prazo)' },
    youth: { long: 'Qualificação de jovens nos SIC (médio/longo prazo)' }
  };
  const COMPONENTS = ['Componente 1 — Reforço da Colaboração entre Comunidades e Governo', 'Componente 2 — Acesso a Oportunidades Económicas e Emprego', 'Componente 3 — Acesso a Infra-estruturas Resilientes ao Clima', 'Componente 4 — Gestão e Coordenação do Projecto e Aprendizagem'];
  const PROC_STEPS = [
    ['prepared', 'Documentos preparados (TdR / caderno de encargos)'],
    ['launched', 'Concurso / convite lançado'],
    ['received', 'Propostas recebidas'],
    ['evaluated', 'Avaliação concluída'],
    ['awarded', 'Adjudicação'],
    ['signed', 'Contrato assinado'],
  ];
  // Regra única de progresso (ver README): global = 20% aquisição + 80% implementação.
  // Sem aquisição aplicável, global = implementação.
  const W_PROC = 0.2, W_IMPL = 0.8;

  const num = v => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
  const clamp = v => Math.max(0, Math.min(100, v));

  function procPct(r) {
    if (!r.proc_applies) return null;
    const s = r.proc_steps || {};
    return Math.round(PROC_STEPS.filter(([k]) => s[k]).length / PROC_STEPS.length * 100);
  }
  function implPct(r) {
    const t = TYPES[r.type] || TYPES.subproject;
    if (t.mode === 'physical') return Math.round(clamp(num(r.phys_pct) || 0));
    const tg = num(r.target_qty) || 0, a = num(r.achieved_qty) || 0;
    return tg > 0 ? Math.round(clamp(a / tg * 100)) : 0;
  }
  function globalPct(r) {
    const p = procPct(r), i = implPct(r);
    return p == null ? i : Math.round(W_PROC * p + W_IMPL * i);
  }
  function status(r) {
    if (r.approved_once === false) return r.pending ? ['pending', 'Aguarda aprovação'] : ['rejected', 'Proposta rejeitada'];
    if (r.flag === 'cancelled') return ['cancelled', 'Cancelada'];
    if (r.flag === 'suspended') return ['suspended', 'Suspensa'];
    const p = procPct(r), i = implPct(r);
    if (i >= 100 && (p == null || p >= 100)) return ['done', 'Concluída'];
    if (i > 0) return ['impl', 'Em implementação'];
    if (p != null && p > 0 && p < 100) return ['proc', 'Em aquisição'];
    if (p === 100) return ['ready', 'Pronta a iniciar'];
    return ['new', 'Não iniciada'];
  }

  async function list() {
    const s = await db.collection(COL).get();
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  const newId = () => db.collection(COL).doc().id;

  // ---------- Derivados específicos por tipo ----------
  const unitOf = r => (TYPES[r.type] || {}).unit || '';
  function grantStats(r) {
    const g = (r.grants || []);
    const sum = f => g.filter(f).reduce((s, x) => s + (num(x.amount) || 0), 0);
    const total = sum(() => true), women = sum(x => x.women), youth = sum(x => x.youth), pwd = sum(x => x.pwd);
    const p = v => total ? Math.round(v / total * 1000) / 10 : 0;
    return { n: g.length, total, women, youth, pwd, pw: p(women), py: p(youth), pd: p(pwd) };
  }
  function normalize(d) {
    d = { ...d }; const t = TYPES[d.type] || {};
    if (t.grants) { const g = grantStats(d); d.achieved_qty = g.n; if (g.total) d.cost_spent = g.total; }
    if (d.type === 'cash') { d.benef_target = d.target_qty; d.benef_reached = d.achieved_qty; }
    { const lv = t.level; if (lv === 'region') { d.province = ''; d.district_code = ''; d.district = ''; d.locality_code = ''; d.locality = ''; } else if (lv === 'province') { d.district_code = ''; d.district = ''; d.locality_code = ''; d.locality = ''; } else if (lv === 'district') { d.locality_code = ''; d.locality = ''; } }
    if (!t.forum) d.forum_stage = '';
    if (!t.gps) { d.lat = null; d.lng = null; }
    return d;
  }
  const sumKey = (list, k) => list.reduce((s, r) => s + (num(r[k]) || 0), 0);

  // ---------- Fluxo de aprovação ----------
  // Cada intervenção tem um responsável (responsible_uid) que aprova. Quem não
  // é o responsável nem o Administrador geral só pode PROPOR alterações: ficam
  // em "pending" até o responsável aprovar ou rejeitar.
  const FIELDS = ['type', 'name', 'description', 'component', 'subcomponent', 'forum_stage', 'partner', 'flag', 'province', 'district_code', 'district', 'locality_code', 'locality', 'site', 'lat', 'lng', 'proc_applies', 'proc_steps', 'phys_pct', 'target_qty', 'achieved_qty', 'qty_unit', 'benef_target', 'benef_reached', 'benef_users', 'women', 'men', 'youth', 'st_host', 'st_disp', 'st_ret', 'pwd', 'hh_people', 'hh_women', 'hh_men', 'hh_youth', 'hh_disp', 'hh_pwd', 'cost_planned', 'cost_spent', 'start_date', 'end_date', 'evidence',
    'works_kind', 'op_stage', 'grants', ...WORKER_KEYS.map(k => k[0]), 'sic_training', 'sic_mentoring', 'sic_placement', 'sic_business', ...JOB_KEYS.map(k => k[0]), ...MATRIX_KEYS];
  const pick = o => FIELDS.reduce((a, k) => { a[k] = o[k] === undefined ? null : o[k]; return a; }, {});
  const isApproved = r => r.approved_once !== false;
  const isApprover = (r, me) => !!me && (me.role === 'admin' || (!!r && r.responsible_uid === me.uid));
  // valores a mostrar no formulário: proposta pendente > proposta rejeitada (só se nunca aprovada) > oficial
  function formSource(r) {
    if (!r) return null;
    if (r.pending) return { ...r, ...r.pending };
    if (r.approved_once === false && r.last_rejection && r.last_rejection.proposal) return { ...r, ...r.last_rejection.proposal };
    return r;
  }
  const entry = (p, by, proposedBy) => ({ at: new Date().toISOString(), by: by || null, proposed_by: proposedBy || null, phys_pct: num(p.phys_pct), achieved_qty: num(p.achieved_qty), benef_reached: num(p.benef_reached), proc_pct: procPct(p), global_pct: globalPct(p) });
  const CLEAR = { pending: null, pending_by: null, pending_by_email: null, pending_at: null };

  const DIFF = [['name', 'Nome'], ['type', 'Tipo', v => (TYPES[v] || {}).label || v], ['description', 'Descrição'], ['partner', 'Parceiro'], ['flag', 'Estado excepcional', v => ({ suspended: 'Suspensa', cancelled: 'Cancelada' }[v] || 'Normal')], ['district', 'Distrito'], ['locality', 'Localidade'], ['site', 'Comunidade / local'], ['lat', 'Latitude'], ['lng', 'Longitude'],
    ['works_kind', 'Tipo de obra', v => ({ rehab: 'Reabilitação', new: 'Nova (estabelecida / construída)' }[v] || v)], ['op_stage', 'Fase do sub-projecto', v => OP_STAGE[v] || v],
    ['grants', 'Subvenções registadas', v => { const s = grantStats({ grants: v }); return v && v.length ? `${s.n} subvenções, US$ ${s.total.toLocaleString('pt-PT')}` : ''; }],
    ...SIC_KEYS.map(([k, l]) => [k, l]), ...JOB_KEYS.map(([k, l]) => [k, 'Empregos — ' + l]),
    ...MATRIX_BLOCKS.flatMap(b => MATRIX_CELLS.flatMap(([c, l]) => [[b.pre + '_' + c, b.title + ' — ' + l], [b.pre + '_' + c + '_p', b.title + ' — ' + l + ', com deficiência']])),
    ['proc_steps', 'Etapas de aquisição concluídas', v => PROC_STEPS.filter(([k]) => v && v[k]).map(x => x[1]).join(', ') || 'nenhuma'], ['forum_stage', 'Estado de operacionalização', v => FORUM_STAGE[v] || '—'], ['phys_pct', 'Progresso físico (%)'], ['target_qty', 'Meta'], ['achieved_qty', 'Alcançado'], ['benef_target', 'Beneficiários — meta'], ['benef_reached', 'Beneficiários — alcançados'], ['benef_users', 'Utentes/residentes da infra-estrutura concluída'], ['women', 'Mulheres'], ['men', 'Homens'], ['youth', 'Jovens (15–24)'], ['st_host', 'Anfitriões'], ['st_disp', 'Deslocados'], ['st_ret', 'Retornados'], ['pwd', 'Com deficiência'], ['hh_people', 'Agregados — pessoas (total)'], ['hh_women', 'Agregados — mulheres'], ['hh_men', 'Agregados — homens'], ['hh_youth', 'Agregados — jovens'], ['hh_disp', 'Agregados — deslocados'], ['hh_pwd', 'Agregados — com deficiência'], ...WORKER_KEYS, ['cost_planned', 'Custo previsto'], ['cost_spent', 'Custo executado'], ['start_date', 'Início'], ['end_date', 'Fim previsto'], ['evidence', 'Evidências (ficheiros)', v => (v || []).length]];
  function diff(oldR, p) {
    const out = [];
    DIFF.forEach(([k, label, f]) => {
      const fmt = v => { const x = f ? f(v) : v; return x == null || x === '' ? '—' : String(x); };
      const a = fmt(oldR ? oldR[k] : null), b = fmt(p[k]);
      if (a !== b) out.push([label, a, b]);
    });
    return out;
  }
  const mailUrl = () => ME.appBaseUrl() + 'intervencoes.html';
  async function notify(to, subject, opts) { try { if (to) await ME.sendMail(to, subject, ME.emailTemplate({ ...opts, ctaLabel: 'Abrir intervenções', ctaUrl: mailUrl() })); } catch (e) { console.warn('E-mail não preparado:', e.message); } }

  // Guardar: o responsável / admin grava directamente; os outros submetem proposta.
  async function save(id, data, me, existing) {
    data = normalize(data);
    const now = new Date().toISOString(), ref = db.collection(COL).doc(id);
    const resp = { responsible_uid: data.responsible_uid, responsible_name: data.responsible_name, responsible_email: data.responsible_email };
    const approver = me.role === 'admin' || (existing ? existing.responsible_uid === me.uid : data.responsible_uid === me.uid);
    if (approver) {
      const body = { ...pick(data), approved_once: true, ...CLEAR, last_rejection: null, updated_at: now, updated_by: me.name };
      if (me.role === 'admin' || !existing) Object.assign(body, resp);
      body.updates = [...((existing && existing.updates) || []), entry(data, me.name, null)];
      if (!existing) body.created_at = now;
      await ref.set(body, { merge: true });
      return 'saved';
    }
    const proposal = { pending: pick(data), pending_by: me.name, pending_by_email: me.email || null, pending_at: now, updated_at: now, updated_by: me.name };
    if (existing) await ref.update(proposal);
    else await ref.set({ type: data.type, name: data.name, province: data.province, district_code: data.district_code, district: data.district, ...resp, approved_once: false, updates: [], created_at: now, ...proposal });
    await notify(resp.responsible_email || (existing && existing.responsible_email), `Intervenção a aguardar a sua aprovação — ${data.name}`, {
      title: 'Proposta a aguardar aprovação', intro: `${me.name} submeteu uma ${existing ? 'alteração' : 'nova intervenção'} da qual é o responsável pela aprovação.`,
      rows: [['Intervenção', data.name], ['Tipo', (TYPES[data.type] || {}).label || ''], ['Local', [data.locality, data.district, data.province].filter(Boolean).join(', ')], ['Submetido por', me.name + (me.email ? ' (' + me.email + ')' : '')], ['Progresso global proposto', globalPct(data) + '%']] });
    return 'submitted';
  }
  async function approve(r, me) {
    const p = r.pending; if (!p) return;
    const now = new Date().toISOString();
    await db.collection(COL).doc(r.id).set({ ...p, approved_once: true, ...CLEAR, last_rejection: null, updates: [...(r.updates || []), entry(p, me.name, r.pending_by)], updated_at: now, updated_by: me.name }, { merge: true });
    await notify(r.pending_by_email, `Proposta aprovada — ${p.name}`, { title: 'Proposta aprovada', intro: `${me.name} aprovou a sua proposta.`, rows: [['Intervenção', p.name], ['Progresso global', globalPct(p) + '%'], ['Aprovado por', me.name]] });
  }
  async function reject(r, reason, me) {
    const now = new Date().toISOString();
    await db.collection(COL).doc(r.id).update({ ...CLEAR, last_rejection: { at: now, by: me.name, reason: reason || '', proposed_by: r.pending_by || null, proposed_by_email: r.pending_by_email || null, proposal: r.pending || null }, updated_at: now, updated_by: me.name });
    await notify(r.pending_by_email, `Proposta rejeitada — ${(r.pending || r).name}`, { title: 'Proposta rejeitada', accent: '#7A1921', intro: `${me.name} rejeitou a sua proposta.`, rows: [['Intervenção', (r.pending || r).name], ['Motivo', reason || '—'], ['Rejeitado por', me.name]], note: 'Abra a intervenção, corrija e submeta novamente.' });
  }
  async function remove(id) { await db.collection(COL).doc(id).delete(); }

  function uploadFiles(id, fileList, onProgress) {
    const files = Array.from(fileList || []).slice(0, MAX_FILES);
    const skipped = files.filter(f => f.size > MAX_FILE).map(f => f.name);
    const ok = files.filter(f => f.size <= MAX_FILE);
    const total = ok.reduce((a, f) => a + f.size, 0) || 1, sent = ok.map(() => 0);
    return Promise.all(ok.map((file, i) => new Promise((res, rej) => {
      const path = `evidence/interventions/${id}/${Date.now()}-${i}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
      const t = storage.ref(path).put(file, { contentType: file.type || 'application/octet-stream' });
      t.on('state_changed', s => { sent[i] = s.bytesTransferred; onProgress && onProgress(Math.round(sent.reduce((a, b) => a + b, 0) / total * 100)); }, rej, async () => {
        try { res({ name: file.name, type: file.type, size: file.size, path, url: await t.snapshot.ref.getDownloadURL() }); } catch (e) { rej(e); }
      });
    }))).then(evidence => ({ evidence, skipped }));
  }

  function districts(prov) { return LOCATIONS.districts.filter(d => !prov || d.prov === prov); }
  function localities(dcod) { return LOCATIONS.localities.filter(l => l.dcod === dcod); }
  const provinces = () => [...new Set(LOCATIONS.districts.map(d => d.prov))];

  // Quadro de resultados: média de utentes por infra-estrutura concluída (222 000 ≈ 10 distritos × 22 000; 560 000 = 80 × 7 000)
  const UTENTES_REF = { infra: 22000, subproject: 7000 };
  return { UTENTES_REF, TYPES, COMPONENTS, SUBS, compOf, subsFor, subOfType, PROC_STEPS, W_PROC, W_IMPL, num, procPct, implPct, globalPct, status, WORKS_KIND, OP_STAGE, FORUM_STAGE, SIC_KEYS, JOB_KEYS, WORKER_KEYS, MATRIX_CELLS, MATRIX_BLOCKS, MATRIX_KEYS, matrixKeysOf, matrixSums, matrixError, applyMatrix, JOB_SRC, unitOf, grantStats, normalize, sumKey, list, newId, save, approve, reject, remove, diff, formSource, isApprover, isApproved, pick, uploadFiles, districts, localities, provinces, MAX_FILE };
})();
