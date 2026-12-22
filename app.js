{
'use strict';
const K_DADOS = 'bloom-chamadas-dados-v1', K_CODIGO = 'bloom-chamadas-codigo-v1', K_ESTADO = 'bloom-chamadas-estado-v1', K_FILTRO = 'bloom-chamadas-filtro-v1';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { aviso('Não consegui gravar no telemóvel: faz uma cópia de segurança em Mais.'); } };
const fmtTel = t => t.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
const hoje = () => { const d = new Date(); return d.toLocaleDateString('pt-PT') + ' ' + d.toLocaleTimeString('pt-PT', {hour: '2-digit', minute: '2-digit'}); };

let EMP = [], POR_ID = {}, versao = '';
let est = ler(K_ESTADO, {s: {}});          // s[id] = {e: 'int'|'desc'|'sem', nota, motivo, t, tent}
let filtro = ler(K_FILTRO, {tipo: '', dist: '', q: ''});
let tab = 'ligar', ultimo = null, toastT = 0;

// ---------- desencriptar (PBKDF2 + AES-GCM)
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function abrirCofre(enc, codigo) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(codigo.trim()), 'PBKDF2', false, ['deriveKey']);
  const chave = await crypto.subtle.deriveKey({name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iter, hash: 'SHA-256'},
    base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const txt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64(enc.iv)}, chave, b64(enc.ct));
  return JSON.parse(new TextDecoder().decode(txt));
}

async function arrancar() {
  let enc = null;
  try { const r = await fetch('dados.enc.json', {cache: 'no-cache'}); if (r.ok) enc = await r.json(); } catch (e) {}
  const guard = ler(K_DADOS, null), codigo = ler(K_CODIGO, '');
  if (enc && guard && guard.v === enc.v) return iniciar(guard);
  if (enc && codigo) { try { const d = await abrirCofre(enc, codigo); gravar(K_DADOS, d); return iniciar(d); } catch (e) {} }
  if (!enc && guard) return iniciar(guard);         // sem rede: usa o que já está no telemóvel
  if (!enc) { mostrarEntrada('Não consegui carregar a lista. Liga a internet e volta a abrir.'); return; }
  mostrarEntrada('');
  $('abrir').onclick = async () => {
    $('erro').textContent = 'A abrir…';
    try { const d = await abrirCofre(enc, $('codigo').value.trim()); gravar(K_DADOS, d); gravar(K_CODIGO, $('codigo').value.trim()); $('entrada').hidden = true; iniciar(d); }
    catch (e) { $('erro').textContent = 'Código errado. Confirma e tenta outra vez.'; }
  };
  $('codigo').addEventListener('keydown', e => { if (e.key === 'Enter') $('abrir').click(); });
}
function mostrarEntrada(msg) { $('entrada').hidden = false; $('app').hidden = true; $('erro').textContent = msg; }

