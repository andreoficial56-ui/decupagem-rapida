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
var DR_VERSAO_FALLBACK = '1.3.5';
var DR_UPDATE_URL_PADRAO = 'https://raw.githubusercontent.com/andreoficial56-ui/decupagem-rapida/main/versao.json'; // servidor fixo GitHub, endereco embutido invisivel
var DR_EXT_PATH_OVERRIDE = null; // so p/ teste fora do Premiere
var drAtualizando = false;
var drManualPendente = false; // clique durante checagem automatica: nao some, atualiza em seguida
var drAguardandoReinicio = false; // apos atualizar: obs fica na tela ate fechar/abrir o Premiere

function drNode(m){ try { return require(m); } catch(e){ return null; } }
function drExtPath(){
  if (DR_EXT_PATH_OVERRIDE) return DR_EXT_PATH_OVERRIDE;
  try {
    var p = cs.getExtensionPath() || '';
    p = p.replace(/^file:\/\//,'').replace(/\\/g,'/');
    try { p = decodeURIComponent(p); } catch(e){}
    p = p.replace(/^\/(?=[A-Za-z]:\/)/,''); // /C:/Users -> C:/Users (Windows)
    return p;
  } catch(e){ return ''; }
}
function drLogUpdate(t){
  try {
    var fs = drNode('fs'), os = drNode('os'), path = drNode('path');
    if (fs && os && path)
      fs.appendFileSync(path.join(os.tmpdir(),'decupagem-update.log'),
        new Date().toISOString() + ' v' + DR_VERSAO_FALLBACK + ' ' + t + '\n');
  } catch(e){}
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
  if(lbl){ lbl.style.display=''; lbl.style.color=''; lbl.textContent=txt||('Atualizando... '+pct+'%'); }
  var f=document.getElementById('updateFill'); if(f) f.style.width=Math.max(0,Math.min(100,pct))+'%';
}
function drStatusUpdate(t, visivel){
  if (typeof console !== 'undefined') console.log('[update] ' + t);
  drLogUpdate(t);
  if (visivel && typeof document !== 'undefined'){
    var lbl=document.getElementById('updateBarLbl');
    if(lbl){ lbl.style.display=''; lbl.style.color=''; lbl.textContent=t; }
    var bar=document.getElementById('updateBar'); if(bar) bar.style.display='';
  }
}
// Erro NUNCA silencioso: mostra na tela, loga e o botao volta p/ tentar de novo
function drErroUpdate(t, nova){
  drStatusUpdate(t);
  if (typeof document === 'undefined') return;
  var bar=document.getElementById('updateBar'); if(bar) bar.style.display='';
  var lbl=document.getElementById('updateBarLbl');
  if(lbl){ lbl.style.display=''; lbl.style.color='#ff6b6b'; lbl.textContent=t; }
  var f=document.getElementById('updateFill'); if(f) f.style.width='100%';
  if (nova){
    var b=document.getElementById('btnAtualizar');
    if(b){ b.style.display=''; b.textContent='TENTAR ATUALIZAR p/ v'+nova; }
  }
}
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
  var chamou = false;
  function fim(err, val){ if (!chamou){ chamou = true; cb(err, val); } }
  if (redirects > 5) return fim(new Error('redirect demais'));
  var lib = url.indexOf('https:') === 0 ? drNode('https') : drNode('http');
  var fs = drNode('fs');
  if (!lib || !fs) return fim(new Error('Node indisponivel no painel'));
  drLogUpdate('GET ' + url);
  var req = lib.get(url, { headers: { 'User-Agent': 'DecupagemRapida-Update' } }, function(res){
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location){
      res.resume();
      var prox = res.headers.location;
      if (prox.indexOf('http') !== 0){
        var u = new URL(url); prox = u.origin + prox;
      }
      chamou = true; // este cb passa p/ proxima perna do redirect
      return drBaixar(prox, destino, cb, redirects + 1);
    }
    if (res.statusCode !== 200){ res.resume(); return fim(new Error('HTTP ' + res.statusCode + ' em ' + url)); }
    if (destino){ // baixa p/ arquivo
      var out = fs.createWriteStream(destino), total = parseInt(res.headers['content-length'] || '0', 10), got = 0;
      res.on('data', function(d){ got += d.length;
        if (total){ var pct=Math.round(got/total*100); drBarraUpdate(Math.max(2,Math.min(90,pct)),'Atualizando... baixando '+pct+'%'); }
        else drBarraUpdate(50,'Atualizando... baixando ' + Math.round(got/1024) + ' KB'); });
      res.on('error', fim);
      res.pipe(out);
      out.on('finish', function(){ out.close(function(){
        drLogUpdate('baixado ' + got + ' bytes -> ' + destino);
        if (!got) return fim(new Error('download veio vazio'));
        fim(null, destino); }); });
      out.on('error', fim);
    } else { // baixa p/ memoria (manifesto)
      var buf = '';
      res.setEncoding('utf8');
      res.on('data', function(d){ buf += d; });
      res.on('end', function(){ fim(null, buf); });
      res.on('error', fim);
    }
  });
  req.on('error', fim);
  req.setTimeout(30000, function(){ req.destroy(new Error('timeout sem resposta de ' + url)); });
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
// Copia arquivo a arquivo com retry: arquivo em uso no Windows (Premiere/CEF
// segurando manifest/index/js) NAO aborta a atualizacao inteira nem some calado.
function drListarArquivos(src, base, out){
  var fs = drNode('fs'), path = drNode('path');
  out = out || [];
  fs.readdirSync(src).forEach(function(nome){
    var s = path.join(src, nome), rel = base ? base + '/' + nome : nome;
    if (fs.statSync(s).isDirectory()) drListarArquivos(s, rel, out);
    else out.push(rel);
  });
  return out;
}
function drCopiarComRetry(src, dst, cb){
  var fs = drNode('fs'), path = drNode('path');
  var arquivos = drListarArquivos(src).sort(function(a,b){
    // version.json e manifest por ultimo: so marca versao nova se o resto entrou
    var peso = function(x){ return x==='version.json' ? 2 : (x.indexOf('CSXS/')===0 ? 1 : 0); };
    return peso(a) - peso(b);
  });
  var falhas = [], i = 0;
  function proximo(){
    if (i >= arquivos.length) return cb(falhas);
    var rel = arquivos[i++];
    var s = path.join(src, rel), d = path.join(dst, rel), tent = 0;
    (function tentar(){
      try {
        fs.mkdirSync(path.dirname(d), { recursive: true });
        fs.copyFileSync(s, d);
        proximo();
      } catch(e){
        if (++tent < 5) return setTimeout(tentar, 400);
        drLogUpdate('copia falhou ' + rel + ': ' + (e.code||'') + ' ' + e.message);
        falhas.push(rel);
        proximo();
      }
    })();
  }
  proximo();
}
// Se arquivo critico ficou em uso: ajudante PowerShell solto espera o Premiere
// fechar (trava solta) e termina a copia sozinho, com log. Sem zip na mao.
function drAjudantePosFechar(raiz, ext, nova){
  var fs = drNode('fs'), os = drNode('os'), path = drNode('path'), cp = drNode('child_process');
  if (!fs || !cp || process.platform !== 'win32') return false;
  try {
    var ps1 = path.join(os.tmpdir(), 'decupagem-update-ajudante.ps1');
    var log = path.join(os.tmpdir(), 'decupagem-update.log');
    var esc = function(x){ return String(x).replace(/'/g, "''"); };
    fs.writeFileSync(ps1,
      "$raiz='" + esc(raiz) + "'; $ext='" + esc(ext) + "'; $log='" + esc(log) + "'\r\n" +
      "for($i=0;$i -lt 180;$i++){ try { Copy-Item -Path (Join-Path $raiz '*') -Destination $ext -Recurse -Force -ErrorAction Stop; " +
      "Add-Content $log ('ajudante aplicou v" + nova + " apos fechar Premiere'); break } catch { Start-Sleep -Seconds 5 } }\r\n");
    var filho = cp.spawn('powershell',
      ['-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File', ps1],
      { detached: true, stdio: 'ignore' });
    filho.unref();
    drLogUpdate('ajudante pos-fechar lancado p/ v' + nova);
    return true;
  } catch(e){ drLogUpdate('ajudante falhou: ' + e.message); return false; }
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
      // backup da versao atual antes de sobrescrever (falha de backup nao trava)
      var backup = path.join(os.tmpdir(),
        'decupagem-backup-' + drVersaoAtual() + '-' + Date.now());
      try { drCopiarPasta(ext, backup); } catch(e){ drLogUpdate('backup falhou: ' + e.message); }
      drCopiarComRetry(raiz, ext, function(falhas){
        var criticas = falhas.filter(function(f){ return f.indexOf('CSXS/') !== 0; });
        if (falhas.length) drLogUpdate('falhas copia: ' + falhas.join(', '));
        if (criticas.length){
          // arquivo em uso: ajudante termina ao fechar o Premiere
          if (drAjudantePosFechar(raiz, ext, manifesto.version))
            return cb(null, backup, 'pos-fechar');
          return cb(new Error('arquivos em uso (' + criticas.join(', ') +
            ') - feche o Premiere e tente de novo'));
        }
        // garante version.json novo mesmo se o zip nao trouxer
        try {
          if (!fs.existsSync(path.join(ext,'version.json')) ||
              drCompararVersao(JSON.parse(fs.readFileSync(path.join(ext,'version.json'),'utf8')).version,
                               manifesto.version) < 0){
            fs.writeFileSync(path.join(ext,'version.json'),
              JSON.stringify({ version: manifesto.version, nome: 'Decupagem Rapida' }, null, 2));
          }
        } catch(e){ return cb(e); }
        if (drCompararVersao(drVersaoAtual(), manifesto.version) < 0)
          return cb(new Error('copiou mas versao nao mudou (segue v' + drVersaoAtual() + ')'));
        cb(null, backup);
      });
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
  if (manual) drBarraUpdate(1,'Atualizando... procurando versao nova'); // clique responde NA HORA
  if (drAguardandoReinicio){
    if (manual) drStatusUpdate('Ja atualizou - feche e abra o Premiere novamente.', true);
    return;
  }
  if (drAtualizando){
    if (manual){ // clique durante checagem automatica nao some: fica pendente
      drManualPendente = true;
      drStatusUpdate('Ja estou procurando - atualizo em seguida...', true);
    }
    return;
  }
  var cfg = drLerConfig();
  var atual = drVersaoAtual();
  if (!cfg.manifestUrl){
    if (manual) drErroUpdate('Sem endereco de atualizacao. Versao atual: v' + atual);
    else drStatusUpdate('Sem endereco de atualizacao embutido. Versao atual: ' + atual);
    return;
  }
  // So a decupagem rodando bloqueia. cronoAtivo sozinho (leitura/cronometro
  // esquecido ligado) NAO pode travar o botao calado - era um dos gargalos.
  if (typeof rodando !== 'undefined' && rodando){
    if (manual) drErroUpdate('Decupagem rodando - espere terminar e aperte ATUALIZAR de novo.');
    else drStatusUpdate('Decupagem rodando - atualizacao espera terminar.');
    return;
  }
  drAtualizando = true;
  drStatusUpdate('Procurando versao nova... (atual: ' + atual + ', manual: ' + !!manual + ')');
  drBaixar(cfg.manifestUrl+(cfg.manifestUrl.indexOf('?')<0?'?t=':'&t=')+Date.now(), null, function(err, texto){ // fura cache CDN do raw
    if (err){ drAtualizando = false;
      if (manual || drManualPendente){ drManualPendente=false;
        drErroUpdate('Nao consegui buscar atualizacao: ' + err.message); }
      else drStatusUpdate('Nao consegui buscar atualizacao: ' + err.message);
      return; }
    var man;
    try { man = JSON.parse(texto); } catch(e){ drAtualizando = false;
      if (manual || drManualPendente){ drManualPendente=false;
        drErroUpdate('versao.json invalido no servidor.'); }
      else drStatusUpdate('versao.json invalido no servidor.');
      return; }
    var proximaUrl = (man.manifestUrl && String(man.manifestUrl).indexOf('http')===0)
      ? String(man.manifestUrl) : cfg.manifestUrl;
    drSalvarConfig({manifestUrl: proximaUrl, auto: true});
    var nova = man.version || man.versao;
    var zipUrl = man.zipUrl || man.url || man.downloadUrl;
    if (!nova || !zipUrl){ drAtualizando = false;
      if (manual || drManualPendente){ drManualPendente=false;
        drErroUpdate('versao.json sem version/zipUrl no servidor.'); }
      else drStatusUpdate('versao.json sem version/zipUrl.');
      return; }
    if (zipUrl.indexOf('http') !== 0){
      var u = new URL(cfg.manifestUrl);
      zipUrl = new URL(zipUrl, u).href;
    }
    drLogUpdate('manifesto v' + nova + ' zip ' + zipUrl + ' atual v' + atual);
    if (drCompararVersao(nova, atual) <= 0){
      drAtualizando = false;
      drEsconderUpdate();
      drStatusUpdate('Ja esta na versao mais nova (' + atual + ').');
      if (manual) drStatusUpdate('Ja esta na versao mais nova (v' + atual + ').', true);
      drManualPendente = false;
      return;
    }
    if (!manual && !drManualPendente){ // so mostra o botao; Andre aperta (Creative Cloud)
      drAtualizando = false;
      drMostrarBotaoUpdate(nova);
      drStatusUpdate('Versao nova ' + nova + ' disponivel - toque ATUALIZAR la em cima.');
      return;
    }
    drManualPendente = false;
    drBarraUpdate(2,'Atualizando p/ v' + nova + '... baixando');
    var os = drNode('os'), path = drNode('path');
    var zipTmp = path.join(os.tmpdir(), 'decupagem-rapida-' + nova + '.zip');
    drStatusUpdate('Versao nova ' + nova + ' - baixando...');
    var tentativas = 0;
    (function baixar(){
      drBaixar(zipUrl, zipTmp, function(err2){
        if (err2){
          if (++tentativas < 3){
            drBarraUpdate(5,'Download falhou, tentando de novo (' + tentativas + '/2)...');
            drLogUpdate('download tentativa ' + tentativas + ' falhou: ' + err2.message);
            return setTimeout(baixar, 1000);
          }
          drAtualizando = false;
          drErroUpdate('Download da v' + nova + ' falhou: ' + err2.message, nova);
          return;
        }
        drBarraUpdate(92,'Atualizando... aplicando v' + nova);
        drStatusUpdate('Aplicando versao ' + nova + '...');
        drAplicarAtualizacao(zipTmp, { version: nova, sha256: man.sha256 }, function(err3, backup, modo){
          drAtualizando = false;
          if (err3){ drErroUpdate('Nao aplicou a v' + nova + ': ' + err3.message, nova); return; }
          drSalvarConfig({manifestUrl: proximaUrl, auto: true});
          drAguardandoReinicio = true;
          var b=document.getElementById('btnAtualizar'); if(b) b.style.display='none';
          var msg = (modo === 'pos-fechar')
            ? 'Quase la: feche o Premiere que a v' + nova + ' termina de instalar sozinha, depois reabra.'
            : 'Atualizado p/ v' + nova + '! Feche e abra o Premiere novamente.';
          drBarraUpdate(100, msg);
          var obs=document.getElementById('updateObs');
          if(obs){ obs.style.display=''; obs.textContent='Obs.: feche e abra o Premiere novamente para usar a v' + nova + '.'; }
          drStatusUpdate(msg);
        });
      });
    })();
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
