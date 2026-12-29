// ===== AUTO-UPDATE Decupagem Rapida (Andre: "quero que atualize sozinho, sempre") =====
// Botao ATUALIZAR + checagem automatica ao abrir o painel.
// Fluxo: busca manifesto JSON (versao.json) numa URL HTTPS -> compara versao ->
// baixa o zip da versao nova -> confere sha256 (se vier no manifesto) ->
// extrai, valida que e este painel, faz backup e copia por cima da propria
// pasta da extensao -> recarrega host.jsx e o painel. SEM instalar zip na mao.
//
// LIMITE RETO: precisa de um lugar publico HTTPS pra hospedar versao.json + zip
// (ex.: GitHub Releases). Sem URL configurada, o painel avisa e nao finge.
// A URL fica salva em %APPDATA%\DecupagemRapida\update-config.json (sobrevive
// as atualizacoes) e pode ser colada no campo do painel uma unica vez.
var DR_VERSAO_FALLBACK = '1.3.4';
var DR_UPDATE_URL_PADRAO = 'https://raw.githubusercontent.com/andreoficial56-ui/decupagem-rapida/main/versao.json'; // servidor fixo GitHub, endereco embutido invisivel
var DR_EXT_PATH_OVERRIDE = null; // so p/ teste fora do Premiere
var drAtualizando = false;
var drAguardandoReinicio = false; // apos atualizar: obs fica na tela ate fechar/abrir o Premiere

