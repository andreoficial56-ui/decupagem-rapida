
var cs=new CSInterface();
var ranges=[], idx=0, t0=0, rodando=false, LOTE=48, durAnterior=null;
var WORKERS=16, META=300, OBJ_LEITURA=30, faseLeitura=false, progFeitos=0, progTotal=0, progUnidade='arquivos', cronoAtivo=false;
// PAUSA (Andre 28/12): mesmo botao que inicia vira PAUSAR/CONTINUAR
var processoAtual=null, pausado=false, pausaInicio=0, retomarProcesso=null, processosVivos=[];
// v1.3.9 (Andre): DECUPAR habilitado SEMPRE, independente da leitura.
// leituraAtual guarda o ja-lido p/ decupar na hora sem esperar terminar.
var leituraAtual=null, decuparAoTerminar=false;
function atualizarBotoes(){
  var bl=$('btnLer'), bd=$('decupar'); if(!bl||!bd)return;
  bl.textContent=processoAtual==='leitura'?(pausado?'CONTINUAR LEITURA':'PAUSAR LEITURA'):'2 - LER COMPLETA FLASH (objetivo 30s)';
  bd.textContent=processoAtual==='decupagem'?(pausado?'CONTINUAR DECUPAGEM':'PAUSAR DECUPAGEM'):'3 - DECUPAR AGORA';
  bl.disabled=(processoAtual==='decupagem');
  bd.disabled=false; // DECUPAR sempre habilitado (Andre 29/12)
}
function alternarPausa(){
  if(!processoAtual)return;
  pausado=!pausado;
  if(pausado){pausaInicio=Date.now(); cronoAtivo=false;
    // mata ffmpeg em voo: arquivo volta p/ fila e refaz ao continuar
    processosVivos.slice().forEach(function(r){r.cancelado=true; try{r.p.kill();}catch(e){}});
    etapa('PAUSADO em '+progFeitos+'/'+progTotal+' - aperte CONTINUAR no mesmo botao');
  }else{if(pausaInicio&&t0)t0+=Date.now()-pausaInicio; pausaInicio=0; cronoAtivo=true;
    etapa('continuando '+processoAtual+'...'); atualizarCrono();
    if(retomarProcesso)retomarProcesso();}
  atualizarBotoes();
}
function $(id){return document.getElementById(id);}
function fmt(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+('0'+(s%60)).slice(-2);}
function etapa(t){$('etapa').textContent='Etapa: '+t;}
// Cronometro VISIVEL desde o clique: decorrido, regressiva da meta 5:00,
// restante estimado (ETA) e velocidade/min. Roda na leitura E no corte.
function iniciarCrono(total,unidade,leitura){
  t0=Date.now(); cronoAtivo=true; progFeitos=0; progTotal=total||0; progUnidade=unidade||'arquivos';
  faseLeitura=!!leitura; // LEI Andre: leitura em 30s, independente da quantidade
  atualizarCrono();
}
function pararCrono(){cronoAtivo=false; atualizarCrono();}
function atualizarCrono(){
  if(!t0)return;
  var seg=(Date.now()-t0)/1000, alvo=faseLeitura?OBJ_LEITURA:META, faltaMeta=alvo-seg;
  var c=$('contagem');
  if(faltaMeta>=0){c.textContent=fmt(faltaMeta); c.className='';
    $('metaLbl').textContent=faseLeitura?'OBJETIVO: leitura FLASH em 0:30':'faltam p/ meta de 5:00 (leitura + corte)';}
  else{c.textContent='+'+fmt(-faltaMeta); c.className='estourou';
    $('metaLbl').textContent=faseLeitura?'passou do objetivo de leitura 0:30':'passou da meta de 5:00';}
  $('tempo').textContent=fmt(seg);
  if(progTotal>0){
    $('contador').textContent=progFeitos+'/'+progTotal+' '+progUnidade;
    $('progresso').style.width=Math.round(progFeitos/progTotal*100)+'%';
    if(progFeitos>0&&seg>1){
      var porMin=progFeitos/seg*60;
      $('velocidade').textContent=(porMin>=10?Math.round(porMin):porMin.toFixed(1))+' '+progUnidade+'/min';
      var eta=seg/progFeitos*(progTotal-progFeitos);
      $('restante').textContent=progFeitos>=progTotal?'0:00':'~'+fmt(eta);
    }else{$('velocidade').textContent='medindo...'; $('restante').textContent='medindo...';}
  }
}
setInterval(function(){if(cronoAtivo)atualizarCrono();},250);
function lerSequencia(){
  etapa('lendo sequencia...');
  cs.evalScript('typeof drInfo',function(t){
    if(t!=='function'){ // host.jsx nao carregou: carrega na mao e tenta de novo
      var p=cs.getExtensionPath().replace(/\\/g,'/');
      cs.evalScript('$.evalFile("'+p+'/jsx/host.jsx")',function(){lerSequencia2();});
    } else lerSequencia2();
  });
}
function lerSequencia2(){
  cs.evalScript('drInfo()',function(r){
    try{var d=JSON.parse(r);
      if(d.erro){etapa(d.erro);return;}
      $('video').textContent=d.sequencia;
      $('info').textContent='Duracao '+fmt(d.duracao)+' | '+d.fps+'fps | Video: '+
        d.video.map(function(t){return t.nome+' '+t.clipes;}).join(' / ')+
        ' | Audio: '+d.audio.map(function(t){return t.nome+' '+t.clipes;}).join(' / ');
      etapa('pronto');
    }catch(e){etapa('erro leitura: '+r);}
  });
}
function usarExemplo(){
  ranges=DR_RANGES_EXEMPLO.slice().sort(function(a,b){return b.start-a.start;});
  etapa('exemplo Laura e Fernando: '+ranges.length+' respiros (cache) - rode 2 p/ completa com movimento');
  $('decupar').disabled=false;
}
// Leitura local de verdade: ffmpeg silencedetect nos arquivos da timeline (Node/CEP)
function lerSilencioLocal(){
  iniciarCrono(0,'arquivos');
  etapa('lendo arquivos locais (ffmpeg)...');
  cs.evalScript('drClipes()',function(r){
    var clipes; try{clipes=JSON.parse(r);}catch(e){etapa('erro clipes');return;}
    var cp; try{cp=require('child_process');}catch(e){etapa('Node indisponivel no painel');return;}
    var unicos={}, lista=[];
    clipes.forEach(function(c){var k=(c.nome||c.caminho||'').toLowerCase();if(c.caminho&&!unicos[k]){unicos[k]=1;lista.push(c);}});
    var cache={}, feitos=0, fila=lista.slice();
    progTotal=lista.length; etapa('lendo '+lista.length+' arquivos unicos de '+clipes.length+' clipes'); atualizarCrono();
    function worker(){
      var c=fila.shift(); if(!c){ if(feitos>=lista.length) montarRanges(clipes,cache); return; }
      var args=['-v','info','-i',c.caminho,'-vn','-ac','1','-ar','8000',
                '-af','silencedetect=noise=-25dB:d=0.5','-f','null','-'];
      var p=cp.spawn('ffmpeg',args), buf='';
      p.stderr.on('data',function(d){buf+=d;});
      p.on('close',function(){
        var sil=[], ini=null, m, re=/silence_(start|end): ([\d.]+)/g;
        while((m=re.exec(buf))){ if(m[1]==='start')ini=parseFloat(m[2]);
          else if(ini!==null){sil.push({start:ini,end:parseFloat(m[2])});ini=null;} }
        cache[c.nome]=sil; feitos++; progFeitos=feitos;
        $('video').textContent=c.nome; atualizarCrono();
        worker();
      });
      p.on('error',function(){cache[c.nome]=[];feitos++;worker();});
    }
    for(var i=0;i<WORKERS;i++)worker();
  });
}
function montarRanges(clipes,cache){
  ranges=[];
  clipes.forEach(function(c){
    (cache[c.nome]||[]).forEach(function(iv){
      var s=Math.max(iv.start+0.12,c.inP), e=Math.min(iv.end-0.12,c.outP);
      if(e-s>=0.25) ranges.push({start:c.inicio+(s-c.inP),end:c.inicio+(e-c.inP),clip:c.nome,track:c.trilha});
    });
  });
  ranges.sort(function(a,b){return a.start-b.start;});
  var merged=[];
  ranges.forEach(function(r){
    if(merged.length&&r.start<=merged[merged.length-1].end)
      merged[merged.length-1].end=Math.max(merged[merged.length-1].end,r.end);
    else merged.push({start:r.start,end:r.end,clip:r.clip});
  });
  ranges=merged.sort(function(a,b){return b.start-a.start;});
  etapa(ranges.length+' respiros encontrados - pronto pra decupar');
  $('decupar').disabled=false;
}
function decupar(){
  if(processoAtual==='decupagem'){alternarPausa();return;}
  if(rodando)return;
  if(processoAtual==='leitura'){
    // DECUPAR AGORA no meio da leitura: para de ler e corta com o ja-lido.
    var la=leituraAtual;
    if(!la||!la.feitos){ // nada lido ainda: decupa sozinho ao terminar
      decuparAoTerminar=true;
      etapa('DECUPAR marcado: corta sozinho assim que a leitura terminar');
      return;}
    la.cancelada=true; decuparAoTerminar=false;
    processosVivos.slice().forEach(function(r){r.cancelado=true; try{r.p.kill();}catch(e){}});
    if(la.salvarCache)la.salvarCache();
    var res=classificarCompleto(la.clipes,la.analise);
    ranges=res.ranges; marcadores=res.marcadores;
    processoAtual=null; pausado=false; retomarProcesso=null; leituraAtual=null;
    etapa('leitura parada em '+la.feitos+'/'+la.total+' - DECUPANDO com o ja lido: '+ranges.length+' cortes');
    cs.evalScript('drMarcadores('+JSON.stringify(JSON.stringify(marcadores))+')',function(){});
    if(!ranges.length){etapa('nenhum corte no ja-lido ('+la.feitos+'/'+la.total+') - aperte 2 p/ ler o resto');atualizarBotoes();return;}
  }else if(!ranges.length){
    // DECUPAR sem leitura previa: le e corta direto, 1 clique so.
    decuparAoTerminar=true;
    etapa('DECUPAR direto: lendo e cortando em seguida, sem apertar mais nada');
    lerCompletoLocal();
    return;
  }
  processoAtual='decupagem'; pausado=false; retomarProcesso=proximoLote; atualizarBotoes();
  rodando=true; idx=0; if(!t0)t0=Date.now(); cronoAtivo=true; faseLeitura=false;
  progFeitos=0; progTotal=ranges.length; progUnidade='cortes'; atualizarCrono();
  etapa('decupando - cortes visiveis na timeline');
  proximoLote();
}
function proximoLote(){
  if(pausado)return; // PAUSA: lote em voo termina, proximo espera CONTINUAR
  if(idx>=ranges.length){
    rodando=false; processoAtual=null; pausado=false; retomarProcesso=null; atualizarBotoes();
    progFeitos=ranges.length; pararCrono();
    etapa('DECUPADO em '+fmt((Date.now()-t0)/1000)+' (leitura + corte)');
    $('progresso').style.width='100%'; lerSequencia(); return;
  }
  var lote=ranges.slice(idx,idx+LOTE);
  $('video').textContent=lote[0].clip||'';
  cs.evalScript('drCortarLote('+JSON.stringify(JSON.stringify(lote))+')',function(r){
    idx+=lote.length; progFeitos=idx; atualizarCrono();
    try{var d=JSON.parse(r);
      if(d.duracao){$('info').textContent='Timeline agora: '+fmt(d.duracao);
        var foraLote=lote.reduce(function(a,x){return a+(x.end-x.start);},0);
        if(durAnterior!==null&&foraLote>1&&(durAnterior-d.duracao)<foraLote*0.5)
          etapa('ALERTA: duracao nao caiu - confira SYNC LOCK ligado em todas as trilhas');
        durAnterior=d.duracao;}
    }catch(e){}
    setTimeout(proximoLote,30); // respiro p/ timeline/preview atualizar visivel
  });
}


