
var cs=new CSInterface();
var ranges=[], idx=0, t0=0, rodando=false, LOTE=16, durAnterior=null;
var WORKERS=8, META=300, OBJ_LEITURA=30, faseLeitura=false, progFeitos=0, progTotal=0, progUnidade='arquivos', cronoAtivo=false;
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
  if(rodando||!ranges.length)return;
  rodando=true; idx=0; if(!t0)t0=Date.now(); cronoAtivo=true; faseLeitura=false;
  progFeitos=0; progTotal=ranges.length; progUnidade='cortes'; atualizarCrono();
  $('decupar').disabled=true;
  etapa('decupando - cortes visiveis na timeline');
  proximoLote();
}
function proximoLote(){
  if(idx>=ranges.length){
    rodando=false; progFeitos=ranges.length; pararCrono();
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
  iniciarCrono(0,'arquivos',true); // cronometro liga no clique, objetivo 0:30
  etapa('FLASH v1.3.4: lendo COMPLETA (proxy/peaks/keyframes/cache) - objetivo 30s...');
  cs.evalScript('drClipes()',function(r){
    var clipes;try{clipes=JSON.parse(r);}catch(e){etapa('erro clipes');pararCrono();return;}
    var cp,fs,os,path;
    try{cp=require('child_process');fs=require('fs');os=require('os');path=require('path');}
    catch(e){etapa('Node indisponivel no painel');pararCrono();return;}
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
    var nProxy=0,nPeaks=0,listagens={};
    function listar(dir){if(!(dir in listagens)){try{listagens[dir]=fs.readdirSync(dir);}catch(e){listagens[dir]=[];}}return listagens[dir];}
    function existeNaPasta(dir,nome){return listar(dir).indexOf(nome)>=0;}
    lista.forEach(function(u){
      try{var dir=path.dirname(u.caminho),base=path.basename(u.caminho),
          semExt=base.replace(/\.[^.]+$/,'');
        if(existeNaPasta(dir,base+'.pek')||existeNaPasta(dir,semExt+'.pek')||
           existeNaPasta(dir,base+'.cfa')||existeNaPasta(dir,semExt+'.cfa'))nPeaks++;
        var cand=[];
        if(u.proxy)cand.push(u.proxy);
        ['Proxies','Proxy','_Proxy','proxies'].forEach(function(pasta){
          var pd=path.join(dir,pasta);
          [base,semExt+'_Proxy.mp4',semExt+'.mp4'].forEach(function(n){
            if(existeNaPasta(pd,n))cand.push(path.join(pd,n));});});
        if(existeNaPasta(dir,semExt+'_Proxy.mp4'))cand.push(path.join(dir,semExt+'_Proxy.mp4'));
        for(var i=0;i<cand.length;i++){try{
          if(cand[i]&&cand[i]!==u.caminho&&fs.existsSync(cand[i])&&
             fs.statSync(cand[i]).size<fs.statSync(u.caminho).size){
            u.fonte=cand[i];u.ehProxy=true;nProxy++;break;}
        }catch(e){}}
      }catch(e){}
      if(!u.fonte)u.fonte=u.caminho;
    });
    progTotal=lista.length; progFeitos=0; atualizarCrono();
    // cache em disco: 2a leitura/copia do mesmo material nao reanalisa
    var cacheArq=path.join(os.tmpdir(),'decupagem-rapida-cache.json'), cache={};
    try{cache=JSON.parse(fs.readFileSync(cacheArq,'utf8'));}catch(e){cache={};}
    var desdeSalvar=0;
    function salvarCache(){try{fs.writeFileSync(cacheArq,JSON.stringify(cache));}catch(e){} desdeSalvar=0;}
    function chave(c){try{var st=fs.statSync(c.caminho);
      return c.nome.toLowerCase()+'|'+st.size+'|'+Math.round(st.mtimeMs);}catch(e){return c.nome.toLowerCase();}}
    function chaveTurbo(c){return chave(c)+'|turbo3|'+Math.round(c.segIn*10)+'-'+Math.round(c.segOut*10);}
    var analise={},feitos=0,deCache=0,fila=lista.slice(),tLeitura=t0;
    // paralelo MAXIMO: 2x threads logicas (teto 32), ffmpeg -threads 1 cada
    var nWorkers=WORKERS;
    try{nWorkers=Math.max(4,Math.min(16,os.cpus().length||8));}catch(e){} // FLASH v1.3.4: 1 worker por thread logica, ffmpeg -threads 1
    etapa('FLASH '+lista.length+' unicos de '+clipes.length+' clipes | '+nWorkers+' em paralelo | proxies: '+nProxy+' | peaks: '+nPeaks);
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
      analise[c.nome]=a; feitos++; if(veioCache)deCache++;
      progFeitos=feitos; if(feitos%10===0||feitos>=lista.length){$('video').textContent=c.nome; atualizarCrono();}
      if(feitos>=lista.length){
        salvarCache();
        var res=classificarCompleto(clipes,analise);ranges=res.ranges;marcadores=res.marcadores;
        var porTipo={};ranges.forEach(function(x){porTipo[x.tipo]=(porTipo[x.tipo]||0)+1;});
        etapa('LEITURA FLASH em '+fmt((Date.now()-tLeitura)/1000)+' (objetivo 0:30): '+ranges.length+' cortes '+JSON.stringify(porTipo)+
          ' | '+marcadores.length+' marcadores b-roll/gancho | intencional mantido: '+res.intencional+
          ' | cache: '+deCache+'/'+lista.length+' - aperte 3-DECUPAR');
        $('decupar').disabled=false;
        cs.evalScript('drMarcadores('+JSON.stringify(JSON.stringify(marcadores))+')',function(){});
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
      if(comAudio){fc+=';[0:a]aresample=4000,pan=mono|c0=c0,silencedetect=noise=-25dB:d=0.5[a]';
        maps=maps.concat(['-map','[a]']);}
      return ['-nostdin','-hide_banner','-v','info','-filter_threads','1',
        '-probesize','65536','-analyzeduration','0',
        '-threads','1','-lowres','3','-skip_frame','nokey',
        '-ss',String(c.segIn),'-t',String(dur),'-i',c.fonte,
        '-filter_complex',fc].concat(maps,['-f','null','-']);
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
    function worker(){
      var c=fila.shift(); if(!c)return;
      var k=chaveTurbo(c);
      if(cache[k]){concluir(c,cache[k],true);return;}
      if(cache[chave(c)]){concluir(c,cache[chave(c)],true);return;} // analise v1.2 ja feita vale
      rodar(argsTurbo(c,true),function(buf,cod){
        var a=parseTurbo(buf,c);
        function guarda(){cache[k]=a; if(++desdeSalvar>=25)salvarCache(); concluir(c,a,false);}
        if(cod!==0&&!a.mov.length){ // sem audio ou codec estranho: so video
          rodar(argsTurbo(c,false),function(b2){a=parseTurbo(b2,c);guarda();});
        }else guarda();
      });
    }
    etapa('FLASH v1.3.4 '+lista.length+' unicos | '+nWorkers+' em paralelo | proxies: '+nProxy+
          ' | peaks: '+nPeaks+' | 1 passe keyframes, amostragem minima');
    for(var i=0;i<nWorkers;i++)worker();
  });
}
if(typeof module!=='undefined')module.exports={classificarCompleto:classificarCompleto};