function drNode(m){ try { return require(m); } catch(e){ return null; } }
function drExtPath(){
  if (DR_EXT_PATH_OVERRIDE) return DR_EXT_PATH_OVERRIDE;
  try {
    var p = cs.getExtensionPath() || '';
    return p.replace(/^file:\/\//,'').replace(/\\/g,'/');
  } catch(e){ return ''; }
}
function drVersaoAtual(){
  var fs = drNode('fs'), path = drNode('path');
  if (fs && path && drExtPath()){
    try {
      var v = JSON.parse(fs.readFileSync(path.join(drExtPath(),'version.json'),'utf8'));
      if (v && v.version) return String(v.version);
    } catch(e){}
  }
  return DR_VERSAO_FALLBACK;
}
function drConfigPath(){
  var os = drNode('os'), path = drNode('path');
  if (!os || !path) return '';
  var base = process.env.APPDATA || path.join(os.homedir(), '.config');
  return path.join(base, 'DecupagemRapida', 'update-config.json');
}
function drLerConfig(){
  var fs = drNode('fs'), cfg = { manifestUrl: DR_UPDATE_URL_PADRAO, auto: true };
  if (fs){
    try {
      var c = JSON.parse(fs.readFileSync(drConfigPath(),'utf8'));
      if (c.manifestUrl && c.manifestUrl.indexOf('muse.ai/files') < 0) cfg.manifestUrl = c.manifestUrl; // migracao: ignora endereco temporario antigo, usa o fixo
      if (typeof c.auto === 'boolean') cfg.auto = c.auto;
    } catch(e){}
  }
  return cfg;
}
function drSalvarConfig(cfg){
  var fs = drNode('fs'), path = drNode('path');
  if (!fs || !path) return false;
  try {
    fs.mkdirSync(path.dirname(drConfigPath()), { recursive: true });
    fs.writeFileSync(drConfigPath(), JSON.stringify(cfg, null, 2));
    return true;
  } catch(e){ return false; }
}
function drMostrarBotaoUpdate(nova){
  if (typeof document==='undefined') return;
  var b=document.getElementById('btnAtualizar');
  if(b){ b.style.display=''; b.textContent='ATUALIZAR p/ v'+nova; }
  var obs=document.getElementById('updateObs');
  if(obs){ obs.style.display=''; obs.textContent='Obs.: ao atualizar, feche e abra o Premiere novamente.'; }
}
function drEsconderUpdate(){
  if (typeof document==='undefined') return;
  var b=document.getElementById('btnAtualizar'); if(b) b.style.display='none';
  var bar=document.getElementById('updateBar'); if(bar) bar.style.display='none';
  var lbl=document.getElementById('updateBarLbl'); if(lbl) lbl.style.display='none';
  var obs=document.getElementById('updateObs'); if(obs && !drAguardandoReinicio) obs.style.display='none';
  var f=document.getElementById('updateFill'); if(f) f.style.width='0';
}
function drBarraUpdate(pct,txt){
  if (typeof document==='undefined') return;
  var bar=document.getElementById('updateBar'); if(bar) bar.style.display='';
  var lbl=document.getElementById('updateBarLbl');
  if(lbl){ lbl.style.display=''; lbl.textContent=txt||('Atualizando... '+pct+'%'); }
  var f=document.getElementById('updateFill'); if(f) f.style.width=Math.max(0,Math.min(100,pct))+'%';
}
function drStatusUpdate(t){ if (typeof console !== 'undefined') console.log('[update] ' + t); }
function drCompararVersao(a, b){ // >0 se a>b, <0 se a<b, 0 igual
  var pa = String(a).replace(/^v/,'').split('.'), pb = String(b).replace(/^v/,'').split('.');
  for (var i = 0; i < Math.max(pa.length, pb.length); i++){
    var na = parseInt(pa[i] || '0', 10) || 0, nb = parseInt(pb[i] || '0', 10) || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}
// GET seguindo redirect (GitHub Releases redireciona o download)
function drBaixar(url, destino, cb, redirects){
  redirects = redirects || 0;
  if (redirects > 5) return cb(new Error('redirect demais'));
  var lib = url.indexOf('https:') === 0 ? drNode('https') : drNode('http');
  var fs = drNode('fs');
  if (!lib || !fs) return cb(new Error('Node indisponivel no painel'));
  var req = lib.get(url, { headers: { 'User-Agent': 'DecupagemRapida-Update' } }, function(res){
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location){
      res.resume();
      var prox = res.headers.location;
      if (prox.indexOf('http') !== 0){
        var u = new URL(url); prox = u.origin + prox;
      }
      return drBaixar(prox, destino, cb, redirects + 1);
    }
    if (res.statusCode !== 200){ res.resume(); return cb(new Error('HTTP ' + res.statusCode)); }
    if (destino){ // baixa p/ arquivo
      var out = fs.createWriteStream(destino), total = parseInt(res.headers['content-length'] || '0', 10), got = 0;
      res.on('data', function(d){ got += d.length;
        if (total){ var pct=Math.round(got/total*100); drBarraUpdate(pct,'Atualizando... baixando '+pct+'%'); drStatusUpdate('Baixando atualizacao... ' + pct + '%'); } });
      res.pipe(out);
      out.on('finish', function(){ out.close(function(){ cb(null, destino); }); });
      out.on('error', cb);
    } else { // baixa p/ memoria (manifesto)
      var buf = '';
      res.setEncoding('utf8');
      res.on('data', function(d){ buf += d; });
      res.on('end', function(){ cb(null, buf); });
    }
  });
  req.on('error', cb);
  req.setTimeout(60000, function(){ req.destroy(new Error('timeout')); });
}
function drCopiarPasta(src, dst){
  var fs = drNode('fs'), path = drNode('path');
  fs.mkdirSync(dst, { recursive: true });
  fs.readdirSync(src).forEach(function(nome){
    var s = path.join(src, nome), d = path.join(dst, nome);
    if (fs.statSync(s).isDirectory()) drCopiarPasta(s, d);
    else fs.copyFileSync(s, d);
  });
}
function drAcharRaizExtensao(dir){ // pasta que contem CSXS/manifest.xml
  var fs = drNode('fs'), path = drNode('path');
  if (fs.existsSync(path.join(dir, 'CSXS', 'manifest.xml'))) return dir;
  var achado = null;
  fs.readdirSync(dir).forEach(function(nome){
    if (achado) return;
    var sub = path.join(dir, nome);
    try { if (fs.statSync(sub).isDirectory()) achado = drAcharRaizExtensao(sub); } catch(e){}
  });
  return achado;
}
// Extrator zip em Node puro (zlib): nao depende de PowerShell/politica do Windows
function drExtrairZipNode(zip, destino){
  var fs = drNode('fs'), path = drNode('path'), zlib = drNode('zlib');
  var buf = fs.readFileSync(zip);
  var eocd = -1;
  for (var i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65536; i--){
    if (buf.readUInt32LE(i) === 0x06054b50){ eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip invalido (sem EOCD)');
  var total = buf.readUInt16LE(eocd + 10), pos = buf.readUInt32LE(eocd + 16);
  for (var n = 0; n < total; n++){
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('zip invalido (central)');
    var metodo = buf.readUInt16LE(pos + 10);
    var tamComp = buf.readUInt32LE(pos + 20);
    var nomeLen = buf.readUInt16LE(pos + 28);
    var extraLen = buf.readUInt16LE(pos + 30);
    var comentLen = buf.readUInt16LE(pos + 32);
    var offsetLocal = buf.readUInt32LE(pos + 42);
    var nome = buf.toString('utf8', pos + 46, pos + 46 + nomeLen).replace(/\\/g,'/');
    pos += 46 + nomeLen + extraLen + comentLen;
    if (!nome || nome.slice(-1) === '/') continue;
    var alvo = path.normalize(path.join(destino, nome));
    if (alvo.indexOf(path.normalize(destino)) !== 0) throw new Error('zip com caminho perigoso: ' + nome);
    var lnomeLen = buf.readUInt16LE(offsetLocal + 26);
    var lextraLen = buf.readUInt16LE(offsetLocal + 28);
    var dadosIni = offsetLocal + 30 + lnomeLen + lextraLen;
    var dados = buf.slice(dadosIni, dadosIni + tamComp);
    var conteudo;
    if (metodo === 0) conteudo = dados;
    else if (metodo === 8) conteudo = zlib.inflateRawSync(dados);
    else throw new Error('zip metodo nao suportado: ' + metodo);
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, conteudo);
  }
}
function drExtrairZip(zip, destino, cb){
  var cp = drNode('child_process'), fs = drNode('fs');
  fs.mkdirSync(destino, { recursive: true });
  try { drExtrairZipNode(zip, destino); return cb(null); }
  catch(e){ /* tenta PowerShell/tar abaixo */ }
  var ps = "Expand-Archive -LiteralPath '" + zip.replace(/'/g,"''") +
           "' -DestinationPath '" + destino.replace(/'/g,"''") + "' -Force";
  cp.execFile('powershell', ['-NoProfile','-ExecutionPolicy','Bypass','-Command', ps],
    function(err){
      if (!err) return cb(null);
      cp.execFile('tar', ['-xf', zip, '-C', destino], function(err2){
        cb(err2 ? new Error('nao consegui extrair o zip') : null);
      });
    });
}
function drAplicarAtualizacao(zipPath, manifesto, cb){
  var fs = drNode('fs'), os = drNode('os'), path = drNode('path'), crypto = drNode('crypto');
  var ext = drExtPath();
  if (!ext) return cb(new Error('pasta da extensao nao encontrada'));
  if (manifesto.sha256 && crypto){
    var hash = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
    if (hash.toLowerCase() !== String(manifesto.sha256).toLowerCase())
      return cb(new Error('sha256 nao bate - download cancelado por seguranca'));
  }
  var staging = path.join(os.tmpdir(), 'decupagem-update-' + Date.now());
  drExtrairZip(zipPath, staging, function(err){
    if (err) return cb(err);
    try {
      var raiz = drAcharRaizExtensao(staging);
      if (!raiz) return cb(new Error('zip sem CSXS/manifest.xml - nao e o painel'));
      var manifestXml = fs.readFileSync(path.join(raiz,'CSXS','manifest.xml'),'utf8');
      if (manifestXml.indexOf('com.andre.decupagemrapida') < 0)
        return cb(new Error('zip de outra extensao - cancelado'));
      // backup da versao atual antes de sobrescrever
      var backup = path.join(os.tmpdir(),
        'decupagem-backup-' + drVersaoAtual() + '-' + Date.now());
      drCopiarPasta(ext, backup);
      drCopiarPasta(raiz, ext);
      // garante version.json novo mesmo se o zip nao trouxer
      if (!fs.existsSync(path.join(ext,'version.json')) ||
          drCompararVersao(JSON.parse(fs.readFileSync(path.join(ext,'version.json'),'utf8')).version,
                           manifesto.version) < 0){
        fs.writeFileSync(path.join(ext,'version.json'),
          JSON.stringify({ version: manifesto.version, nome: 'Decupagem Rapida' }, null, 2));
      }
      cb(null, backup);
    } catch(e){ cb(e); }
  });
}
function drRecarregarPainel(){
  // recarrega host.jsx novo e depois a interface
  try {
    var p = drExtPath();
    cs.evalScript('$.evalFile("' + p + '/jsx/host.jsx")', function(){
      setTimeout(function(){ if (typeof location !== 'undefined') location.reload(); }, 600);
    });
  } catch(e){ if (typeof location !== 'undefined') location.reload(); }
}
function verificarAtualizacao(manual){
  if (drAtualizando || drAguardandoReinicio) return;
  var cfg = drLerConfig();
  var atual = drVersaoAtual();
  if (!cfg.manifestUrl){
    drStatusUpdate('Sem endereco de atualizacao embutido. Versao atual: ' + atual);
    return;
  }
  if (typeof rodando !== 'undefined' && (rodando || cronoAtivo)){
    drStatusUpdate('Decupagem rodando - atualizacao espera terminar.');
    return;
  }
  drAtualizando = true;
  drStatusUpdate('Procurando versao nova... (atual: ' + atual + ')');
  drBaixar(cfg.manifestUrl+(cfg.manifestUrl.indexOf('?')<0?'?t=':'&t=')+Date.now(), null, function(err, texto){ // fura cache CDN do raw
    if (err){ drAtualizando = false;
      drStatusUpdate('Nao consegui buscar atualizacao: ' + err.message); return; }
    var man;
    try { man = JSON.parse(texto); } catch(e){ drAtualizando = false;
      drStatusUpdate('versao.json invalido no servidor.'); return; }
    // manifesto antigo aponta pro novo: se o servidor mandar manifestUrl,
    // salva como endereco da proxima checagem (config sobrevive ao update).
    // E persiste a URL atual sempre - nunca mais "URL apagada" pos-update.
    var proximaUrl = (man.manifestUrl && String(man.manifestUrl).indexOf('http')===0)
      ? String(man.manifestUrl) : cfg.manifestUrl;
    drSalvarConfig({manifestUrl: proximaUrl, auto: true});
    var nova = man.version || man.versao;
    var zipUrl = man.zipUrl || man.url || man.downloadUrl;
    if (!nova || !zipUrl){ drAtualizando = false;
      drStatusUpdate('versao.json sem version/zipUrl.'); return; }
    if (zipUrl.indexOf('http') !== 0){
      var u = new URL(cfg.manifestUrl);
      zipUrl = new URL(zipUrl, u).href;
    }
    if (drCompararVersao(nova, atual) <= 0){
      drAtualizando = false;
      drEsconderUpdate();
      drStatusUpdate('Ja esta na versao mais nova (' + atual + ').');
      return;
    }
    if (!manual){ // so mostra o botao; Andre aperta e atualiza (igual Creative Cloud)
      drAtualizando = false;
      drMostrarBotaoUpdate(nova);
      drStatusUpdate('Versao nova ' + nova + ' disponivel - toque ATUALIZAR la em cima.');
      return;
    }
    drBarraUpdate(2,'Atualizando p/ v' + nova + '...');
    var os = drNode('os'), path = drNode('path');
    var zipTmp = path.join(os.tmpdir(), 'decupagem-rapida-' + nova + '.zip');
    drStatusUpdate('Versao nova ' + nova + ' - baixando...');
    drBaixar(zipUrl, zipTmp, function(err2){
      if (err2){ drAtualizando = false; drEsconderUpdate();
        drStatusUpdate('Download falhou: ' + err2.message); return; }
      drBarraUpdate(92,'Atualizando... aplicando v' + nova); drStatusUpdate('Aplicando versao ' + nova + '...');
      drAplicarAtualizacao(zipTmp, { version: nova, sha256: man.sha256 }, function(err3){
        drAtualizando = false;
        if (err3){ drEsconderUpdate(); drStatusUpdate('Nao aplicou: ' + err3.message); return; }
        drSalvarConfig({manifestUrl: proximaUrl, auto: true});
        drAguardandoReinicio = true;
        var b=document.getElementById('btnAtualizar'); if(b) b.style.display='none';
        drBarraUpdate(100,'Atualizado p/ v' + nova + '! Feche e abra o Premiere novamente.');
        var obs=document.getElementById('updateObs');
        if(obs){ obs.style.display=''; obs.textContent='Obs.: feche e abra o Premiere novamente para usar a v' + nova + '.'; }
        drStatusUpdate('Atualizado p/ ' + nova + '! Feche e abra o Premiere novamente.');
      });
    });
  });
}
// Ao abrir: mostra versao e, se tiver URL, atualiza sozinho (sempre)
function drInitUpdate(){
  drEsconderUpdate();
  var v = document.getElementById('versaoAtual');
  if (v) v.textContent = 'v' + drVersaoAtual();
  var cfg = drLerConfig(); // endereco embutido, invisivel - sem campo na tela
  if (cfg.manifestUrl && cfg.auto)
    setTimeout(function(){ verificarAtualizacao(false); }, 1500);
  setInterval(function(){ verificarAtualizacao(false); }, 10*60*1000); // automacao: procura versao nova sozinho, botao so aparece se tiver
}
if (typeof document !== 'undefined' && document.getElementById('btnAtualizar')){
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', drInitUpdate);
  else drInitUpdate();
}
if (typeof module !== 'undefined') module.exports = {
  drCompararVersao: drCompararVersao, drVersaoAtual: drVersaoAtual,
  drAplicarAtualizacao: drAplicarAtualizacao, drBaixar: drBaixar,
  verificarAtualizacao: verificarAtualizacao,
  _setExtPath: function(p){ DR_EXT_PATH_OVERRIDE = p; }
};
