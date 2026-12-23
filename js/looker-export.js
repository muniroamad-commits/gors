/* Exportação para Looker Studio (página Relatórios → Relatório de intervenções). Usa IV (interventions.js). */
// Exportação plana para Google Sheets / Looker Studio: só intervenções aprovadas, sem dados pessoais.
// Transferências, subvenções, formação e VBG não levam local fino nem coordenadas (protecção dos beneficiários).
// empregos criados/melhorados (só tipos com empregos); soma curto + longo prazo
function jobsCols(r, t) {
  if (!t.jobs) return ['', '', '', '', ''];
  const n = k => IV.num(r[k]) || 0, any = IV.JOB_KEYS.some(k => IV.num(r[k[0]]) != null);
  if (!any) return ['', '', '', '', ''];
  return [n('jobs_short'), n('jobs_long'), n('jobs_short') + n('jobs_long'), n('jobs_short_w') + n('jobs_long_w'), n('jobs_short_y') + n('jobs_long_y')];
}
async function exportLooker() {
  const T = IV.TYPES, all = (await IV.list()).filter(IV.isApproved);
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  // Tabela única para o Looker: linhas "Intervenção" + linhas "Perfil" dos beneficiários.
  const head = ['id', 'intervencao', 'tipo', 'componente', 'subcomponente', 'provincia', 'distrito', 'localidade', 'latitude', 'longitude', 'lat_lng', 'estado', 'aquisicao_pct', 'implementacao_pct', 'global_pct', 'unidade_meta', 'meta', 'alcancado', 'beneficiarios_meta', 'beneficiarios_alcancados', 'mulheres', 'homens', 'jovens', 'custo_previsto_usd', 'custo_executado_usd', 'inicio', 'fim', 'estado_excepcional', 'empregos_curto_prazo', 'empregos_longo_prazo', 'empregos_total', 'empregos_mulheres', 'empregos_jovens', 'utentes_infra',
    'registo', 'perfil', 'grupo', 'pessoas', 'sexo', 'idade', 'deficiencia'];
  const NI = 1; // colunas antes de perfil (só 'registo')
  const body = all.map(r => {
    const t = T[r.type] || {}, fine = !t.sensitive && r.type !== 'cash' && r.type !== 'grants' && r.type !== 'youth';
    const sub = (IV.subsFor(r.component).find(s => s[0] === r.subcomponent) || [])[1] || '';
    const hasGps = t.gps && IV.num(r.lat) != null && IV.num(r.lng) != null;
    return [r.id || '', r.name, t.label, (r.component || '').split(' — ')[0], sub, r.province, r.district, fine ? r.locality : '', hasGps ? IV.num(r.lat) : '', hasGps ? IV.num(r.lng) : '', hasGps ? IV.num(r.lat) + ',' + IV.num(r.lng) : '', IV.status(r)[1], IV.procPct(r) ?? '', IV.implPct(r), IV.globalPct(r), t.mode === 'physical' ? '%' : (t.unit || ''), t.mode === 'physical' ? 100 : r.target_qty, t.mode === 'physical' ? r.phys_pct : r.achieved_qty, r.benef_target, r.benef_reached, r.women, r.men, r.youth, r.cost_planned, r.cost_spent, r.start_date, r.end_date, r.flag === 'suspended' ? 'Suspensa' : r.flag === 'cancelled' ? 'Cancelada' : '', ...jobsCols(r, t), t.works && IV.status(r)[0] === 'done' ? (IV.num(r.benef_users) ?? '') : '',
      'Intervenção', ...Array(NI - 1).fill(''), '', '', '', '', '', ''];
  });
  // Perfil dos beneficiários (formato longo: uma linha por grupo; só agregados por intervenção, localização ao nível do distrito)
  const perfil = [];
  all.forEach(r => {
    const t = T[r.type] || {};
    const sub = (IV.subsFor(r.component).find(x => x[0] === r.subcomponent) || [])[1] || '';
    const reached = IV.num(r.benef_reached), n = v => IV.num(v);
    const add = (dim, g, v, x) => { if (v != null && v >= 0) { const b = Array(34).fill(''); b[0] = r.id || ''; b[1] = r.name; b[2] = t.label; b[3] = (r.component || '').split(' — ')[0]; b[4] = sub; b[5] = r.province; b[6] = r.district; b[11] = IV.status(r)[1]; perfil.push([...b, 'Perfil', ...Array(NI - 1).fill(''), dim, g, v, ...(x || ['', '', ''])]); } };
    // Perfil por intervenção em dimensões próprias (não somam ao total de beneficiários): participantes, trabalhadores e empregos
    const dimsOf = (pre, tot, w, m, y, d) => { if (tot == null) return; if (w != null) add(pre + ' — Género', 'Feminino', w); if (m != null) add(pre + ' — Género', 'Masculino', m); if (y != null) { add(pre + ' — Faixa etária', 'Jovens (15–24)', y); add(pre + ' — Faixa etária', '25+', Math.max(0, tot - y)); } if (d != null) { add(pre + ' — Deficiência', 'Com deficiência', d); add(pre + ' — Deficiência', 'Sem deficiência', Math.max(0, tot - d)); } };
    if (t.forum) dimsOf('Participantes', reached, n(r.women), n(r.men), n(r.youth), n(r.pwd));
    if (t.grants) dimsOf('Trabalhadores', n(r.wk_total), n(r.wk_women), n(r.wk_men), n(r.wk_youth), n(r.wk_pwd));
    if (t.jobs) { const J = k => (n(r['jobs_short' + k]) == null && n(r['jobs_long' + k]) == null) ? null : (n(r['jobs_short' + k]) || 0) + (n(r['jobs_long' + k]) || 0); dimsOf('Empregos', J(''), J('_w'), J('_m'), J('_y'), J('_p')); }
    // Registo cruzado género × idade × deficiência (colunas sexo, idade, deficiencia): permite filtrar em conjunto, p. ex. homens jovens com deficiência
    const cross = (dim, getCell) => IV.MATRIX_CELLS.forEach(([c]) => { const tot = getCell(c, ''), pd = getCell(c, '_p'); if (tot == null && pd == null) return; const sx = c[0] === 'w' ? 'Mulheres' : 'Homens', id = c[1] === 'y' ? 'Jovens (15–24)' : '25+', T0 = tot || 0, P0 = Math.min(pd || 0, T0); add(dim, sx + ' · ' + id + ' · Com deficiência', P0, [sx, id, 'Com deficiência']); add(dim, sx + ' · ' + id + ' · Sem deficiência', T0 - P0, [sx, id, 'Sem deficiência']); });
    const mxOn = pre => IV.matrixSums(r, pre) != null;
    if (mxOn('bx')) cross('Cruzamento — ' + (t.forum ? 'Participantes' : 'Beneficiários'), (c, q) => n(r['bx_' + c + q]));
    // Utentes / residentes das infra-estruturas (só concluídas, como o indicador de utentes): género e idade estimados; deficiência não se estima
    if (t.works && IV.status(r)[0] === 'done' && mxOn('ut')) IV.MATRIX_CELLS.forEach(([c]) => { const v = n(r['ut_' + c]); if (v != null) add('Cruzamento — Utentes', (c[0] === 'w' ? 'Mulheres' : 'Homens') + ' · ' + (c[1] === 'y' ? 'Jovens (15–24)' : '25+'), v, [c[0] === 'w' ? 'Mulheres' : 'Homens', c[1] === 'y' ? 'Jovens (15–24)' : '25+', 'Sem informação']); });
    if (t.grants && mxOn('wk')) cross('Cruzamento — Trabalhadores', (c, q) => n(r['wk_' + c + q]));
    if (t.jobs && (mxOn('jobs_short') || mxOn('jobs_long'))) cross('Cruzamento — Empregos', (c, q) => { const a = n(r['jobs_short_' + c + q]), b2 = n(r['jobs_long_' + c + q]); return a == null && b2 == null ? null : (a || 0) + (b2 || 0); });
    if (t.forum) return;
    add('Género', 'Feminino', n(r.women)); add('Género', 'Masculino', n(r.men));
    add('Faixa etária', 'Jovens', n(r.youth)); if (reached != null && n(r.youth) != null) add('Faixa etária', 'Adultos', Math.max(0, reached - n(r.youth)));
    add('Estatuto', 'Anfitrião', n(r.st_host)); add('Estatuto', 'Deslocado', n(r.st_disp)); add('Estatuto', 'Retornado', n(r.st_ret));
    // Subvenções a PME: valor (US$) concedido, total e por grupo (mulheres; jovens; pessoas com deficiência; jovens ou PcD sem contar duas vezes)
    if (t.grants && (r.grants || []).length) {
      const g = IV.grantStats(r), yp = (r.grants || []).filter(x => x.youth || x.pwd).reduce((a, x) => a + (IV.num(x.amount) || 0), 0), D = 'Subvenções (US$)';
      add(D, 'Total', g.total); add(D, 'Mulheres', g.women); add(D, 'Jovens', g.youth); add(D, 'Pessoas com deficiência', g.pwd); add(D, 'Jovens ou pessoas com deficiência', yp);
    }
    if (r.type === 'cash') { add('Membros dos agregados', 'Pessoas (total)', n(r.hh_people)); add('Membros dos agregados', 'Feminino', n(r.hh_women)); add('Membros dos agregados', 'Masculino', n(r.hh_men)); add('Membros dos agregados', 'Jovens', n(r.hh_youth)); add('Membros dos agregados', 'Deslocados', n(r.hh_disp)); add('Membros dos agregados', 'Com deficiência', n(r.hh_pwd)); }
    // Aquisições (só intervenções com aquisição): estado e etapas concluídas (1 = feita, 0 = por fazer)
    if (r.proc_applies) {
      const st = r.proc_steps || {}, pp = IV.procPct(r), A = 'Aquisição — estado', E = 'Aquisição — etapas';
      add(A, pp >= 100 ? 'Concluída' : pp > 0 ? 'Em curso' : 'Não iniciada', 1);
      IV.PROC_STEPS.forEach(([k, l]) => add(E, l, st[k] ? 1 : 0));
    }
    add('Deficiência', 'Com deficiência', n(r.pwd)); if (reached != null && n(r.pwd) != null) add('Deficiência', 'Sem deficiência', Math.max(0, reached - n(r.pwd)));
  });
  // Beneficiários únicos (deduplicados) por distrito: não é a soma das intervenções (uma pessoa pode ter várias).
  try {
    const s = await db.collection('participation').doc('unicos').get(), d = s.exists ? (s.data().d || {}) : {};
    Object.entries(d).forEach(([cod, v]) => { const dd = IV.districts().find(x => x.cod === cod); if (!dd || v == null) return; const b = Array(34).fill(''); b[1] = 'Beneficiários únicos — ' + dd.name; b[2] = 'Beneficiários únicos'; b[5] = dd.prov; b[6] = dd.name; perfil.push([...b, 'Perfil', 'Beneficiários únicos', 'Deduplicado', v, '', '', '']); });
  } catch (e) { console.error(e); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + [head, ...body, ...perfil].map(x => x.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = 'gors-looker.csv'; a.click();
}