function iniciar(d) {
  EMP = d.empresas; versao = d.v; POR_ID = Object.fromEntries(EMP.map(x => [x.id, x]));
  $('entrada').hidden = true; $('app').hidden = false;
  document.querySelectorAll('nav button').forEach(b => b.onclick = () => { tab = b.dataset.tab; desenhar(); scrollTo(0, 0); });
  $('btnMais').onclick = folhaMais;
  $('toastAnular').onclick = anular;
  $('fundo').addEventListener('click', e => { if (e.target.id === 'fundo') fecharFolha(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') fecharFolha(); });
  const h = location.hash.slice(1); if (['ligar', 'depois', 'interessados', 'semresposta', 'descartados'].includes(h)) tab = h;
  desenhar();
}

// ---------- listas
const estadoDe = id => est.s[id]?.e || '';
const filtradas = lista => lista.filter(x =>
  (!filtro.tipo || x.tipo_negocio === filtro.tipo) && (!filtro.dist || x.distrito === filtro.dist) &&
  (!filtro.q || (x.negocio + ' ' + x.cidade + ' ' + x.concelho + ' ' + x.nome_legal).toLowerCase().includes(filtro.q.toLowerCase())));
const porLigar = () => filtradas(EMP.filter(x => !estadoDe(x.id)));
const deEstado = e => EMP.filter(x => estadoDe(x.id) === e).sort((a, b) => (est.s[b.id].ts || 0) - (est.s[a.id].ts || 0));

function contadores() {
  const n = {'': 0, int: 0, desc: 0, sem: 0, dep: 0};
  EMP.forEach(x => n[estadoDe(x.id)]++);
  $('nLigar').textContent = n['']; $('nInt').textContent = n.int; $('nSem').textContent = n.sem; $('nDesc').textContent = n.desc; $('nDep').textContent = n.dep;
  $('contTopo').textContent = `${EMP.length - n['']} de ${EMP.length} feitas`;
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab));
  return n;
}

function desenhar() {
  const n = contadores();
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', '#' + tab);
  const v = $('vista');
  if (tab === 'ligar') v.innerHTML = vistaLigar(n);
  if (tab === 'interessados') v.innerHTML = vistaInteressados();
  if (tab === 'semresposta') v.innerHTML = vistaSem();
  if (tab === 'depois') v.innerHTML = vistaDepois();
  if (tab === 'descartados') v.innerHTML = vistaDesc();
  ligarEventos();
}

function opcoes(campo, atual, rotulo) {
  const c = {}; EMP.forEach(x => { if (x[campo]) c[x[campo]] = (c[x[campo]] || 0) + 1; });
  return `<option value="">${rotulo}</option>` + Object.entries(c).sort((a, b) => b[1] - a[1])
    .map(([k, q]) => `<option value="${esc(k)}"${k === atual ? ' selected' : ''}>${esc(k)} (${q})</option>`).join('');
}

function cartao(x, grande) {
  const s = est.s[x.id] || {};
  const links = [['Maps', x.google_maps], ['Instagram', x.instagram], ['Facebook', x.facebook], ['Outro link', x.outro_link]]
    .filter(l => l[1]).map(l => `<a href="${esc(l[1])}" target="_blank" rel="noopener">${l[0]}</a>`).join('');
  const aval = x.avaliacoes ? `${x.rating ? String(x.rating).replace('.', ',') + ' ★ · ' : ''}${x.avaliacoes} avaliações no Google` : 'Sem avaliações no Google';
  return `<article class="card${grande ? ' prox' : ''}">
    <span class="etq">${esc(x.tipo_negocio)}</span><span class="etq nivel">Nível ${esc(x.nivel)}</span>${s.tent ? `<span class="etq">${s.tent}× sem resposta</span>` : ''}
    <h2 class="nome">${esc(x.negocio)}</h2>
    <p class="loc">${[...new Set([x.cidade, x.concelho, x.distrito].filter(Boolean))].map(esc).join(' · ')}</p>
    <p class="aval">${aval}</p>
    <p class="porque">${esc(x.porque_e_bom_alvo)}</p>
    ${x.avisos ? `<p class="aviso">${esc(x.avisos)}</p>` : ''}
    <p class="morada">${esc(x.morada)}<br>Empresa: ${esc(x.nome_legal)} · NIF ${esc(x.nif)}</p>
    ${s.e === 'dep' ? `<div class="notadep"><label class="resumo" for="d_${esc(x.id)}">Ligar noutra altura (${esc(s.t)})</label><textarea id="d_${esc(x.id)}" data-nota="${esc(x.id)}" placeholder="Quando e com quem falar">${esc(s.nota || '')}</textarea></div>` : ''}
    ${links ? `<div class="links">${links}</div>` : ''}
    <a class="ligar" href="tel:+351${esc(x.telefone)}" data-ligou="${esc(x.id)}">Ligar ${fmtTel(esc(x.telefone))}</a>
    <div class="res">
      <button class="b-sim" data-int="${esc(x.id)}">Interessou</button>
      <button class="b-nao" data-desc="${esc(x.id)}">Não interessou</button>
      <button class="b-nat" data-sem="${esc(x.id)}">Não atendeu</button>
      <button class="b-dep" data-dep="${esc(x.id)}">Ligar noutra altura</button>
    </div>
  </article>`;
}

function vistaLigar(n) {
  const l = porLigar(), feitas = EMP.length - n[''];
  const pct = EMP.length ? Math.round(feitas / EMP.length * 100) : 0;
  let h = `<div class="filtros">
      <select id="fTipo" aria-label="Tipo de negócio">${opcoes('tipo_negocio', filtro.tipo, 'Todos os tipos')}</select>
      <select id="fDist" aria-label="Distrito">${opcoes('distrito', filtro.dist, 'Todos os distritos')}</select>
      <input id="fQ" type="search" placeholder="Procurar nome ou cidade" value="${esc(filtro.q)}" aria-label="Procurar">
    </div>
    <p class="resumo">${feitas} de ${EMP.length} empresas já tratadas (${pct}%)</p><div class="prog"><i style="width:${pct}%"></i></div>`;
  if (!l.length) return h + `<p class="vazio">${n[''] ? 'Nenhuma empresa com estes filtros.' : 'Ligaste para todas. Vê os Interessados e os Sem resposta.'}</p>`;
  h += cartao(l[0], true);
  if (l.length > 1) {
    h += `<p class="seccao">A seguir (${l.length - 1})</p>`;
    h += l.slice(1, 60).map(x => `<div class="mini"><div class="t"><b>${esc(x.negocio)}</b><span>${esc(x.tipo_negocio)} · ${esc(x.cidade)}</span></div><button data-abrir="${esc(x.id)}">Ver</button></div>`).join('');
    if (l.length > 60) h += `<p class="resumo">… e mais ${l.length - 60}. Usa os filtros para escolher outras.</p>`;
  }
  return h;
}

function vistaInteressados() {
  const l = deEstado('int');
  if (!l.length) return '<p class="vazio">Ainda não há interessados. Quando carregares em "Interessou", a empresa aparece aqui com a tua nota.</p>';
  return `<div class="topo"><button id="partilhar">Partilhar lista</button><button id="csv">Descarregar CSV</button></div>` +
    l.map(x => { const s = est.s[x.id];
      return `<article class="card"><span class="etq">${esc(x.tipo_negocio)}</span>
        <h2 class="nome">${esc(x.negocio)}</h2>
        <p class="loc">${esc(x.cidade)} · ${esc(x.distrito)} · ${fmtTel(esc(x.telefone))}</p>
        <label class="resumo" for="n_${esc(x.id)}">Nota (${esc(s.t)})</label>
        <textarea id="n_${esc(x.id)}" data-nota="${esc(x.id)}">${esc(s.nota)}</textarea>
        <div class="acoes"><a href="tel:+351${esc(x.telefone)}">Ligar</a><a href="${esc(x.google_maps)}" target="_blank" rel="noopener">Maps</a>
        ${x.instagram ? `<a href="${esc(x.instagram)}" target="_blank" rel="noopener">Instagram</a>` : ''}
        <button data-repor="${esc(x.id)}">Voltar à lista</button></div></article>`; }).join('');
}

function vistaSem() {
  const l = deEstado('sem');
  if (!l.length) return '<p class="vazio">Ninguém por voltar a ligar. Quem não atender aparece aqui.</p>';
  return `<p class="resumo">Empresas que não atenderam. Volta a ligar noutra hora do dia.</p>` + l.map(x => cartao(x, false)).join('');
}

function vistaDepois() {
  const l = deEstado('dep');
  if (!l.length) return '<p class="vazio">Nada marcado para depois. Quando carregares em "Ligar noutra altura", a empresa aparece aqui com a tua nota.</p>';
  return `<p class="resumo">Empresas para voltar a ligar. Podes mudar a nota quando quiseres.</p>` + l.map(x => cartao(x, false)).join('');
}

function vistaDesc() {
  const l = deEstado('desc');
  if (!l.length) return '<p class="vazio">Sem descartadas.</p>';
  return l.map(x => { const s = est.s[x.id];
    return `<div class="mini"><div class="t"><b>${esc(x.negocio)}</b><span>${esc(s.motivo || 'Não interessou')}${s.nota ? ' · ' + esc(s.nota) : ''} · ${esc(s.t)}</span></div><button data-repor="${esc(x.id)}">Repor</button></div>`; }).join('');
}

function ligarEventos() {
  const v = $('vista');
  const f = () => { gravar(K_FILTRO, filtro); desenhar(); };
  if ($('fTipo')) { $('fTipo').onchange = e => { filtro.tipo = e.target.value; f(); }; $('fDist').onchange = e => { filtro.dist = e.target.value; f(); };
    let t; $('fQ').oninput = e => { clearTimeout(t); t = setTimeout(() => { filtro.q = e.target.value; gravar(K_FILTRO, filtro); const p = e.target.selectionStart; desenhar(); $('fQ').focus(); $('fQ').setSelectionRange(p, p); }, 300); }; }
  v.querySelectorAll('[data-int]').forEach(b => b.onclick = () => folhaInteressou(b.dataset.int));
  v.querySelectorAll('[data-desc]').forEach(b => b.onclick = () => folhaDescartar(b.dataset.desc));
  v.querySelectorAll('[data-sem]').forEach(b => b.onclick = () => naoAtendeu(b.dataset.sem));
  v.querySelectorAll('[data-dep]').forEach(b => b.onclick = () => folhaDepois(b.dataset.dep));
  v.querySelectorAll('[data-repor]').forEach(b => b.onclick = () => { const s = est.s[b.dataset.repor]; mudar(b.dataset.repor, null, 'Voltou à lista'); });
  v.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => { const x = POR_ID[b.dataset.abrir]; abrirFolha(cartao(x, true) + '<button class="b-nat" style="width:100%" id="fechar">Fechar</button>'); $('fechar').onclick = fecharFolha; ligarFolha(); });
  v.querySelectorAll('[data-nota]').forEach(t => t.oninput = () => { est.s[t.dataset.nota].nota = t.value; gravar(K_ESTADO, est); });
  if ($('partilhar')) { $('partilhar').onclick = partilhar; $('csv').onclick = descarregarCSV; }
}
function ligarFolha() {
  const f = $('folha');
  f.querySelectorAll('[data-int]').forEach(b => b.onclick = () => folhaInteressou(b.dataset.int));
  f.querySelectorAll('[data-desc]').forEach(b => b.onclick = () => folhaDescartar(b.dataset.desc));
  f.querySelectorAll('[data-sem]').forEach(b => b.onclick = () => { fecharFolha(); naoAtendeu(b.dataset.sem); });
  f.querySelectorAll('[data-dep]').forEach(b => b.onclick = () => folhaDepois(b.dataset.dep));
}