// ===== DECUPAGEM COMPLETA (André, vírgula por vírgula - NÃO só respiro) =====
// respiro fora; tremida início/fim fora; orbital/fade/fake drone FICA;
// b-roll utilizável 5-6s sem tremer marcado; gancho c/ contexto marcado;
// inutilizável (preto/congelado) fora; CAM separadas; sem estabilizar/cor.
var marcadores=[];
function mediana(a){if(!a.length)return 0;var b=a.slice().sort(function(x,y){return x-y;});return b[Math.floor(b.length/2)];}
function classificarCompleto(clipes,analise){
  var out=[],marks=[],intencional=0;
  clipes.forEach(function(c){
    var a=analise[c.nome]||{sil:[],mov:[],black:[],freeze:[]};
    var dur=c.fim-c.inicio, med=mediana(a.mov.map(function(m){return m.y;}));
    var limiar=Math.max(18,med*4);
    function add(s,e,tipo){s=Math.max(s,c.inicio);e=Math.min(e,c.fim);
      if(e-s>=0.12)out.push({start:s,end:e,clip:c.nome,track:c.trilha,tipo:tipo});}
    // respiro fora (margem contexto 0.12) + gancho na volta da fala
    (a.sil||[]).forEach(function(iv){
      var s=Math.max(iv.start+0.12,c.inP),e=Math.min(iv.end-0.12,c.outP);
      if(e-s>=0.25&&c.inicio+(s-c.inP)>c.inicio+0.2&&c.inicio+(e-c.inP)<c.fim-0.2)add(c.inicio+(s-c.inP),c.inicio+(e-c.inP),'respiro'); // interno, contexto 0.2
      if(iv.end-iv.start>=0.8&&iv.end<c.outP-2)
        marks.push({tempo:c.inicio+(iv.end-c.inP)-0.12,nome:'GANCHO '+c.nome,comentario:'fala volta apos respiro - contexto preservado'});
    });
    // tremida início: apara enquanto movimento alto nos 1.5s iniciais (cap 1.2s)
    var cabeca=a.mov.filter(function(m){return m.t<c.inP+1.5&&m.y>limiar;});
    if(cabeca.length)add(c.inicio,c.inicio+Math.min(1.2,cabeca[cabeca.length-1].t-c.inP+0.12),'tremida-inicio');
    // tremida fim: últimos frames ao tirar a câmera (cap 1.2s)
    var cauda=a.mov.filter(function(m){return m.t>c.outP-1.5&&m.y>limiar;});
    if(cauda.length)add(c.fim-Math.min(1.2,c.outP-cauda[0].t+0.12),c.fim,'tremida-fim');
    // tremida interna curta (rajada <=0.8s) fora; sustentado = orbital/fake drone FICA
    var rajada=null;
    a.mov.forEach(function(m){
      if(m.y>limiar){if(!rajada)rajada={s:m.t,e:m.t};else rajada.e=m.t;}
      else if(rajada){if(rajada.e-rajada.s<=0.8&&rajada.s>c.inP+1.5&&rajada.e<c.outP-1.5)
          add(c.inicio+(rajada.s-c.inP)-0.12,c.inicio+(rajada.e-c.inP)+0.12,'tremida-interna');
        else intencional++; rajada=null;}
    });
    // inutilizável: preto/congelado >=2s fora; fade in/out nas pontas (<=1.5s) FICA
    (a.black||[]).concat(a.freeze||[]).forEach(function(iv){
      if(iv.end-iv.start>=2&&iv.start>c.inP+1.5&&iv.end<c.outP-1.5)
        add(c.inicio+(iv.start-c.inP),c.inicio+(iv.end-c.inP),'inutilizavel');
    });
    // b-roll utilizável: janela estável 5-6s sem tremer, marcada separada
    var estavel=null;
    for(var i=0;i<a.mov.length;i++){var m=a.mov[i];
      if(m.y<=Math.max(6,med*1.5)){if(!estavel)estavel=m.t;
        if(m.t-estavel>=5.5){marks.push({tempo:c.inicio+(estavel-c.inP),nome:'B-ROLL CAM '+(c.trilha+1)+' '+c.nome,comentario:'5-6s estavel utilizavel'});estavel=m.t+5.5;}}
      else estavel=null;
    }
  });
  out.sort(function(x,y){return x.start-y.start;});
  var merged=[];
  out.forEach(function(r){var u=merged[merged.length-1];
    if(u&&r.start<=u.end){u.end=Math.max(u.end,r.end);if(u.tipo.indexOf(r.tipo)<0)u.tipo+='+'+r.tipo;}
    else merged.push({start:r.start,end:r.end,clip:r.clip,track:r.track,tipo:r.tipo});});
  return {ranges:merged.sort(function(x,y){return y.start-x.start;}),marcadores:marks,intencional:intencional};
}
function lerCompletoLocal(){
  if(processoAtual==='leitura'){alternarPausa();return;}
  if(processoAtual)return;
  processoAtual='leitura'; pausado=false; atualizarBotoes();
  iniciarCrono(0,'arquivos',true); // cronometro liga no clique, objetivo 0:30
  etapa('FLASH v1.3.9: seeks amostrados no PROXY anexado (sem abrir inteiro) - objetivo 30s...');
  cs.evalScript('drClipes()',function(r){
    var clipes;try{clipes=JSON.parse(r);}catch(e){etapa('erro clipes');pararCrono();processoAtual=null;decuparAoTerminar=false;atualizarBotoes();return;}
    var cp,fs,os,path;
    try{cp=require('child_process');fs=require('fs');os=require('os');path=require('path');}
    catch(e){etapa('Node indisponivel no painel');pararCrono();processoAtual=null;decuparAoTerminar=false;atualizarBotoes();return;}
    // duplicados fora por NOME: 550 clipes -> ~510 arquivos unicos.
    // TURBO: so analisa o trecho USADO na timeline (uniao in/out do arquivo),
    // nao o arquivo inteiro - seek direto no ffmpeg.
    var unicos={},lista=[];
    clipes.forEach(function(c){var k=(c.nome||c.caminho||'').toLowerCase();
      if(!c.caminho)return;
      if(!unicos[k]){var u={nome:c.nome,caminho:c.caminho,proxy:c.proxy||'',
          segIn:Math.max(0,(c.inP||0)-0.5),segOut:(c.outP||0)+0.5};
        unicos[k]=u;lista.push(u);}
      else{var u2=unicos[k];
        u2.segIn=Math.min(u2.segIn,Math.max(0,(c.inP||0)-0.5));
        u2.segOut=Math.max(u2.segOut,(c.outP||0)+0.5);
        if(!u2.proxy&&c.proxy)u2.proxy=c.proxy;}});
    // FLASH v1.3.4: proxy + peaks (.pek/.cfa do Premiere) achados por
    // LISTAGEM de pasta cacheada (1 readdir por pasta, nao 13 stat/arquivo).
    // .pek e formato proprietario nao documentado: nao parseia as cegas;
    // presenca do peak/conformed conta como material ja conformado e o
    // silencio sai do audio 4kHz no mesmo passe unico.
    // v1.3.6 CACA RADICAL (G15 28/12 23:49: 147/510 em 4:08, proxies so
    // 135/510, peaks 0): proxy gerado pelo Premiere fica na pasta Proxies da
    // RAIZ do projeto (nao ao lado de cada camera) e pode ser .mxf/.mov;
    // .cfa/.pek ficam no Media Cache (APPDATA/Adobe/Common), nao ao lado da
    // midia. Sem proxy/cfa a leitura demuxa o ORIGINAL inteiro do disco
    // (4K ~100Mbps = ~187MB/15s) - esse era o gargalo, nao CPU.
    var nProxy=0,nProxyPremiere=0,nOriginal=0,exemploProxy='',nPeaks=0,nCfa=0,listagens={},mapas={};
    function listar(dir){if(!(dir in listagens)){try{listagens[dir]=fs.readdirSync(dir);}catch(e){listagens[dir]=[];}}return listagens[dir];}
    function mapaPrefixo(dir){ // nome-sem-extensao-minusculo -> [arquivos]
      if(!(dir in mapas)){var mp={};listar(dir).forEach(function(n){
        var k=n.replace(/\.[^.]+$/,'').toLowerCase();(mp[k]=mp[k]||[]).push(n);});
        mapas[dir]=mp;}
      return mapas[dir];}
    // Media Cache do Premiere (audio conformado .cfa + peaks .pek)
    var cacheDirs=[];
    [process.env.APPDATA,process.env.LOCALAPPDATA,
     process.env.USERPROFILE?path.join(process.env.USERPROFILE,'AppData','Roaming'):null,
     process.env.USERPROFILE?path.join(process.env.USERPROFILE,'Documents'):null
    ].forEach(function(base){if(base){
      cacheDirs.push(path.join(base,'Adobe','Common','Media Cache Files'));
      cacheDirs.push(path.join(base,'Adobe','Common','Media Cache'));}});
    ['D:\\','E:\\','F:\\'].forEach(function(raiz){
      cacheDirs.push(path.join(raiz,'Media Cache Files'));
      cacheDirs.push(path.join(raiz,'Adobe','Common','Media Cache Files'));
      cacheDirs.push(path.join(raiz,'Premiere','Media Cache Files'));});
    var cfaPorNome={},pekPorNome={};
    cacheDirs.forEach(function(dir){listar(dir).forEach(function(n){
      var low=n.toLowerCase();
      // .cfa: "C8557.MP4 48000.cfa" / "C8557_1.cfa"; .pek: "C8557.MP4.pek"
      var base=low.replace(/\.(cfa|pek)$/,'').replace(/\s+\d+$/,'')
                  .replace(/\.(mp4|mov|mxf|mts|m2ts)$/,'').replace(/_\d+$/,'');
      if(/\.cfa$/.test(low)&&!cfaPorNome[base])cfaPorNome[base]=path.join(dir,n);
      if(/\.pek$/.test(low)&&!pekPorNome[base])pekPorNome[base]=path.join(dir,n);
    });});
    lista.forEach(function(u){
      try{var dir=path.dirname(u.caminho),base=path.basename(u.caminho),
          semExt=base.replace(/\.[^.]+$/,''),low=semExt.toLowerCase();
        if(cfaPorNome[low]){u.cfa=cfaPorNome[low];nCfa++;}
        if(pekPorNome[low])nPeaks++;
        // v1.3.7: PROXY ANEXADO NO PREMIERE MANDA (Andre conferiu: todos
        // anexados). getProxyPath() e a fonte - sem existsSync/tamanho
        // barrando (era isso que jogava 375 arquivos no original amostrado
        // de 0.7 arq/s). Se o caminho falhar no ffmpeg, fallback original.
        if(u.proxy&&typeof u.proxy==='string'&&u.proxy.length>3){
          u.fonte=u.proxy;u.ehProxy=true;nProxy++;nProxyPremiere++;
          if(!exemploProxy)exemploProxy=path.basename(u.proxy);
          return;
        }
        var cand=[];
        var d=dir;
        for(var nivel=0;nivel<5;nivel++){
          // qualquer pasta com 'prox' no nome (Proxies, _Proxy, LAURA_Proxy...)
          listar(d).forEach(function(nomePasta){
            if(!/prox/i.test(nomePasta))return;
            var pd=path.join(d,nomePasta),mp=mapaPrefixo(pd);
            [low,low+'_proxy',low+'_1_proxy'].forEach(function(k){
              (mp[k]||[]).forEach(function(n){
                if(/\.(mp4|mxf|mov)$/i.test(n))cand.push(path.join(pd,n));});});
          });
          var pai=path.dirname(d); if(pai===d)break; d=pai;
        }
        var mpDir=mapaPrefixo(dir);
        [low+'_proxy',low+'_1_proxy'].forEach(function(k){
          (mpDir[k]||[]).forEach(function(n){
            if(/\.(mp4|mxf|mov)$/i.test(n))cand.push(path.join(dir,n));});});
        for(var i=0;i<cand.length;i++){try{
          if(cand[i]&&cand[i]!==u.caminho&&fs.existsSync(cand[i])&&fs.statSync(cand[i]).size>0){
            u.fonte=cand[i];u.ehProxy=true;nProxy++;break;}
        }catch(e){}}
      }catch(e){}
      if(!u.fonte){u.fonte=u.caminho;nOriginal++;}
    });
    lista.sort(function(a,b){return a.caminho<b.caminho?-1:1;}); // localidade de disco
    progTotal=lista.length; progFeitos=0; atualizarCrono();
    // cache em disco: 2a leitura/copia do mesmo material nao reanalisa
    var cacheArq=path.join(os.tmpdir(),'decupagem-rapida-cache.json'), cache={};
    try{cache=JSON.parse(fs.readFileSync(cacheArq,'utf8'));}catch(e){cache={};}
    var desdeSalvar=0;
    function salvarCache(){try{fs.writeFileSync(cacheArq,JSON.stringify(cache));}catch(e){} desdeSalvar=0;}
    var statCache={};
    function chave(c){if(statCache[c.caminho])return statCache[c.caminho];
      var k;try{var st=fs.statSync(c.caminho);
      k=c.nome.toLowerCase()+'|'+st.size+'|'+Math.round(st.mtimeMs);}catch(e){k=c.nome.toLowerCase();}
      statCache[c.caminho]=k;return k;}
    function chaveTurbo(c){return chave(c)+'|turbo6|'+Math.round(c.segIn*10)+'-'+Math.round(c.segOut*10);}
    function chaveTurbo4(c){return chave(c)+'|turbo4|'+Math.round(c.segIn*10)+'-'+Math.round(c.segOut*10);}
    var analise={},feitos=0,deCache=0,fila=lista.slice(),tLeitura=t0;
    leituraAtual={clipes:clipes,analise:analise,feitos:0,total:lista.length,cancelada:false,salvarCache:salvarCache};
    // paralelo MAXIMO: 2x threads logicas (teto 32), ffmpeg -threads 1 cada
    var nWorkers=WORKERS;
    try{nWorkers=Math.max(4,Math.min(8,os.cpus().length||8));}catch(e){} // v1.3.8: 8 workers (16 = thrash disco G15)
    etapa('FLASH v1.3.9 '+lista.length+' unicos | '+nWorkers+' paralelo | proxy Premiere: '+nProxyPremiere+' | proxy total: '+nProxy+' | original: '+nOriginal+' | cfa: '+nCfa+(exemploProxy?' | ex: '+exemploProxy:''));
    function rodar(args,cb){var p=cp.spawn('ffmpeg',args),buf='';
      p.stderr.on('data',function(d){buf+=d;});p.stdout.on('data',function(d){buf+=d;});
      p.on('close',function(cod){cb(buf,cod);});p.on('error',function(){cb('',-1);});}
    function parse(buf,offset){
      offset=offset||0; // seek turbo: timestamps voltam p/ tempo do arquivo
      var sil=[],ini=null,m,re=/silence_(start|end): ([\d.]+)/g;
      while((m=re.exec(buf))){if(m[1]==='start')ini=parseFloat(m[2])+offset;
        else if(ini!==null){sil.push({start:ini,end:parseFloat(m[2])+offset});ini=null;}}
      var mov=[],black=[],freeze=[],tAtual=null;
      buf.split('\n').forEach(function(linha){
        var mt=linha.match(/pts_time:([\d.]+)/);if(mt)tAtual=parseFloat(mt[1])+offset;
        var my=linha.match(/YAVG=([\d.]+)/);
        if(my&&tAtual!==null)mov.push({t:Math.round(tAtual*100)/100,y:Math.round(parseFloat(my[1])*10)/10});
        var mb=linha.match(/black_start:([\d.]+) black_end:([\d.]+)/);
        if(mb)black.push({start:parseFloat(mb[1])+offset,end:parseFloat(mb[2])+offset});
      });
      // congelado derivado da diferenca ~0 sustentada (sem freezedetect caro)
      var cong=null;
      mov.forEach(function(mv){
        if(mv.y<=0.5){if(cong===null)cong=mv.t;}
        else{if(cong!==null&&mv.t-cong>=2)freeze.push({start:cong,end:mv.t});cong=null;}
      });
      if(cong!==null&&mov.length&&mov[mov.length-1].t-cong>=2)
        freeze.push({start:cong,end:mov[mov.length-1].t});
      return {sil:sil,mov:mov,black:black,freeze:freeze};
    }
    function concluir(c,a,veioCache){
      if(leituraAtual&&leituraAtual.cancelada)return; // DECUPAR interrompeu
      analise[c.nome]=a; feitos++; if(veioCache)deCache++;
      if(leituraAtual)leituraAtual.feitos=feitos;
      progFeitos=feitos; if(feitos%10===0||feitos>=lista.length){$('video').textContent=c.nome; atualizarCrono();}
      if(feitos>=lista.length){
        salvarCache();
        var res=classificarCompleto(clipes,analise);ranges=res.ranges;marcadores=res.marcadores;
        var porTipo={};ranges.forEach(function(x){porTipo[x.tipo]=(porTipo[x.tipo]||0)+1;});
        processoAtual=null; pausado=false; retomarProcesso=null;
        etapa('LEITURA FLASH em '+fmt((Date.now()-t0)/1000)+' (objetivo 0:30): '+ranges.length+' cortes '+JSON.stringify(porTipo)+
          ' | '+marcadores.length+' marcadores b-roll/gancho | intencional mantido: '+res.intencional+
          ' | cache: '+deCache+'/'+lista.length+' - aperte 3-DECUPAR');
        $('decupar').disabled=false;
        cs.evalScript('drMarcadores('+JSON.stringify(JSON.stringify(marcadores))+')',function(){});
        leituraAtual=null; atualizarBotoes();
        if(decuparAoTerminar){decuparAoTerminar=false; decupar();}
      }else worker();
    }
    // ===== v1.3 TURBO DE VERDADE (diagnostico G15 28/12: 71/510 em ~2:45,
    // ETA ~17min com v1.2). Causas: 32 ffmpeg em paralelo (thrash disco/CPU),
    // NVDEC cuda + scale CPU = download de todo frame + sessoes GPU limitadas,
    // scale ANTES do fps (escalava 24fps p/ usar 5), decode integral do proxy.
    // v1.3: SEM GPU, 8 workers, fps antes da escala 96px, meio so KEYFRAMES
    // (skip_frame nokey + lowres 3), tremida precisa so nas pontas 2.5s
    // (skip_frame noref), audio integral p/ respiro, 1 ffmpeg por arquivo.
    // Benchmark sintetico proxy 720p/15s (4 cores): v1.2 0.97 arq/s ->
    // v1.3 2.57 arq/s (2.6x); so-meio-nokey 6.9 arq/s. 30s/510 = 17 arq/s:
    // 1a leitura depende disco/proxy; cache faz releitura/copias ~instantanea.
    // FLASH v1.3.4 (raio, objetivo 30s): 1 abertura de arquivo so (antes 3),
    // keyframes (skip nokey+lowres3), amostragem minima: meio fps=1 64px,
    // pontas trim fps=4 64px, audio 4kHz, probesize minimo.
    // Medido sintetico proxy720p/15s 4 cores: v1.3.2 2.63 -> FLASH 5.45 arq/s.
    function argsTurbo(c,comAudio){
      var dur=Math.max(0.1,c.segOut-c.segIn);
      var ponta=Math.min(1.2,dur);
      var caudaIni=Math.max(0,dur-ponta);
      var esc='scale=64:-2:flags=fast_bilinear';
      var fc='[0:v]split=3[m][cb][cd];'+
        '[m]fps=1,'+esc+',blackdetect=d=0.5:pic_th=0.98,tblend=all_mode=difference,signalstats,setpts=PTS+30000/TB,metadata=print:key=lavfi.signalstats.YAVG[v2];'+
        '[cb]trim=end='+ponta+',fps=4,'+esc+',tblend=all_mode=difference,signalstats,setpts=PTS+10000/TB,metadata=print:key=lavfi.signalstats.YAVG[v0];'+
        '[cd]trim=start='+caudaIni+',setpts=PTS-STARTPTS,fps=4,'+esc+',tblend=all_mode=difference,signalstats,setpts=PTS+20000/TB,metadata=print:key=lavfi.signalstats.YAVG[v1]';
      var maps=['-map','[v2]','-map','[v0]','-map','[v1]'];
      var audioIn=[];
      if(comAudio){var ai=c.cfa?1:0;
        fc+=';['+ai+':a]aresample=4000,pan=mono|c0=c0,silencedetect=noise=-25dB:d=0.5[a]';
        maps=maps.concat(['-map','[a]']);
        if(c.cfa)audioIn=['-ss',String(c.segIn),'-t',String(dur),'-i',c.cfa];}
      return ['-nostdin','-hide_banner','-v','info','-filter_threads','1',
        '-probesize','65536','-analyzeduration','0',
        '-threads','1','-lowres','3','-skip_frame','nokey',
        '-ss',String(c.segIn),'-t',String(dur),'-i',c.fonte]
        .concat(audioIn,['-filter_complex',fc],maps,['-f','null','-']);
    }
    function parseTurbo(buf,c){
      // offsets setpts: 10000=cabeca, 20000=cauda, 30000=meio; silencio/preto
      // vem do input do meio (tempo relativo ao segIn)
      var ponta=Math.min(1.2,Math.max(0.1,c.segOut-c.segIn));
      var caudaIn=Math.max(c.segIn,c.segOut-ponta);
      var sil=[],ini=null,m,re=/silence_(start|end): ([\d.]+)/g;
      while((m=re.exec(buf))){if(m[1]==='start')ini=parseFloat(m[2])+c.segIn;
        else if(ini!==null){sil.push({start:ini,end:parseFloat(m[2])+c.segIn});ini=null;}}
      var mov=[],black=[],freeze=[],tAtual=null;
      buf.split('\n').forEach(function(linha){
        var mt=linha.match(/pts_time:([\d.]+)/);if(mt)tAtual=parseFloat(mt[1]);
        var my=linha.match(/YAVG=([\d.]+)/);
        if(my&&tAtual!==null){
          var t=null;
          if(tAtual>=30000)t=tAtual-30000+c.segIn;
          else if(tAtual>=20000)t=tAtual-20000+caudaIn;
          else if(tAtual>=10000)t=tAtual-10000+c.segIn;
          if(t!==null)mov.push({t:Math.round(t*100)/100,y:Math.round(parseFloat(my[1])*10)/10});
        }
        var mb=linha.match(/black_start:([\d.]+) black_end:([\d.]+)/);
        if(mb)black.push({start:parseFloat(mb[1])+c.segIn,end:parseFloat(mb[2])+c.segIn});
      });
      mov.sort(function(x,y){return x.t-y.t;});
      var cong=null;
      mov.forEach(function(mv){
        if(mv.y<=0.5){if(cong===null)cong=mv.t;}
        else{if(cong!==null&&mv.t-cong>=2)freeze.push({start:cong,end:mv.t});cong=null;}
      });
      if(cong!==null&&mov.length&&mov[mov.length-1].t-cong>=2)
        freeze.push({start:cong,end:mov[mov.length-1].t});
      return {sil:sil,mov:mov,black:black,freeze:freeze};
    }

    // v1.3.6 ORIGINAL sem proxy: seeks amostrados (1 frame 64x36 gray por
    // amostra, diff calculado no JS - mesma escala do YAVG/tblend). Le so
    // os GOPs das amostras, nao o arquivo inteiro do disco. Pontas densas
    // (tremida inicio/fim), meio a cada ~1.5s (orbital/b-roll/preto/congelado).
    // Audio: .cfa do Media Cache se houver; senao audio do original.
    function temposAmostra(c){
      var dur=Math.max(0.1,c.segOut-c.segIn),ts=[],passo=Math.max(1.5,dur/24),t;
      [0,0.4,0.8,1.2].forEach(function(x){if(x<dur)ts.push(c.segIn+x);});
      for(t=c.segIn+2;t<c.segOut-1.6;t+=passo)ts.push(t);
      [1.2,0.8,0.4,0.1].forEach(function(x){if(dur-x>1.2)ts.push(c.segOut-x);});
      ts.sort(function(a,b){return a-b;});
      return ts.filter(function(x,i){return i===0||x-ts[i-1]>0.15;});
    }
    // com audio: 2 saidas nao cabem num pipe; video raw vai p/ stdout e o
    // null do audio e descartado via segundo -f depois do map de video.
    function argsAmostrado(c,ts,comAudio){
      var args=['-nostdin','-hide_banner','-v','info','-filter_threads','1',
        '-probesize','65536','-analyzeduration','0'];
      ts.forEach(function(t){args.push('-threads','1','-lowres','3',
        '-ss',String(t),'-t','0.1','-i',c.fonte);});
      var fc=ts.map(function(t,i){return '['+i+':v]select=eq(n\\,0),'+
        'scale=64:36:flags=fast_bilinear,format=gray,setsar=1,setpts=N[s'+i+']';}).join(';');
      fc+=';'+ts.map(function(t,i){return '[s'+i+']';}).join('')+
          'concat=n='+ts.length+':v=1:a=0[v]';
      var saidas=['-map','[v]','-fps_mode','passthrough','-f','rawvideo','pipe:1'];
      if(comAudio){var ai=ts.length,dur=Math.max(0.1,c.segOut-c.segIn);
        args.push('-ss',String(c.segIn),'-t',String(dur),'-i',c.cfa||c.caminho);
        fc+=';['+ai+':a]aresample=4000,pan=mono|c0=c0,silencedetect=noise=-25dB:d=0.5[a]';
        saidas=saidas.concat(['-map','[a]','-f','null','-']);}
      return args.concat(['-filter_complex',fc],saidas);
    }
    function parseAmostrado(bufBin,bufTxt,c,ts){
      var sil=[],ini=null,m,re=/silence_(start|end): ([\d.]+)/g;
      while((m=re.exec(bufTxt))){if(m[1]==='start')ini=parseFloat(m[2])+c.segIn;
        else if(ini!==null){sil.push({start:ini,end:parseFloat(m[2])+c.segIn});ini=null;}}
      var tam=64*36,n=Math.min(ts.length,Math.floor(bufBin.length/tam));
      var mov=[],black=[],freeze=[],ant=null,cong=null,preto=null;
      for(var i=0;i<n;i++){var fr=bufBin.slice(i*tam,(i+1)*tam),soma=0,dif=0,j;
        for(j=0;j<tam;j++){soma+=fr[j];if(ant)dif+=Math.abs(fr[j]-ant[j]);}
        var luma=soma/tam,y=ant?dif/tam:0;
        mov.push({t:Math.round(ts[i]*100)/100,y:Math.round(y*10)/10});
        if(luma<10){if(preto===null)preto=ts[i];}
        else{if(preto!==null&&ts[i]-preto>=2)black.push({start:preto,end:ts[i]});preto=null;}
        if(ant&&y<=0.5){if(cong===null)cong=ts[i-1];}
        else{if(cong!==null&&ts[i]-cong>=2)freeze.push({start:cong,end:ts[i]});cong=null;}
        ant=fr;}
      if(preto!==null&&n&&ts[n-1]-preto>=2)black.push({start:preto,end:ts[n-1]});
      if(cong!==null&&n&&ts[n-1]-cong>=2)freeze.push({start:cong,end:ts[n-1]});
      return {sil:sil,mov:mov,black:black,freeze:freeze};
    }
    function rodarBin(args,cb){var p=cp.spawn('ffmpeg',args),partes=[],txt='';
      var reg={p:p,cancelado:false}; processosVivos.push(reg);
      p.stdout.on('data',function(d){partes.push(d);});
      p.stderr.on('data',function(d){txt+=d;});
      var fim=false;function done(cod){if(fim)return;fim=true;
        var ix=processosVivos.indexOf(reg); if(ix>=0)processosVivos.splice(ix,1);
        cb(Buffer.concat(partes),txt,cod,reg.cancelado);}
      p.on('close',done);p.on('error',function(){done(-1);});}
    // v1.3.7 1 PASSE SO no proxy anexado: keyframes (skip nokey+lowres3),
    // fps=2 gray 64x36 raw (diff no JS), silencio no mesmo passe.
    // Medido VM 4 cores proxy720p15s: amostrado multi-input 0.72 arq/s
    // (era o G15: 23 em 30s) -> 1 passe 8.1 arq/s (11x). Sem split/tblend/
    // signalstats. Original sem proxy usa o mesmo passe (demux keyframes).
    function argsRapido(c,comAudio){
      var dur=Math.max(0.1,c.segOut-c.segIn);
      var fc='[0:v]fps=2,scale=64:36:flags=fast_bilinear,format=gray,setsar=1[v]';
      var saidas=['-map','[v]','-fps_mode','passthrough','-f','rawvideo','pipe:1'];
      var audioIn=[];
      if(comAudio){var ai=c.cfa?1:0;
        fc+=';['+ai+':a]aresample=4000,pan=mono|c0=c0,silencedetect=noise=-25dB:d=0.5[a]';
        saidas=saidas.concat(['-map','[a]','-f','null','-']);
        if(c.cfa)audioIn=['-ss',String(c.segIn),'-t',String(dur),'-i',c.cfa];}
      return ['-nostdin','-hide_banner','-v','info','-filter_threads','1',
        '-probesize','65536','-analyzeduration','0',
        '-threads','1','-lowres','3','-skip_frame','nokey',
        '-ss',String(c.segIn),'-t',String(dur),'-i',c.fonte]
        .concat(audioIn,['-filter_complex',fc],saidas);
    }
    function parseRapido(bufBin,bufTxt,c){
      var sil=[],ini=null,m,re=/silence_(start|end): ([\d.]+)/g;
      while((m=re.exec(bufTxt))){if(m[1]==='start')ini=parseFloat(m[2])+c.segIn;
        else if(ini!==null){sil.push({start:ini,end:parseFloat(m[2])+c.segIn});ini=null;}}
      var tam=64*36,n=Math.floor(bufBin.length/tam);
      var mov=[],black=[],freeze=[],ant=null,cong=null,preto=null;
      for(var i=0;i<n;i++){var fr=bufBin.slice(i*tam,(i+1)*tam),soma=0,dif=0,j,t=c.segIn+i*0.5;
        for(j=0;j<tam;j++){soma+=fr[j];if(ant)dif+=Math.abs(fr[j]-ant[j]);}
        var luma=soma/tam,y=ant?dif/tam:0;
        mov.push({t:Math.round(t*100)/100,y:Math.round(y*10)/10});
        if(luma<10){if(preto===null)preto=t;}
        else{if(preto!==null&&t-preto>=2)black.push({start:preto,end:t});preto=null;}
        if(ant&&y<=0.5){if(cong===null)cong=t-0.5;}
        else{if(cong!==null&&t-cong>=2)freeze.push({start:cong,end:t});cong=null;}
        ant=fr;}
      var tFim=c.segIn+Math.max(0,n-1)*0.5;
      if(preto!==null&&n&&tFim-preto>=2)black.push({start:preto,end:tFim});
      if(cong!==null&&n&&tFim-cong>=2)freeze.push({start:cong,end:tFim});
      return {sil:sil,mov:mov,black:black,freeze:freeze};
    }
    // v1.3.8 RADICAL (G15: proxy 510/510 mas 43/min): proxy Premiere e
    // intraframe (ProRes/Cineform) -> skip_frame nokey decodifica TODOS os
    // frames e o demux le o arquivo INTEIRO do disco (16 paralelo = thrash).
    // Agora: video = seeks amostrados -noaccurate_seek (le so o keyframe de
    // cada amostra: cabeca densa, meio esparso, cauda densa) 32x18 gray;
    // audio = passe separado -discard:v all (demux pula payload de video,
    // silencedetect 4kHz). Bytes lidos ~30x menos. Fallback passe antigo.
    function tempos138(c){
      var dur=Math.max(0.1,c.segOut-c.segIn),ts=[];
      [0,0.4,0.8,1.2].forEach(function(x){if(x<dur)ts.push(c.segIn+x);});
      var passo=Math.max(2,dur/6),t;
      for(t=c.segIn+2.5;t<c.segOut-1.6;t+=passo)ts.push(t);
      [1.2,0.8,0.4,0.1].forEach(function(x){if(dur-x>1.4)ts.push(c.segOut-x);});
      ts.sort(function(a,b){return a-b;});
      return ts.filter(function(x,i){return i===0||x-ts[i-1]>0.2;});
    }
    function argsAmostra138(c,ts){
      var args=['-nostdin','-hide_banner','-v','error','-filter_threads','1',
        '-probesize','32768','-analyzeduration','0'];
      ts.forEach(function(t){args.push('-noaccurate_seek','-threads','1','-lowres','3',
        '-ss',String(t),'-t','0.05','-an','-sn','-i',c.fonte);});
      var fc=ts.map(function(t,i){return '['+i+':v]';}).join('')+
        'concat=n='+ts.length+':v=1:a=0,scale=32:18:flags=fast_bilinear,format=gray,setsar=1[v]';
      return args.concat(['-filter_complex',fc,'-map','[v]','-frames:v',String(ts.length),
        '-fps_mode','passthrough','-f','rawvideo','pipe:1']);
    }
    function argsAudio138(c){
      var dur=Math.max(0.1,c.segOut-c.segIn);
      return ['-nostdin','-hide_banner','-v','info','-filter_threads','1',
        '-probesize','32768','-analyzeduration','0','-discard:v','all',
        '-ss',String(c.segIn),'-t',String(dur),'-i',c.cfa||c.fonte,
        '-map','0:a','-af','aresample=4000,pan=mono|c0=c0,silencedetect=noise=-25dB:d=0.5',
        '-f','null','-'];
    }
    function parse138(bin,txtAudio,c,ts){
      var sil=[],ini=null,m,re=/silence_(start|end): ([\d.]+)/g;
      while((m=re.exec(txtAudio))){if(m[1]==='start')ini=parseFloat(m[2])+c.segIn;
        else if(ini!==null){sil.push({start:ini,end:parseFloat(m[2])+c.segIn});ini=null;}}
      var tam=32*18,n=Math.min(ts.length,Math.floor(bin.length/tam));
      var mov=[],black=[],freeze=[],ant=null,cong=null,preto=null;
      for(var i=0;i<n;i++){var fr=bin.slice(i*tam,(i+1)*tam),soma=0,dif=0,j;
        for(j=0;j<tam;j++){soma+=fr[j];if(ant)dif+=Math.abs(fr[j]-ant[j]);}
        var luma=soma/tam,y=ant?dif/tam:0;
        mov.push({t:Math.round(ts[i]*100)/100,y:Math.round(y*10)/10});
        if(luma<10){if(preto===null)preto=ts[i];}
        else{if(preto!==null&&ts[i]-preto>=2)black.push({start:preto,end:ts[i]});preto=null;}
        if(ant&&y<=0.5){if(cong===null)cong=ts[i-1];}
        else{if(cong!==null&&ts[i]-cong>=2)freeze.push({start:cong,end:ts[i]});cong=null;}
        ant=fr;}
      if(preto!==null&&n&&ts[n-1]-preto>=2)black.push({start:preto,end:ts[n-1]});
      if(cong!==null&&n&&ts[n-1]-cong>=2)freeze.push({start:cong,end:ts[n-1]});
      return {sil:sil,mov:mov,black:black,freeze:freeze};
    }
    function worker(){
      if(pausado||(leituraAtual&&leituraAtual.cancelada))return;
      var c=fila.shift(); if(!c)return;
      var k=chaveTurbo(c);
      if(cache[k]){concluir(c,cache[k],true);return;}
      if(cache[chaveTurbo4(c)]){concluir(c,cache[chaveTurbo4(c)],true);return;}
      function guarda(a){cache[k]=a; if(++desdeSalvar>=50)salvarCache(); concluir(c,a,false);}
      var ts=tempos138(c);
      rodarBin(argsAmostra138(c,ts),function(bin,txtV,codV,cancelado){
        if(cancelado){fila.unshift(c);return;}
        if(!bin.length){
          rodarBin(argsRapido(c,true),function(b2,t2,c2,canc2){
            if(canc2){fila.unshift(c);return;} guarda(parseRapido(b2,t2,c));});
          return;}
        rodarBin(argsAudio138(c),function(binA,txtA,codA,cancA){
          if(cancA){fila.unshift(c);return;}
          guarda(parse138(bin,txtA,c,ts));
        });
      });
    }
    retomarProcesso=function(){for(var i=0;i<nWorkers;i++)worker();};
    etapa('FLASH v1.3.9 '+lista.length+' unicos | '+nWorkers+' paralelo | proxy Premiere: '+nProxyPremiere+
          ' | proxy total: '+nProxy+' | original: '+nOriginal+' | cfa: '+nCfa+' | seeks amostrados+audio discard');
    for(var i=0;i<nWorkers;i++)worker();
  });
}
if(typeof module!=='undefined')module.exports={classificarCompleto:classificarCompleto};
