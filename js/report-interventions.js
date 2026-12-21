/* ============================================================
   Relatório de Intervenções (página relatorios.html)
   - Quadro-resumo + ficha com tabelas para cada intervenção
   - Só dados APROVADOS. PDF com tabelas (jsPDF + autoTable).
   ============================================================ */
const RI = (() => {
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = v => (v == null || v === '' || isNaN(Number(v))) ? '—' : Number(v).toLocaleString('pt-PT', { useGrouping: 'always' });
  const money = v => (v == null || v === '') ? '—' : 'US$ ' + Number(v).toLocaleString('pt-PT', { useGrouping: 'always' });
  const dt = s => { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; };
  const T = IV.TYPES;
  const STATUS = { new: 'Não iniciada', ready: 'Pronta a iniciar', proc: 'Em aquisição', impl: 'Em implementação', done: 'Concluída', suspended: 'Suspensa', cancelled: 'Cancelada' };
  let all = [], users = [], loaded = false, current = [];
  const F = { type: '', prov: '', dist: '', status: '', resp: '' };

  // Beneficiários únicos (deduplicados) por distrito: documento participation/unicos {d: {código: n}}
  async function renderUnicos() {
    let saved = {};
    try { const s = await db.collection('participation').doc('unicos').get(); if (s.exists) saved = (s.data() || {}).d || {}; } catch (e) { console.error(e); }
    const dists = IV.districts().filter(d => all.some(r => r.district_code === d.cod));
    const upd = () => { const t = [...document.querySelectorAll('#ri-unicos-body input')].reduce((a, i) => a + (Number(i.value) || 0), 0); $('ri-unicos-total').textContent = 'Total deduplicado: ' + t.toLocaleString('pt-PT', { useGrouping: 'always' }); };
    $('ri-unicos-body').innerHTML = dists.length ? `<div class="filters-grid">${dists.map(d => `<div class="field" style="margin:0;"><label>${esc(d.name)} <span class="pl">(${esc(d.prov)})</span></label><input type="number" min="0" data-cod="${esc(d.cod)}" value="${esc(saved[d.cod] ?? '')}"></div>`).join('')}</div>` : '<p class="pl">Sem intervenções aprovadas.</p>';
    document.querySelectorAll('#ri-unicos-body input').forEach(i => i.oninput = upd); upd();
    $('ri-unicos-save').onclick = async () => {
      const d = {}; document.querySelectorAll('#ri-unicos-body input').forEach(i => { if (i.value !== '' && Number(i.value) >= 0) d[i.dataset.cod] = Number(i.value); });
      try { await db.collection('participation').doc('unicos').set({ d, updated_at: new Date().toISOString() }, { merge: false }); alert('Beneficiários únicos guardados.'); } catch (e) { console.error(e); alert('Erro ao guardar: ' + e.message); }
    };
  }

  async function init() {
    if (loaded) return; loaded = true;
    try { all = (await IV.list()).filter(IV.isApproved); } catch (e) { console.error(e); alert('Não foi possível carregar as intervenções: ' + e.message); }
    try { users = await ME.listAdminUsers(); } catch (e) { users = []; }
    all.sort((a, b) => (a.province || '').localeCompare(b.province || '', 'pt') || (a.district || '').localeCompare(b.district || '', 'pt') || (a.name || '').localeCompare(b.name || '', 'pt'));
    const opt = (arr, blank) => `<option value="">${blank}</option>` + arr.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    $('ri-type').innerHTML = opt(Object.entries(T).map(([k, v]) => [k, v.label]), 'Todos');
    $('ri-prov').innerHTML = opt(IV.provinces().map(p => [p, p]), 'Todas');
    $('ri-status').innerHTML = opt(Object.entries(STATUS), 'Todos');
    const respIds = [...new Set(all.map(r => r.responsible_uid).filter(Boolean))];
    $('ri-resp').innerHTML = opt(respIds.map(id => [id, (all.find(r => r.responsible_uid === id) || {}).responsible_name || id]), 'Todos');
    fillDist();
    await renderUnicos();
    $('ri-prov').onchange = e => { F.prov = e.target.value; F.dist = ''; fillDist(); };
    $('ri-dist').onchange = e => { F.dist = e.target.value; };
    $('ri-type').onchange = e => { F.type = e.target.value; };
    $('ri-status').onchange = e => { F.status = e.target.value; };
    $('ri-resp').onchange = e => { F.resp = e.target.value; };
    $('ri-apply').onclick = render;
    $('ri-clear').onclick = () => { Object.keys(F).forEach(k => F[k] = ''); ['ri-type', 'ri-prov', 'ri-status', 'ri-resp'].forEach(id => $(id).value = ''); fillDist(); render(); };
    $('ri-pdf').onclick = pdf;
    render();
  }
  function fillDist() {
    $('ri-dist').innerHTML = '<option value="">Todos</option>' + IV.districts(F.prov).map(d => `<option value="${esc(d.cod)}">${esc(d.name)}${F.prov ? '' : ' (' + esc(d.prov) + ')'}</option>`).join('');
    $('ri-dist').value = F.dist;
  }
  const filtered = () => all.filter(r => (!F.type || r.type === F.type) && (!F.prov || r.province === F.prov) && (!F.dist || r.district_code === F.dist) && (!F.status || IV.status(r)[0] === F.status) && (!F.resp || r.responsible_uid === F.resp));
  const avg = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : 0;
  const sum = (a, k) => a.reduce((s, r) => s + (IV.num(r[k]) || 0), 0);
  const place = r => [r.province, r.district, r.locality, r.site].filter(Boolean).join(' › ') || '—';
  const pct = v => v == null ? 'n/a' : v + '%';
  const execLabel = r => (T[r.type] || {}).mode === 'physical' ? pct(IV.implPct(r)) : `${fmt(r.achieved_qty)} de ${fmt(r.target_qty)} ${(T[r.type] || {}).unit || ''} (${IV.implPct(r)}%)`;

  // ---- dados partilhados entre ecrã e PDF ----
  function summary(list) {
    const act = list.filter(r => r.flag !== 'cancelled');
    const bAct = act.filter(r => !(T[r.type] || {}).forum), reached = sum(bAct, 'benef_reached'), target = sum(bAct, 'benef_target'), women = sum(bAct, 'women');
    const tiles = [['Intervenções', act.length], ['Concluídas', act.filter(r => IV.status(r)[0] === 'done').length], ['Progresso médio global', avg(act.map(IV.globalPct)) + '%'], ['Beneficiários alcançados', fmt(reached)], ['Mulheres', reached ? Math.round(women / reached * 100) + '%' : '—'], ['Custo executado', money(sum(act, 'cost_spent'))]];
    const grp = (keyFn, labelFn) => { const m = {}; act.forEach(r => { const k = keyFn(r) || '—'; (m[k] = m[k] || []).push(r); }); return Object.entries(m).sort((a, b) => b[1].length - a[1].length).map(([k, rs]) => ({ label: labelFn(k, rs[0]), rs })); };
    const row = ({ label, rs }) => { const pp = rs.map(IV.procPct).filter(x => x != null); return [label, rs.length, rs.filter(r => IV.status(r)[0] === 'done').length, pp.length ? avg(pp) + '%' : 'n/a', avg(rs.map(IV.implPct)) + '%', avg(rs.map(IV.globalPct)) + '%', fmt(sum(rs, 'benef_reached'))];
    };
    return { extras: extrasData(act), tiles, byType: grp(r => r.type, k => (T[k] || { label: k }).label).map(row), byDist: grp(r => r.district_code, (k, r) => r ? `${r.district} (${r.province})` : k).map(row) };
  }
  const usd = v => 'US$ ' + Number(v || 0).toLocaleString('pt-PT', { useGrouping: 'always' });
  function extrasData(act) {
    const out = [], sk = (l, k) => IV.sumKey(l, k);
    const works = act.filter(r => (T[r.type] || {}).works);
    if (works.length) {
      const n = type => works.filter(r => r.type === type).length;
      out.push(['Obras', ['Tipo', 'Total'], [
        ['Sub-projectos comunitários', n('subproject')],
        ['Infra-estruturas públicas', n('infra')]]]);
      const sp = works.filter(r => r.type === 'subproject');
      if (sp.length) out.push(['Sub-projectos por fase', Object.values(IV.OP_STAGE).concat(['Sem fase']), [Object.keys(IV.OP_STAGE).map(k => sp.filter(r => r.op_stage === k).length).concat([sp.filter(r => !r.op_stage).length])]]);
    }
    const gr = act.filter(r => (T[r.type] || {}).grants);
    if (gr.length) {
      const all = gr.flatMap(r => r.grants || []), g = IV.grantStats({ grants: all });
      out.push(['Subvenções a PME: recursos por grupo', ['Grupo', 'Subvenções', 'Montante', '% do total'], [['Todas as PME', g.n, usd(g.total), g.total ? '100%' : '—'], ['PME de mulheres', all.filter(x => x.women).length, usd(g.women), g.pw + '%'], ['PME de jovens', all.filter(x => x.youth).length, usd(g.youth), g.py + '%'], ['PME de pessoas com deficiência', all.filter(x => x.pwd).length, usd(g.pwd), g.pd + '%']]]);
    }
    const yt = act.filter(r => (T[r.type] || {}).sic);
    if (yt.length) out.push(['Formação de jovens (SIC)', IV.SIC_KEYS.map(k => k[1]).concat(['Jovens apoiados']), [IV.SIC_KEYS.map(k => fmt(sk(yt, k[0]))).concat([fmt(sk(yt, 'achieved_qty'))])]]);
    const jb = act.filter(r => (T[r.type] || {}).jobs);
    if (jb.some(r => IV.JOB_KEYS.some(k => IV.num(r[k[0]]) != null))) {
      const S = k => sk(jb, k);
      out.push(['Empregos criados ou melhorados', ['Duração', 'Total', 'Mulheres', 'Homens', 'Jovens'], [['Curto prazo', fmt(S('jobs_short')), fmt(S('jobs_short_w')), fmt(S('jobs_short_m')), fmt(S('jobs_short_y'))], ['Médio/longo prazo', fmt(S('jobs_long')), fmt(S('jobs_long_w')), fmt(S('jobs_long_m')), fmt(S('jobs_long_y'))], ['Total', fmt(S('jobs_short') + S('jobs_long')), fmt(S('jobs_short_w') + S('jobs_long_w')), fmt(S('jobs_short_m') + S('jobs_long_m')), fmt(S('jobs_short_y') + S('jobs_long_y'))]]]);
    }
    const fr = act.filter(r => (T[r.type] || {}).forum);
    if (fr.length) out.push(['Plataformas de diálogo (Componente 1)', ['Plataforma', 'Nº', 'Operacionais', 'Reuniões (meta)', 'Reuniões realizadas', 'Participantes'], Object.keys(T).filter(k => T[k].forum).map(k => fr.filter(r => r.type === k)).filter(g => g.length).map(g => [T[g[0].type].label, g.length, g.filter(r => r.forum_stage === 'operational').length, fmt(sk(g, 'target_qty')), fmt(sk(g, 'achieved_qty')), fmt(sk(g, 'benef_reached'))])]);
    const ct = act.filter(r => r.type === 'cash');
    if (ct.length) out.push(['Transferências monetárias', ['Beneficiários (indivíduos; cada um representa um agregado familiar)', 'Meta', 'Alcançado'], [['Total', fmt(sk(ct, 'benef_target')), fmt(sk(ct, 'benef_reached'))], ['Mulheres', '—', fmt(sk(ct, 'women'))], ['Homens', '—', fmt(sk(ct, 'men'))], ['Jovens', '—', fmt(sk(ct, 'youth'))]]]);
    return out;
  }
  const SUM_HEAD = ['Nº', 'Concluídas', 'Aquisição', 'Implementação', 'Global', 'Beneficiários'];
  const overview = list => list.map(r => [r.name, (T[r.type] || {}).label || r.type, [r.district, r.locality].filter(Boolean).join(' / ') || '—', pct(IV.procPct(r)), pct(IV.implPct(r)), pct(IV.globalPct(r)), fmt(r.benef_reached), IV.status(r)[1]]);
  const OV_HEAD = ['Intervenção', 'Tipo', 'Distrito / localidade', 'Aquisição', 'Implementação', 'Global', 'Benef.', 'Estado'];

  function ficha(r) {
    const t = T[r.type] || {}, p = IV.procPct(r), im = IV.implPct(r), g = IV.globalPct(r);
    const ident = [['Tipo', t.label || r.type], ['Componente', r.component], ['Subcomponente', (IV.subsFor(r.component).find(s => s[0] === r.subcomponent) || [])[1] || r.subcomponent || '—'], ['Responsável pela aprovação', r.responsible_name], ['Parceiro / implementador', r.partner], ['Província', r.province], ['Distrito', r.district], ['Localidade', r.locality], ['Comunidade / local', r.site], ['Descrição', r.description], ['Início', dt(r.start_date)], ['Fim previsto', dt(r.end_date)], ['Custo previsto', money(r.cost_planned)], ['Custo executado', money(r.cost_spent) + (IV.num(r.cost_planned) ? ` (${Math.round((IV.num(r.cost_spent) || 0) / IV.num(r.cost_planned) * 100)}%)` : '')]].filter(x => x[1] && x[1] !== '—' || ['Início', 'Fim previsto'].includes(x[0])).map(x => [x[0], x[1] || '—']);
    const prog = [['Aquisição', pct(p)], ['Implementação', execLabel(r)], ['Progresso global', g + '%'], ['Estado', IV.status(r)[1]]];
    const tg = IV.num(r.benef_target), re = IV.num(r.benef_reached);
    const ben = [[fmt(r.benef_target), fmt(r.benef_reached), tg ? Math.round((re || 0) / tg * 100) + '%' : '—', fmt(r.women), fmt(r.men), fmt(r.youth)]];
    const steps = r.proc_applies ? IV.PROC_STEPS.map(([k, l]) => { const v = (r.proc_steps || {})[k]; return [l, v ? 'Concluída' : 'Pendente', v && v !== true ? dt(v) : '—']; }) : null;
    const hist = (r.updates || []).slice(-10).reverse().map(u => [dt(u.at), u.proposed_by || '—', u.by || '—', u.proc_pct == null ? 'n/a' : u.proc_pct + '%', t.mode === 'physical' ? (u.phys_pct == null ? '—' : u.phys_pct + '%') : fmt(u.achieved_qty), fmt(u.benef_reached), (u.global_pct == null ? '—' : u.global_pct + '%')]);
    const ev = (r.evidence || []).map(e => [e.name, e.url]);
    const extra = [];
    if (r.op_stage) extra.push(['Fase do sub-projecto', IV.OP_STAGE[r.op_stage] || r.op_stage]);
    if (r.forum_stage) extra.push(['Estado de operacionalização', IV.FORUM_STAGE[r.forum_stage] || r.forum_stage]);
    if (r.type === 'cash') extra.push(['Beneficiários da transferência', 'Indivíduos (cada um representa um agregado familiar)']);
    ident.splice(2, 0, ...extra);
    const grants = t.grants ? (() => { const g = IV.grantStats(r); return { sum: [['Todas as PME', g.n, usd(g.total), g.total ? '100%' : '—'], ['PME de mulheres', (r.grants || []).filter(x => x.women).length, usd(g.women), g.pw + '%'], ['PME de jovens', (r.grants || []).filter(x => x.youth).length, usd(g.youth), g.py + '%'], ['PME de pessoas com deficiência', (r.grants || []).filter(x => x.pwd).length, usd(g.pwd), g.pd + '%']], list: (r.grants || []).map(x => [x.ref || '—', usd(x.amount), x.women ? 'Sim' : '—', x.youth ? 'Sim' : '—', x.pwd ? 'Sim' : '—', dt(x.date)]) }; })() : null;
    const sic = t.sic ? [IV.SIC_KEYS.map(([k]) => fmt(r[k]))] : null;
    const jobs = (t.jobs && IV.JOB_KEYS.some(([k]) => IV.num(r[k]) != null)) ? [['Curto prazo', fmt(r.jobs_short), fmt(r.jobs_short_w), fmt(r.jobs_short_m), fmt(r.jobs_short_y)], ['Médio/longo prazo', fmt(r.jobs_long), fmt(r.jobs_long_w), fmt(r.jobs_long_m), fmt(r.jobs_long_y)]] : null;
    const benLabel = t.forum ? 'Participantes' : 'Beneficiários';
    return { benLabel, ident, prog, ben, steps, hist, ev, g, grants, sic, jobs };
  }
  const GSUM_HEAD = ['Grupo', 'Subvenções', 'Montante', '% do total'], GLIST_HEAD = ['Referência da PME', 'Montante', 'Mulheres', 'Jovens', 'Pessoas c/ def.', 'Data'];
  const JOB_HEAD = ['Duração', 'Total', 'Mulheres', 'Homens', 'Jovens'];
  const BEN_HEAD = ['Meta', 'Alcançados', '% da meta', 'Mulheres', 'Homens', 'Jovens'];
  const STEP_HEAD = ['Etapa de aquisição', 'Estado', 'Data'];
  const HIST_HEAD = ['Data', 'Proposto por', 'Aprovado por', 'Aquisição', 'Execução', 'Benef.', 'Global'];

  // ---- ecrã ----
  const tbl = (head, rows, cls = '') => `<div class="ri-wrap"><table class="ri-table ${cls}"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="ri-muted">Sem dados.</td></tr>`}</tbody></table></div>`;
  const kv = rows => `<div class="ri-wrap"><table class="ri-table ri-kv"><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div>`;
  function render() {
    current = filtered();
    const s = summary(current);
    $('ri-tiles').innerHTML = s.tiles.map(([l, n]) => `<div class="stat-tile"><div class="n" style="font-size:1.5rem">${esc(n)}</div><div class="label">${esc(l)}</div></div>`).join('');
    $('ri-tables').innerHTML = `<h3>Por tipo de intervenção</h3>${tbl(['Tipo', ...SUM_HEAD], s.byType)}<h3>Por distrito</h3>${tbl(['Distrito', ...SUM_HEAD], s.byDist)}<h3>Quadro-resumo das intervenções (${current.length})</h3>${tbl(OV_HEAD, overview(current))}${s.extras.map(([t, h, b]) => `<h3>${esc(t)}</h3>${tbl(h, b.map(r => r.map(String)))}`).join('')}`;
    $('ri-fichas').innerHTML = current.length ? `<h2 style="margin:28px 0 6px">Fichas por intervenção</h2>` + current.map((r, i) => {
      const f = ficha(r);
      return `<article class="ri-ficha"><h3>${i + 1}. ${esc(r.name)} <span class="ri-st">${esc(IV.status(r)[1])} · ${f.g}%</span></h3>
        <h4>Identificação</h4>${kv(f.ident)}<h4>Progresso</h4>${kv(f.prog)}<h4>${f.benLabel}</h4>${tbl(BEN_HEAD, f.ben)}
        ${f.steps ? `<h4>Etapas de aquisição</h4>${tbl(STEP_HEAD, f.steps)}` : ''}
        ${f.grants ? `<h4>Subvenções concedidas</h4>${tbl(GSUM_HEAD, f.grants.sum.map(r => r.map(String)))}${f.grants.list.length ? tbl(GLIST_HEAD, f.grants.list) : ''}` : ''}
        ${f.sic ? `<h4>Formação no SIC</h4>${tbl(IV.SIC_KEYS.map(k => k[1]), f.sic)}` : ''}
        ${f.jobs ? `<h4>Empregos criados ou melhorados</h4>${tbl(JOB_HEAD, f.jobs)}` : ''}
        <h4>Histórico de progresso aprovado</h4>${tbl(HIST_HEAD, f.hist)}
        ${f.ev.length ? `<h4>Evidências</h4><ul class="ri-ev">${f.ev.map(([n, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a></li>`).join('')}</ul>` : ''}</article>`;
    }).join('') : '<p class="ri-muted">Nenhuma intervenção aprovada com estes filtros.</p>';
  }

  // ---- PDF ----
  async function pdf() {
    const btn = $('ri-pdf'); btn.disabled = true; const old = btn.textContent; btn.textContent = 'A gerar PDF…';
    try {
      if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('Biblioteca de PDF não carregada.');
      const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
      if (typeof doc.autoTable !== 'function') throw new Error('Extensão de tabelas do PDF não carregada.');
      const PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight(), M = 40, RED = [157, 33, 43];
      let y = 40;
      try { const lw = 80; doc.addImage(ADIN_LOGO_BASE64, 'JPEG', M, y, lw, lw * (361 / 500)); } catch (e) { }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...RED); doc.text('Relatório de Intervenções', PW - M, y + 18, { align: 'right' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(60, 60, 60);
      doc.text('Projecto Empregos, Coesão Social e Resiliência Comunitária no Norte de Moçambique — Fase I (P514199)', PW - M, y + 33, { align: 'right' });
      doc.text('ADIN · Gerado em ' + new Date().toLocaleDateString('pt-PT') + ' · apenas valores aprovados', PW - M, y + 46, { align: 'right' });
      y += 70;
      const fl = [];
      if (F.type) fl.push('Tipo: ' + (T[F.type] || {}).label); if (F.prov) fl.push('Província: ' + F.prov); if (F.dist) { const d = LOCATIONS.districts.find(x => x.cod === F.dist); fl.push('Distrito: ' + (d ? d.name : F.dist)); } if (F.status) fl.push('Estado: ' + STATUS[F.status]); if (F.resp) fl.push('Responsável: ' + ((all.find(r => r.responsible_uid === F.resp) || {}).responsible_name || ''));
      doc.setFontSize(9); doc.text('Filtros: ' + (fl.join(' · ') || 'nenhum (todas as intervenções aprovadas)'), M, y); y += 14;
      const s = summary(current);
      const base = { theme: 'grid', styles: { font: 'helvetica', fontSize: 8, cellPadding: 3.5, lineColor: [227, 214, 210], lineWidth: 0.5, textColor: [24, 36, 48], overflow: 'linebreak' }, headStyles: { fillColor: RED, textColor: 255, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [250, 248, 243] }, margin: { left: M, right: M, bottom: 40 } };
      const title = (txt, size = 12) => { if (y > PH - 120) { doc.addPage(); y = 40; } doc.setFont('helvetica', 'bold'); doc.setFontSize(size); doc.setTextColor(...RED); doc.text(txt, M, y); y += 8; };
      const run = opts => { doc.autoTable({ ...base, startY: y, ...opts }); y = doc.lastAutoTable.finalY + 14; };
      title('Resumo');
      run({ body: [s.tiles.slice(0, 3).map(t => t[0] + ': ' + t[1]), s.tiles.slice(3).map(t => t[0] + ': ' + t[1])], styles: { ...base.styles, fontStyle: 'bold' } });
      title('Por tipo de intervenção'); run({ head: [['Tipo', ...SUM_HEAD]], body: s.byType });
      title('Por distrito'); run({ head: [['Distrito', ...SUM_HEAD]], body: s.byDist });
      title('Quadro-resumo das intervenções (' + current.length + ')');
      run({ head: [OV_HEAD], body: overview(current), columnStyles: { 0: { cellWidth: 120 } } });
      s.extras.forEach(([t, h, b]) => { title(t); run({ head: [h], body: b.map(r => r.map(String)) }); });
      current.forEach((r, i) => {
        const f = ficha(r);
        doc.addPage(); y = 40;
        doc.setFillColor(...RED); doc.rect(M, y - 14, PW - 2 * M, 26, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(255, 255, 255);
        const head = doc.splitTextToSize(`${i + 1}. ${r.name}`, PW - 2 * M - 120);
        doc.text(head[0] + (head.length > 1 ? '…' : ''), M + 8, y + 3);
        doc.setFontSize(9); doc.text(`${IV.status(r)[1]} · ${f.g}%`, PW - M - 8, y + 3, { align: 'right' });
        y += 24;
        const sub = txt => { if (y > PH - 100) { doc.addPage(); y = 40; } doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...RED); doc.text(txt, M, y); y += 5; };
        const kvOpts = { columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold', fillColor: [245, 227, 226] } }, alternateRowStyles: {} };
        sub('Identificação'); run({ body: f.ident, ...kvOpts });
        sub('Progresso'); run({ body: f.prog, ...kvOpts });
        sub(f.benLabel); run({ head: [BEN_HEAD], body: f.ben });
        if (f.steps) { sub('Etapas de aquisição'); run({ head: [STEP_HEAD], body: f.steps }); }
        if (f.grants) { sub('Subvenções concedidas'); run({ head: [GSUM_HEAD], body: f.grants.sum.map(r => r.map(String)) }); if (f.grants.list.length) run({ head: [GLIST_HEAD], body: f.grants.list }); }
        if (f.sic) { sub('Formação no SIC'); run({ head: [IV.SIC_KEYS.map(k => k[1])], body: f.sic }); }
        if (f.jobs) { sub('Empregos criados ou melhorados'); run({ head: [JOB_HEAD], body: f.jobs }); }
        sub('Histórico de progresso aprovado'); run({ head: [HIST_HEAD], body: f.hist.length ? f.hist : [['—', '—', '—', '—', '—', '—', '—']] });
        if (f.ev.length) { sub('Evidências'); run({ head: [['Ficheiro']], body: f.ev.map(e => [e[0]]) }); }
      });
      const n = doc.getNumberOfPages();
      for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120, 120, 120); doc.text(`GORS - MOZCOMMUNITY · Relatório de Intervenções · Página ${p} de ${n}`, PW / 2, PH - 20, { align: 'center' }); }
      doc.save('relatorio-intervencoes-' + new Date().toISOString().slice(0, 10) + '.pdf');
    } catch (e) { console.error(e); alert('Não foi possível gerar o PDF: ' + e.message); }
    btn.disabled = false; btn.textContent = old;
  }
  return { init, render };
})();