// ---------- mudar de estado (com anular)
function mudar(id, novo, msg) {
  ultimo = {id, antes: est.s[id] ? {...est.s[id]} : null};
  if (novo === null) delete est.s[id];
  else est.s[id] = {...(est.s[id] || {}), ...novo, t: hoje(), ts: Date.now()};
  gravar(K_ESTADO, est); desenhar();
  $('toastTxt').textContent = `${POR_ID[id].negocio}: ${msg}`; $('toast').classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 6000);
}
function anular() {
  if (!ultimo) return;
  if (ultimo.antes) est.s[ultimo.id] = ultimo.antes; else delete est.s[ultimo.id];
  gravar(K_ESTADO, est); ultimo = null; $('toast').classList.remove('on'); desenhar();
}
const MAX_TENT = 4;
function naoAtendeu(id) {
  const s = est.s[id] || {}, t = (s.tent || 0) + 1;
  if (t >= MAX_TENT) mudar(id, {e: 'desc', tent: t, motivo: `Não atendeu ${t} vezes`, nota: s.nota || ''}, `Não atendeu ${t} vezes: passou para Descartados`);
  else mudar(id, {e: 'sem', tent: t}, `Sem resposta (${t} de ${MAX_TENT}). À ${MAX_TENT}.ª sai da lista`);
}
function aviso(msg) { $('toastTxt').textContent = msg; $('toastAnular').hidden = true; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => { $('toast').classList.remove('on'); $('toastAnular').hidden = false; }, 5000); }

// ---------- folhas
function abrirFolha(html) { $('folha').innerHTML = html; $('fundo').classList.add('aberto'); }
function fecharFolha() { $('fundo').classList.remove('aberto'); }

function folhaDepois(id) {
  const x = POR_ID[id], s = est.s[id] || {};
  abrirFolha(`<h2 id="folhaTitulo">Ligar noutra altura: ${esc(x.negocio)}</h2><p>Escreve quando ligar e com quem falar (opcional). A empresa vai para "Ligar depois".</p>
    <label for="notaDep">Nota</label><textarea id="notaDep" placeholder="Ex.: ligar quinta depois das 15h, falar com o dono">${esc(s.e === 'dep' ? s.nota || '' : '')}</textarea>
    <div class="linha2"><button class="canc" id="cancelar">Cancelar</button><button class="ok" id="guardar">Guardar para depois</button></div>`);
  $('notaDep').focus();
  $('cancelar').onclick = fecharFolha;
  $('guardar').onclick = () => { fecharFolha(); mudar(id, {e: 'dep', nota: $('notaDep').value.trim()}, 'fica em Ligar depois'); };
}

function folhaInteressou(id) {
  const x = POR_ID[id];
  abrirFolha(`<h2 id="folhaTitulo">Interessou: ${esc(x.negocio)}</h2><p>Escreve o que ficou combinado. A empresa vai para os Interessados.</p>
    <label for="nota">Nota</label><textarea id="nota" placeholder="Ex.: falar com a dona, quer ver uma demo, ligar terça às 15h"></textarea>
    <p id="notaErro" class="resumo" role="alert"></p>
    <div class="linha2"><button class="canc" id="cancelar">Cancelar</button><button class="ok" id="guardar">Guardar nos Interessados</button></div>`);
  $('nota').focus();
  $('cancelar').onclick = fecharFolha;
  $('guardar').onclick = () => { const n = $('nota').value.trim(); if (!n) { $('notaErro').textContent = 'Escreve uma nota curta antes de guardar.'; $('nota').focus(); return; }
    fecharFolha(); mudar(id, {e: 'int', nota: n}, 'guardada nos Interessados'); };
}
const MOTIVOS = ['Não quer site', 'Já tem site', 'Sem orçamento', 'Pediu para não ligar', 'Número errado', 'Fechou', 'Outro'];
function folhaDescartar(id) {
  const x = POR_ID[id]; let motivo = 'Não quer site';
  abrirFolha(`<h2 id="folhaTitulo">Não interessou: ${esc(x.negocio)}</h2><p>Escolhe o motivo. Sai da lista e fica em Descartados.</p>
    <div class="chips">${MOTIVOS.map((m, i) => `<button aria-pressed="${i === 0}" data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    <label for="notaD">Nota (opcional)</label><textarea id="notaD" style="min-height:80px"></textarea>
    <div class="linha2"><button class="canc" id="cancelar">Cancelar</button><button class="ok" id="guardar">Descartar</button></div>`);
  $('folha').querySelectorAll('[data-m]').forEach(b => b.onclick = () => { motivo = b.dataset.m; $('folha').querySelectorAll('[data-m]').forEach(c => c.setAttribute('aria-pressed', c === b)); });
  $('cancelar').onclick = fecharFolha;
  $('guardar').onclick = () => { fecharFolha(); mudar(id, {e: 'desc', motivo, nota: $('notaD').value.trim()}, 'descartada'); };
}

function folhaMais() {
  abrirFolha(`<h2 id="folhaTitulo">Mais</h2>
    <p>As tuas notas e escolhas ficam guardadas só neste telemóvel. Faz uma cópia de segurança de vez em quando.</p>
    <div class="acoes"><button id="backup">Descarregar cópia de segurança</button>
    <label class="acoes" style="margin:0"><span class="resumo" style="margin:0">Repor uma cópia:</span><input type="file" id="importar" accept=".json,application/json" style="min-height:44px"></label></div>
    <p class="resumo" style="margin-top:14px">Lista de ${EMP.length} empresas, versão ${esc(versao)}. Todas são sociedades sem site no Google Maps e que não estão na base de WhatsApp. Se houver dúvida sobre o site, aparece um aviso no cartão.</p>
    <p class="resumo">Em cada chamada: diz que és da Bloom Sites. Se a pessoa pedir para não voltar a ligar, escolhe "Pediu para não ligar".</p>
    <div class="linha2"><button class="canc" id="apagar">Apagar tudo</button><button class="ok" id="fechar">Fechar</button></div>`);
  $('fechar').onclick = fecharFolha;
  $('backup').onclick = () => baixar(`bloom-chamadas-copia-${new Date().toLocaleDateString('pt-PT').replace(/\//g, '-')}.json`, JSON.stringify(est), 'application/json');
  $('importar').onchange = async e => { try { const d = JSON.parse(await e.target.files[0].text()); if (!d.s) throw 0; est = d; gravar(K_ESTADO, est); fecharFolha(); desenhar(); aviso('Cópia reposta.'); } catch (x) { aviso('Esse ficheiro não é uma cópia desta app.'); } };
  $('apagar').onclick = () => { $('apagar').textContent = 'Carrega outra vez para apagar'; $('apagar').onclick = () => { est = {s: {}}; gravar(K_ESTADO, est); fecharFolha(); desenhar(); aviso('Apagado.'); }; };
}

// ---------- exportar interessados
function baixar(nome, txt, tipo) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], {type: tipo})); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
function textoInteressados() {
  return deEstado('int').map(x => `${x.negocio} (${x.tipo_negocio}, ${x.cidade})\nTel: ${fmtTel(x.telefone)} · ${x.google_maps}\nNota: ${est.s[x.id].nota}\n`).join('\n');
}
async function partilhar() {
  const t = textoInteressados();
  try { if (navigator.share) { await navigator.share({title: 'Interessados Bloom', text: t}); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(t); aviso('Lista copiada.'); } catch (e) { aviso('Não deu para partilhar: usa o Descarregar CSV.'); }
}
function descarregarCSV() {
  const c = ['negocio', 'tipo_negocio', 'cidade', 'distrito', 'telefone', 'google_maps', 'nome_legal', 'nif'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const linhas = [c.concat(['nota', 'data']).join(';')].concat(deEstado('int').map(x => c.map(k => q(x[k])).concat([q(est.s[x.id].nota), q(est.s[x.id].t)]).join(';')));
  baixar('interessados-bloom.csv', '\ufeff' + linhas.join('\n'), 'text/csv');
}

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
arrancar();
}
